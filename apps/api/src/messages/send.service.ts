import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, type Logger } from '@raqeem/shared';
import { DB, LOGGER } from '../common/tokens';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { smsSegments, templateAllowsSend, TemplatesService, type Channel } from '../templates/templates.service';
import { sendSmtp } from './smtp';
import { signToken } from './tracking.controller';

type Row = Record<string, unknown>;

export interface SendRequest {
  adAccountId: string;
  channel: Channel;
  campaignId?: string | null;
  journeyRunId?: string | null;
  journeyRunStepId?: string | null;
  templateId?: string | null;
  templateName?: string | null;
  language?: string | null;
  pinnedVersion?: number | null;
  contactId?: string | null;
  address: string;
  variables: Record<string, string>;
  requestedBy: string;
}

export interface SendOutcome {
  ok: boolean;
  sendId: string;
  status: 'sent' | 'skipped' | 'failed';
  code?: string;
  reason?: string;
  providerMessageId?: string | null;
}

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * The one send path for every channel and every origin.
 *
 * A campaign fan-out row and a journey step both call sendMessage(); it writes
 * exactly one message_sends row, and a refusal is that row with status skipped
 * and its code, never an exception. The gate runs in one order for all three
 * channels, and the channel-specific checks are skipped by channel rather than
 * living in a second function.
 */
