import { Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { SendService } from '../messages/send.service';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const TTL_DAYS = 7;

/**
 * Double opt-in.
 *
 * One single-use token per address, hashed at rest, with an expiry. The click is
 * what proves the address belongs to the person; it flips verified_at, records
 * verified_source='double_opt_in', and writes the click as its own consent event.
 */
@Injectable()
export class ConfirmationsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SendService) private readonly sends: SendService,
  ) {}

  /** Ask for a confirmation link. Refuses politely when the address is already verified. */
  async request(adAccountId: string, input: { address: string; templateId?: string | null }, actor: string) {
    const address = input.address.trim().toLowerCase();
    const row = rows(
      await this.database.execute(sql`
        select contact_key, address, verified_at from contact_addresses
         where ad_account_id = ${adAccountId} and channel = 'email' and lower(address) = ${address} limit 1
      `),
    )[0];
    if (!row) return { ok: false, code: 'address_unknown', reason: 'هذا العنوان غير مسجَّل عندنا' };
    if (row.verified_at) {
      return { ok: false, code: 'already_verified', reason: 'العنوان موثّق بالفعل: لا حاجة لتأكيد جديد' };
    }

    const token = randomBytes(32).toString('hex');
    const id = newId('ecf');
    await this.database.execute(sql`
      insert into email_confirmations (id, ad_account_id, contact_key, address, token_hash, expires_at, created_by)
      values (${id}, ${adAccountId}, ${String(row.contact_key)}, ${String(row.address)}, ${hashToken(token)},
              now() + interval '${sql.raw(String(TTL_DAYS))} days', ${actor})
    `);
    const base = process.env.MESSAGING_PUBLIC_URL ?? '';
    const link = `${base}/confirm/${token}`;

    // The email is transactional, so the gate lets it out even though the address
    // is unverified: that is the whole point of the flow.
    let sent: { ok: boolean; code?: string } = { ok: false, code: 'no_template' };
    if (input.templateId) {
      // The template's own category is what makes this send transactional: a
      // marketing template would be refused by the very gate this flow exists to
      // clear, so it is refused here with a reason instead of silently.
      const category = rows(
        await this.database.execute(sql`select category from message_templates where id = ${input.templateId} limit 1`),
      )[0];
      if (category && String(category.category ?? '').toLowerCase().includes('market')) {
        return {
          ok: false,
          code: 'template_is_marketing',
          reason: 'القالب المختار تسويقي: اختر قالبًا من نوع utility أو transactional لرسالة التأكيد',
        };
      }
      const outcome = await this.sends.sendMessage({
        adAccountId,
        channel: 'email',
        templateId: input.templateId,
        contactId: String(row.contact_key),
        address: String(row.address),
        variables: { confirm_url: link, name: '' },
        requestedBy: actor,
      });
      sent = { ok: outcome.ok, code: outcome.code };
    }
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'email.confirmation_requested', entityType: 'contact_address',
      entityId: id, adAccountId, after: { address: String(row.address), sent: sent.ok },
    });
    return {
      ok: true,
      confirmationId: id,
      expiresInDays: TTL_DAYS,
      sent: sent.ok,
      sendCode: sent.ok ? null : (sent.code ?? null),
      link,
      note: sent.ok
        ? null
        : 'لم يُرسل بريد: اختر قالبًا معتمدًا للتأكيد، أو انسخ اللينك وابعته بنفسك.',
    };
  }

  /**
   * The click. Single use, expiry-checked, and it records itself as a consent
   * event so the panel can say how the address came to be verified.
   */
  async confirm(token: string, context: { ip: string | null; userAgent: string | null }) {
    const hashed = hashToken(token);
    const row = rows(
      await this.database.execute(sql`
        select id, ad_account_id, contact_key, address, expires_at, used_at
          from email_confirmations where token_hash = ${hashed} limit 1
      `),
    )[0];
    if (!row) return { ok: false, code: 'confirmation_not_found', reason: 'هذا الرابط غير صالح' };
    if (row.used_at) return { ok: false, code: 'confirmation_used', reason: 'هذا الرابط استُخدم من قبل' };
    if (new Date(String(row.expires_at)).getTime() < Date.now()) {
      return { ok: false, code: 'confirmation_expired', reason: 'انتهت صلاحية هذا الرابط: اطلب رابطًا جديدًا' };
    }
    const adAccountId = String(row.ad_account_id);
    const address = String(row.address);
    const contactKey = String(row.contact_key);

    await this.database.execute(sql`
      update contact_addresses
         set verified_at = now(), verified_source = 'double_opt_in', verified_by = 'contact'
       where ad_account_id = ${adAccountId} and channel = 'email' and lower(address) = lower(${address})
    `);
    await this.database.execute(sql`update email_confirmations set used_at = now() where id = ${String(row.id)}`);
    // the click is a consent event of its own, with its evidence
    await this.database.execute(sql`
      insert into whatsapp_optins (id, wa_id, status, source, evidence, recorded_by, channel, address)
      values (${newId('woe')}, ${contactKey}, 'opted_in', 'double_opt_in',
              ${JSON.stringify({ kind: 'double_opt_in', confirmation_id: String(row.id), ip_hash: context.ip, ua: context.userAgent })},
              ${'contact:confirm'}, 'email', ${address})
    `);
    await this.audit.record({
      actorType: 'user', actorId: contactKey, action: 'email.confirmed', entityType: 'contact_address',
      entityId: String(row.id), adAccountId, after: { address },
    });
    return { ok: true, address };
  }

  /** The screen: every email address, and how it came to be verified. */
  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select ca.contact_key, ca.address, ca.verified_at, ca.verified_source, ca.verified_by, ca.source,
               (select id from email_confirmations c where c.ad_account_id = ca.ad_account_id and lower(c.address) = lower(ca.address)
                 order by c.created_at desc limit 1) as last_confirmation_id,
               (select expires_at from email_confirmations c where c.ad_account_id = ca.ad_account_id and lower(c.address) = lower(ca.address)
                 order by c.created_at desc limit 1) as last_expires_at
          from contact_addresses ca
         where ca.ad_account_id = ${adAccountId} and ca.channel = 'email'
         order by ca.address limit 1000
      `),
    );
    return list.map((row) => ({
      contactKey: String(row.contact_key),
      address: String(row.address),
      source: String(row.source),
      verified: Boolean(row.verified_at),
      verifiedAt: row.verified_at ? new Date(String(row.verified_at)).toISOString() : null,
      verifiedSource: row.verified_source ? String(row.verified_source) : null,
      verifiedBy: row.verified_by ? String(row.verified_by) : null,
      lastExpiresAt: row.last_expires_at ? new Date(String(row.last_expires_at)).toISOString() : null,
    }));
  }
}
