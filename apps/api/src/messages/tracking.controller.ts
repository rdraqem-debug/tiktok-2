import { Controller, Get, Header, Inject, Param, Post, Query, Req, Res, StreamableFile } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId } from '@raqeem/shared';
import { Public } from '../authz/public.decorator';
import { DB } from '../common/tokens';

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

function secret(): string {
  return process.env.MESSAGING_TOKEN_SECRET ?? process.env.SESSION_SECRET ?? 'raqeem-dev-secret';
}

/** The token is the send id and the kind, signed: no row per link is stored. */
export function signToken(sendId: string, kind: 'open' | 'click', index = 0): string {
  const payload = `${sendId}:${kind}:${index}`;
  const mac = createHmac('sha256', secret()).update(payload).digest('hex').slice(0, 32);
  return `${Buffer.from(payload).toString('base64url')}.${mac}`;
}

export function verifyToken(token: string): { sendId: string; kind: string; index: number } | null {
  const [encoded, mac] = token.split('.');
  if (!encoded || !mac) return null;
  let payload: string;
  try {
    payload = Buffer.from(encoded, 'base64url').toString('utf8');
  } catch {
    return null;
  }
  const expected = createHmac('sha256', secret()).update(payload).digest('hex').slice(0, 32);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const [sendId, kind, index] = payload.split(':');
  if (!sendId || !kind) return null;
  return { sendId, kind, index: Number(index ?? 0) };
}

/**
 * The public email side: an open pixel, a click redirect, and the provider
 * webhook. None of them needs a login, so each one is signed and idempotent
 * rather than trusted.
 */
@Controller()
export class MessagingTrackingController {
  constructor(@Inject(DB) private readonly database: Database) {}

  @Public()
  @Get('o/:token')
  @Header('cache-control', 'no-store')
  async open(@Param('token') token: string): Promise<StreamableFile> {
    const parsed = verifyToken(token.replace(/\.gif$/, ''));
    if (parsed && parsed.kind === 'open') {
      await this.database.execute(sql`
        update message_sends
           set opened_at = coalesce(opened_at, now())
         where id = ${parsed.sendId}
      `);
    }
    return new StreamableFile(GIF, { type: 'image/gif' });
  }

  @Public()
  @Get('r/:token')
  async click(
    @Param('token') token: string,
    @Query('u') target: string | undefined,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    @Res() response: any,
  ) {
    const parsed = verifyToken(token);
    const destination = target && /^https?:\/\//i.test(target) ? target : '/';
    if (parsed && parsed.kind === 'click') {
      await this.database.execute(sql`
        update message_sends
           set clicked_at = coalesce(clicked_at, now())
         where id = ${parsed.sendId}
      `);
    }
    response.redirect(destination, 302);
  }

  /**
   * The SMS provider webhook, and the STOP keyword.
   *
   * A STOP (or its Arabic equivalents) is a consent decision, not a message:
   * it writes the same whatsapp_optins row every other unsubscribe writes, with
   * source stop_keyword, and the next campaign skips that number. Anything else
   * is recorded and, when it resolves to a send, moves that row's state.
   */
  @Public()
  @Post('webhooks/sms/:provider')
  async smsWebhook(
    @Param('provider') provider: string,
    @Req() request: { body?: unknown },
  ) {
    const body = (request.body ?? {}) as { eventId?: string; from?: string; text?: string; messageId?: string; kind?: string };
    const eventId = String(body.eventId ?? '');
    const from = String(body.from ?? '');
    if (!eventId || !from) return { ok: false, reason: 'event id and from are required' };

    const inserted = (await this.database.execute(sql`
      insert into provider_events (id, channel, provider, provider_event_id, kind, payload)
      values (${newId('msd')}, 'sms', ${provider}, ${eventId}, ${String(body.kind ?? 'inbound')}, ${JSON.stringify(body)}::jsonb)
      on conflict (provider, provider_event_id) do nothing
      returning id
    `)) as unknown as Array<Record<string, unknown>>;
    if (inserted.length === 0) return { ok: true, duplicate: true };

    const text = String(body.text ?? '').trim().toLowerCase();
    const stop = ['stop', 'unsubscribe', 'إيقاف', 'ايقاف', 'الغاء', 'إلغاء', 'توقف'].some((word) => text === word);
    if (stop) {
      await this.database.execute(sql`
        insert into whatsapp_optins (id, wa_id, status, source, evidence, recorded_by, channel, address)
        values (${newId('woe')}, ${from}, 'opted_out', 'stop_keyword', ${eventId}, ${provider}, 'sms', ${from})
      `);
      return { ok: true, stop: true };
    }

    if (body.messageId) {
      const send = (await this.database.execute(sql`
        select id from message_sends where provider_message_id = ${String(body.messageId)} limit 1
      `)) as unknown as Array<Record<string, unknown>>;
      if (send[0]) {
        const kind = String(body.kind ?? 'delivered');
        if (kind === 'delivered') {
          await this.database.execute(sql`update message_sends set status = 'delivered', delivered_at = now() where id = ${String(send[0].id)}`);
        } else if (kind === 'failed') {
          await this.database.execute(sql`update message_sends set status = 'failed', failed_at = now(), error_code = 'provider_failed' where id = ${String(send[0].id)}`);
        }
        await this.database.execute(sql`update provider_events set send_id = ${String(send[0].id)} where provider = ${provider} and provider_event_id = ${eventId}`);
      }
    }
    return { ok: true };
  }