@Injectable()
export class SendService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(WhatsappService) private readonly whatsapp: WhatsappService,
    @Inject(TemplatesService) private readonly templates: TemplatesService,
  ) {}

  /**
   * Marketing or not. The frequency and daily caps exist to stop a marketing
   * message from piling onto the same person; a transactional or utility send
   * (a booking confirmation, an account notice) must never be held back by one,
   * so both caps read this and skip themselves for anything but marketing.
   */
  private async isMarketing(request: SendRequest): Promise<boolean> {
    if (request.templateId) {
      const found = rows(
        await this.database.execute(sql`
          select category from message_templates where id = ${request.templateId} limit 1
        `),
      )[0];
      if (found) return String(found.category ?? '').toLowerCase().includes('market');
    }
    if (request.channel === 'whatsapp' && request.templateName) {
      const mirror = rows(
        await this.database.execute(sql`
          select category from whatsapp_templates
           where name = ${request.templateName} and language = ${request.language ?? 'ar'} limit 1
        `),
      )[0];
      if (mirror) return String(mirror.category ?? '').toLowerCase().includes('market');
    }
    // Unknown category is treated as marketing: the safe side is not to send.
    return true;
  }

  /** The gate, in order, first failure wins. */
  private async check(request: SendRequest): Promise<{ ok: boolean; code?: string; reason?: string }> {
    const marketing = await this.isMarketing(request);
    // 1. campaign state and cap
    if (request.campaignId) {
      const campaign = rows(
        await this.database.execute(sql`
          select id, status, send_cap, sent_count, failed_count, skipped_count
            from message_campaigns where id = ${request.campaignId} and ad_account_id = ${request.adAccountId} limit 1
        `),
      )[0];
      if (!campaign) return { ok: false, code: 'campaign_not_approved', reason: 'الحملة غير موجودة' };
      if (String(campaign.status) === 'cancelled') return { ok: false, code: 'campaign_canceled', reason: 'الحملة ملغاة' };
      const cap = campaign.send_cap === null || campaign.send_cap === undefined ? null : Number(campaign.send_cap);
      if (cap !== null) {
        const used = Number(campaign.sent_count ?? 0) + Number(campaign.failed_count ?? 0) + Number(campaign.skipped_count ?? 0);
        if (used >= cap) return { ok: false, code: 'campaign_cap_reached', reason: `سقف الحملة ${cap} بلغ نهايته` };
      }
    }

    // 2. the channel identity
    if (request.channel !== 'whatsapp') {
      const account = rows(
        await this.database.execute(sql`
          select status, domain_status, sender_status, daily_cap
            from channel_accounts
           where ad_account_id = ${request.adAccountId} and channel = ${request.channel}
           limit 1
        `),
      )[0];
      if (!account || String(account.status) !== 'active') {
        return { ok: false, code: 'channel_inactive', reason: 'قناة الإرسال غير مهيّأة أو موقوفة' };
      }
      if (request.channel === 'email' && String(account.domain_status) !== 'verified') {
        return { ok: false, code: 'domain_unverified', reason: 'نطاق الإرسال غير موثّق (SPF وDKIM وDMARC)' };
      }
      if (request.channel === 'sms' && String(account.sender_status) !== 'approved') {
        return { ok: false, code: 'sender_unapproved', reason: 'معرّف المرسل غير معتمد' };
      }

      // 7. the daily cap for the channel, marketing only
      const dailyCap =
        !marketing || account.daily_cap === null || account.daily_cap === undefined ? null : Number(account.daily_cap);
      if (dailyCap !== null) {
        const today = rows(
          await this.database.execute(sql`
            select count(*)::int as n from message_sends
             where ad_account_id = ${request.adAccountId} and channel = ${request.channel}
               and status in ('sent', 'delivered') and queued_at > now() - interval '24 hours'
          `),
        )[0];
        if (Number(today?.n ?? 0) >= dailyCap) {
          return { ok: false, code: 'daily_cap_reached', reason: `سقف اليوم ${dailyCap} بلغ نهايته` };
        }
      }
    }

    // 3. the template, through the one gate
    const template = await templateAllowsSend(this.database, {
      channel: request.channel,
      templateId: request.templateId ?? null,
      templateName: request.templateName ?? null,
      language: request.language ?? null,
      pinnedVersion: request.pinnedVersion ?? null,
    });
    if (!template.ok) return { ok: false, code: template.code, reason: template.reason };

    // 4. the address is valid for the channel: a data error is reported before anything else
    const address = request.address.trim();
    if (request.channel === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
      return { ok: false, code: 'invalid_address', reason: 'عنوان بريد غير صالح' };
    }
    if (request.channel !== 'email' && !/^\+?[0-9]{8,15}$/.test(address.replace(/[\s-]/g, ''))) {
      return { ok: false, code: 'invalid_address', reason: 'رقم غير صالح بصيغة E.164' };
    }

    // 5. consent, with its source: a consent without a source is no consent
    const consent = rows(
      await this.database.execute(sql`
        select status, source, expires_at from whatsapp_optins
         where channel = ${request.channel} and address = ${request.address}
         order by recorded_at desc limit 1
      `),
    )[0];
    if (!consent) return { ok: false, code: 'no_opt_in', reason: 'لا موافقة مسجَّلة لهذا العنوان' };
    // Consent says we may write; verification says the address is really theirs.
    // A form claim is unverified until a confirmation click or a WhatsApp reply.
    if (request.channel === 'email' && !marketing) {
      // transactional: no verification needed, a confirmation must be able to leave
    } else if (request.channel === 'email') {
      const verified = rows(
        await this.database.execute(sql`
          select verified_at from contact_addresses
           where ad_account_id = ${request.adAccountId} and channel = 'email' and lower(address) = lower(${address})
           limit 1
        `),
      )[0];
      if (verified && !verified.verified_at) {
        return { ok: false, code: 'address_unverified', reason: 'العنوان غير موثّق: لم يؤكّد صاحبه بعد' };
      }
    }
    if (String(consent.status) === 'opted_out') return { ok: false, code: 'opted_out', reason: 'طلب إيقاف مسجَّل' };
    if (!String(consent.source ?? '').trim()) {
      return { ok: false, code: 'consent_no_source', reason: 'الموافقة بلا مصدر لا تُحتسب' };
    }
    if (consent.expires_at && new Date(String(consent.expires_at)).getTime() < Date.now()) {
      return { ok: false, code: 'no_opt_in', reason: 'الموافقة منتهية' };
    }

    // 6. frequency, marketing only: no other marketing send to this address in
    //    24h, the same campaign excluded. A transactional send skips this and
    //    the daily cap above, so a confirmation always leaves.
    const recent = marketing
      ? rows(
      await this.database.execute(sql`
        select id, queued_at, campaign_id from message_sends
         where ad_account_id = ${request.adAccountId} and channel = ${request.channel} and address = ${address}
           and status in ('sent', 'delivered')
           and queued_at > now() - interval '24 hours'
           and (${request.campaignId ?? null}::text is null or campaign_id is distinct from ${request.campaignId ?? null}::text)
         order by queued_at desc limit 1
      `),
      )[0]
      : undefined;
    if (recent) {
      // The reason names the send that capped it, so a skipped row is not read
      // as a fault: it says which message already went to this address and when.
      const when = new Date(String(recent.queued_at)).toISOString().replace('T', ' ').slice(0, 16);
      const from = recent.campaign_id ? `الحملة ${String(recent.campaign_id)}` : 'إرسال آخر';
      return {
        ok: false,
        code: 'frequency_cap',
        reason: `سُبقت برسالة من ${from} في ${when} (خلال 24 ساعة): ${String(recent.id)}`,
      };
    }

    return { ok: true };
  }

  /** Render, write the row, then call the provider. Never throws a refusal. */
  async sendMessage(request: SendRequest): Promise<SendOutcome> {
    const sendId = newId('msd');
    const gate = await this.check(request);

    const templateRow = request.templateId
      ? rows(await this.database.execute(sql`select * from message_templates where id = ${request.templateId} limit 1`))[0]
      : undefined;

    const rendered = templateRow ? this.templates.render(templateRow, request.variables) : null;
    if (gate.ok && rendered && !rendered.ok) {
      return this.writeSkipped(sendId, request, rendered.reason ?? 'missing_variable', 'تعذّر تجهيز النص', templateRow);
    }
    if (!gate.ok) {
      return this.writeSkipped(sendId, request, gate.code ?? 'refused', gate.reason ?? 'مرفوضة', templateRow);
    }

    const body = rendered?.text ?? '';
    const subject = rendered?.subject ?? null;
    const base = process.env.MESSAGING_PUBLIC_URL ?? '';
    // The open pixel is injected, never authored: a template cannot ship without it.
    const html =
      request.channel === 'email' && base
        ? `${rendered?.html ?? ''}<img src="${base}/o/${signToken(sendId, 'open')}.gif" width="1" height="1" alt="" />`
        : (rendered?.html ?? null);
    const segments = request.channel === 'sms' ? smsSegments(body) : null;
    if (segments !== null && segments > 3) {
      return this.writeSkipped(sendId, request, 'sms_too_long', `النص ${segments} مقاطع والحد 3`, templateRow);
    }

    await this.database.execute(sql`
      insert into message_sends
        (id, ad_account_id, channel, campaign_id, journey_run_id, journey_run_step_id, template_id, template_version,
         template_name, template_language, contact_id, address, variables, rendered_subject, rendered_body, rendered_html,
         status, provider, created_by)
      values (${sendId}, ${request.adAccountId}, ${request.channel}, ${request.campaignId ?? null},
              ${request.journeyRunId ?? null}, ${request.journeyRunStepId ?? null}, ${request.templateId ?? null},
              ${request.pinnedVersion ?? null}, ${request.templateName ?? null}, ${request.language ?? null},
              ${request.contactId ?? null}, ${request.address}, ${JSON.stringify(request.variables)}::jsonb,
              ${subject}, ${body}, ${html}, 'sending',
              ${request.channel === 'whatsapp' ? 'whatsapp_cloud' : request.channel === 'email' ? 'mock_smtp' : 'mock_sms'},
              ${request.requestedBy})
    `);

    if (request.channel === 'whatsapp') {
      const outcome = await this.whatsapp.send(
        {
          to: request.address,
          template: {
            name: request.templateName ?? '',
            language: request.language ?? 'ar',
            bodyParams: Object.values(request.variables),
          },
        },
        request.campaignId ? 'campaign' : 'journey',
      );
      const ok = outcome.ok === true;
      const providerMessageId =
        (outcome.body as { providerMessageId?: string } | undefined)?.providerMessageId ?? null;
      const code = (outcome.body as { code?: string } | undefined)?.code ?? null;
      await this.database.execute(sql`
        update message_sends
           set status = ${ok ? 'sent' : 'failed'},
               provider_message_id = ${providerMessageId},
               sent_at = ${ok ? new Date().toISOString() : null}::timestamptz,
               failed_at = ${ok ? null : new Date().toISOString()}::timestamptz,
               refusal_code = ${ok ? null : code},
               error_code = ${ok ? null : code},
               attempts = attempts + 1
         where id = ${sendId}
      `);
      return { ok, sendId, status: ok ? 'sent' : 'failed', code: code ?? undefined, providerMessageId };
    }

    // Email and SMS go to the adapter for their channel. Until a provider is
    // configured the channel account is inactive, so the gate above already
    // refused; reaching here means a real identity exists.
    const answer = await this.deliver(request, { subject, body, html });
    await this.database.execute(sql`
      update message_sends
         set status = ${answer.ok ? 'sent' : 'failed'},
             provider_message_id = ${answer.providerMessageId ?? null},
             sent_at = ${answer.ok ? new Date().toISOString() : null}::timestamptz,
             failed_at = ${answer.ok ? null : new Date().toISOString()}::timestamptz,
             error_code = ${answer.ok ? null : (answer.code ?? 'provider_error')},
             error_message = ${answer.ok ? null : (answer.reason ?? null)},
             attempts = attempts + 1
       where id = ${sendId}
    `);
    return { ok: answer.ok, sendId, status: answer.ok ? 'sent' : 'failed', code: answer.code, providerMessageId: answer.providerMessageId ?? null };
  }

  /**
   * The provider adapters. The mock records the call and can be told to fail,
   * so the whole path is demoable with no credential; slice 3 puts a real SMTP
   * transport behind the same call.
   */
  private async deliver(
    request: SendRequest,
    content: { subject: string | null; body: string; html: string | null },
  ): Promise<{ ok: boolean; providerMessageId?: string | null; code?: string; reason?: string }> {
    const forced = process.env.MESSAGING_MOCK_FAIL === '1';
    if (forced) return { ok: false, code: 'mock_failure', reason: 'المزوّد الوهمي مُعدّ للفشل' };

    // Email goes to a real SMTP server when one is configured. On the box that
    // is the local catcher, so the whole path runs with no credential; on live
    // it is the relay behind his verified domain.
    if (request.channel === 'email' && process.env.EMAIL_SMTP_HOST) {
      const account = rows(
        await this.database.execute(sql`
          select from_address, from_name from channel_accounts
           where ad_account_id = ${request.adAccountId} and channel = 'email' limit 1
        `),
      )[0];
      const from = account?.from_address ? String(account.from_address) : 'no-reply@localhost';
      const answer = await sendSmtp({
        host: process.env.EMAIL_SMTP_HOST,
        port: Number(process.env.EMAIL_SMTP_PORT ?? 1025),
        from,
        to: request.address,
        subject: content.subject ?? '',
        text: content.body,
        html: content.html,
      });
      return { ok: answer.ok, providerMessageId: answer.messageId ?? null, code: answer.code, reason: answer.reason };
    }
    this.logger.info(
      {
        channel: request.channel,
        to: request.address,
        subject: content.subject,
        length: content.body.length,
      },
      'mock provider accepted a message',
    );
    return { ok: true, providerMessageId: `mock_${request.channel}_${newId('msd').slice(4)}` };
  }

  private async writeSkipped(
    sendId: string,
    request: SendRequest,
    code: string,
    reason: string,
    templateRow: Row | undefined,
  ): Promise<SendOutcome> {
    const fallback = templateRow ? String(templateRow.body_text ?? '') : '';
    await this.database.execute(sql`
      insert into message_sends
        (id, ad_account_id, channel, campaign_id, journey_run_id, journey_run_step_id, template_id, template_version,
         template_name, template_language, contact_id, address, variables, rendered_body, status, refusal_code,
         refusal_reason, created_by)
      values (${sendId}, ${request.adAccountId}, ${request.channel}, ${request.campaignId ?? null},
              ${request.journeyRunId ?? null}, ${request.journeyRunStepId ?? null}, ${request.templateId ?? null},
              ${request.pinnedVersion ?? null}, ${request.templateName ?? null}, ${request.language ?? null},
              ${request.contactId ?? null}, ${request.address}, ${JSON.stringify(request.variables)}::jsonb,
              ${fallback}, 'skipped', ${code}, ${reason}, ${request.requestedBy})
    `);
    return { ok: false, sendId, status: 'skipped', code, reason };
  }

  async detail(adAccountId: string, sendId: string) {
    const found = rows(
      await this.database.execute(sql`
        select * from message_sends where id = ${sendId} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`send ${sendId} not found`);
    return found;
  }
}