  /**
   * The provider webhook. It lands raw in provider_events first, where the
   * unique (provider, provider_event_id) absorbs a replay, and only then
   * updates the send row. A bounce or a complaint also records the consent row,
   * because that is where every other unsubscribe lives.
   */
  @Public()
  @Post('webhooks/email/:provider')
  async webhook(
    @Param('provider') provider: string,
    @Req() request: { headers: Record<string, string | string[] | undefined>; body?: unknown },
  ) {
    const body = (request.body ?? {}) as {
      eventId?: string;
      messageId?: string;
      kind?: string;
      email?: string;
    };
    const eventId = String(body.eventId ?? '');
    const kind = String(body.kind ?? '');
    const messageId = String(body.messageId ?? '');
    if (!eventId || !kind) return { ok: false, reason: 'event id and kind are required' };

    const inserted = (await this.database.execute(sql`
      insert into provider_events (id, channel, provider, provider_event_id, kind, payload)
      values (${newId('msd')}, 'email', ${provider}, ${eventId}, ${kind}, ${JSON.stringify(body)}::jsonb)
      on conflict (provider, provider_event_id) do nothing
      returning id
    `)) as unknown as Array<Record<string, unknown>>;
    if (inserted.length === 0) return { ok: true, duplicate: true };

    const send = (await this.database.execute(sql`
      select id, address, ad_account_id from message_sends where provider_message_id = ${messageId} limit 1
    `)) as unknown as Array<Record<string, unknown>>;
    const row = send[0];
    if (!row) return { ok: true, unmatched: true };

    if (kind === 'delivered') {
      await this.database.execute(sql`update message_sends set status = 'delivered', delivered_at = now() where id = ${String(row.id)}`);
    } else if (kind === 'bounced' || kind === 'failed') {
      await this.database.execute(sql`update message_sends set status = 'bounced', failed_at = now(), error_code = ${kind} where id = ${String(row.id)}`);
      await this.database.execute(sql`
        insert into whatsapp_optins (id, wa_id, status, source, evidence, recorded_by, channel, address)
        values (${newId('woe')}, ${String(row.address)}, 'opted_out', 'bounce', ${messageId}, ${provider}, 'email', ${String(row.address)})
      `);
    } else if (kind === 'complained') {
      await this.database.execute(sql`update message_sends set status = 'complained', failed_at = now() where id = ${String(row.id)}`);
      await this.database.execute(sql`
        insert into whatsapp_optins (id, wa_id, status, source, evidence, recorded_by, channel, address)
        values (${newId('woe')}, ${String(row.address)}, 'opted_out', 'complaint', ${messageId}, ${provider}, 'email', ${String(row.address)})
      `);
    } else if (kind === 'opened') {
      await this.database.execute(sql`update message_sends set opened_at = coalesce(opened_at, now()) where id = ${String(row.id)}`);
    } else if (kind === 'clicked') {
      await this.database.execute(sql`update message_sends set clicked_at = coalesce(clicked_at, now()) where id = ${String(row.id)}`);
    }
    await this.database.execute(sql`update provider_events set send_id = ${String(row.id)} where provider = ${provider} and provider_event_id = ${eventId}`);
    return { ok: true };
  }
}
