import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, ValidationError, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { resolveRecipients, type AddressAudience, type SegmentAudience } from './audience';
import { SendService } from './send.service';
import { TemplatesService } from '../templates/templates.service';

type Row = Record<string, unknown>;

export interface ChannelCampaignInput {
  channel: 'email' | 'sms';
  name: string;
  templateId: string;
  audience: AddressAudience | SegmentAudience;
  sendCap?: number | null;
  variables?: Record<string, string>;
}

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * Email and SMS campaigns.
 *
 * The header lives in message_campaigns with its channel, the per-recipient
 * fan-out row in message_campaign_recipients, and every actual send goes through
 * SendService, which owns the gate and writes the one message_sends row. So a
 * campaign screen and a journey step produce the same kind of record.
 */
@Injectable()
export class ChannelCampaignsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(SendService) private readonly sends: SendService,
    @Inject(TemplatesService) private readonly templates: TemplatesService,
  ) {}

  async list(adAccountId: string, channel: 'email' | 'sms') {
    const list = rows(
      await this.database.execute(sql`
        select id, name, channel, template_id, template_version, status, recipient_count, sent_count,
               failed_count, skipped_count, created_by, created_at, started_at, finished_at
          from message_campaigns
         where ad_account_id = ${adAccountId} and channel = ${channel}
           and created_by not like 'migration:%'
         order by created_at desc
         limit 100
      `),
    );
    return list.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      channel: String(row.channel),
      templateId: row.template_id ? String(row.template_id) : null,
      templateVersion: row.template_version === null || row.template_version === undefined ? null : Number(row.template_version),
      status: String(row.status),
      recipientCount: Number(row.recipient_count ?? 0),
      sentCount: Number(row.sent_count ?? 0),
      failedCount: Number(row.failed_count ?? 0),
      skippedCount: Number(row.skipped_count ?? 0),
      createdBy: String(row.created_by),
      createdAt: new Date(String(row.created_at)).toISOString(),
      startedAt: row.started_at ? new Date(String(row.started_at)).toISOString() : null,
      finishedAt: row.finished_at ? new Date(String(row.finished_at)).toISOString() : null,
    }));
  }

  async create(adAccountId: string, input: ChannelCampaignInput, actor: string, requestId?: string) {
    const template = rows(
      await this.database.execute(sql`
        select id, slug, language, version, status from message_templates
         where id = ${input.templateId} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!template) throw new NotFoundException(`template ${input.templateId} not found`);
    // A campaign with nobody to send to is not a campaign. Refusing it here means
    // a screen can never show "sent" against zero recipients.
    const audience = await resolveRecipients(this.database, adAccountId, input.audience);
    if (audience.recipients.length === 0) {
      // The refusal carries its own code, so a segment that went stale says
      // segment_stale rather than the generic empty-audience reason.
      throw new ValidationError(
        audience.note ?? 'الجمهور فارغ: لا عنوان واحد يطابق هذا الفلتر، فلا تُنشأ حملة بلا مستلمين',
        audience.refusal ? { reason: audience.refusal } : undefined,
      );
    }
    const id = newId('mcp');
    await this.database.execute(sql`
      insert into message_campaigns
        (id, ad_account_id, name, channel, template_name, template_language, template_id, template_version,
         template_params, audience, status, send_cap, created_by)
      values (${id}, ${adAccountId}, ${input.name}, ${input.channel}, ${String(template.slug)},
              ${String(template.language)}, ${String(template.id)}, ${Number(template.version)},
              ${JSON.stringify(input.variables ?? {})}::jsonb,
              ${JSON.stringify(audience.pin ? { ...input.audience, ...audience.pin } : input.audience)}::jsonb,
              'draft', ${input.sendCap ?? null}, ${actor})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'message.campaign_created',
      entityType: 'message_campaign',
      entityId: id,
      adAccountId,
      after: { channel: input.channel, template: String(template.slug), version: Number(template.version) },
      requestId,
    });
    return this.detail(adAccountId, id);
  }


  /** The reason a send refused, kept where the operator will look next time. */
  private async recordRefusal(adAccountId: string, campaignId: string, code: string, note: string | null) {
    await this.database.execute(sql`
      update message_campaigns
         set last_refusal_code = ${code}, last_refusal_note = ${note}, last_refusal_at = now()
       where id = ${campaignId} and ad_account_id = ${adAccountId}
    `);
  }

  private async clearRefusal(adAccountId: string, campaignId: string) {
    await this.database.execute(sql`
      update message_campaigns
         set last_refusal_code = null, last_refusal_note = null, last_refusal_at = null
       where id = ${campaignId} and ad_account_id = ${adAccountId}
    `);
  }

  async detail(adAccountId: string, id: string) {
    const found = rows(
      await this.database.execute(sql`
        select * from message_campaigns where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`campaign ${id} not found`);
    const recipients = rows(
      await this.database.execute(sql`
        select r.id, r.contact_key, r.address, r.name, r.status, r.refusal_code, r.refusal_reason,
               r.provider_message_id, r.send_id, r.rendered_body, r.sent_at, s.rendered_subject, s.id as send_row_id
          from message_campaign_recipients r
          left join message_sends s on s.id = r.send_id
         where r.campaign_id = ${id}
         order by r.created_at
         limit 500
      `),
    );
    return {
      id: String(found.id),
      name: String(found.name),
      lastRefusal: found.last_refusal_code
        ? {
            code: String(found.last_refusal_code),
            note: found.last_refusal_note ? String(found.last_refusal_note) : null,
            at: found.last_refusal_at ? new Date(String(found.last_refusal_at)).toISOString() : null,
          }
        : null,
      channel: String(found.channel),
      templateId: found.template_id ? String(found.template_id) : null,
      templateVersion: found.template_version === null || found.template_version === undefined ? null : Number(found.template_version),
      status: String(found.status),
      audience: (found.audience ?? {}) as Record<string, unknown>,
      sendCap: found.send_cap === null || found.send_cap === undefined ? null : Number(found.send_cap),
      recipientCount: Number(found.recipient_count ?? 0),
      sentCount: Number(found.sent_count ?? 0),
      failedCount: Number(found.failed_count ?? 0),
      skippedCount: Number(found.skipped_count ?? 0),
      createdAt: new Date(String(found.created_at)).toISOString(),
      recipients: recipients.map((row) => ({
        id: String(row.id),
        contactKey: String(row.contact_key),
        address: row.address ? String(row.address) : null,
        name: row.name ? String(row.name) : null,
        status: String(row.status),
        refusalCode: row.refusal_code ? String(row.refusal_code) : null,
        refusalReason: row.refusal_reason ? String(row.refusal_reason) : null,
        providerMessageId: row.provider_message_id ? String(row.provider_message_id) : null,
        sendId: row.send_id ? String(row.send_id) : null,
        renderedBody: row.rendered_body ? String(row.rendered_body) : null,
        renderedSubject: row.rendered_subject ? String(row.rendered_subject) : null,
        sendRowId: row.send_row_id ? String(row.send_row_id) : null,
        sentAt: row.sent_at ? new Date(String(row.sent_at)).toISOString() : null,
      })),
    };
  }

  /** The count and the exact text per recipient, before anything is written. */
  async preview(adAccountId: string, input: ChannelCampaignInput) {
    const template = rows(
      await this.database.execute(sql`
        select * from message_templates where id = ${input.templateId} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!template) throw new NotFoundException(`template ${input.templateId} not found`);
    const resolved = await resolveRecipients(this.database, adAccountId, input.audience);
    const previews = resolved.recipients.slice(0, 200).map((recipient) => {
      const values = { ...(input.variables ?? {}), name: recipient.name ?? (input.variables?.name ?? ''), phone: recipient.waId };
      const rendered = this.templates.render(template, values);
      return {
        contactKey: recipient.contactKey,
        address: recipient.address ?? null,
        name: recipient.name,
        ok: rendered.ok,
        subject: rendered.subject ?? null,
        body: rendered.ok ? rendered.text : null,
        reason: rendered.ok ? null : (rendered.reason ?? null),
      };
    });
    return {
      recipientCount: resolved.recipients.length,
      note: resolved.note,
      templateApproved: String(template.status) === 'approved',
      templateVersion: Number(template.version),
      previews,
    };
  }

  /**
   * Fan out through the one send path. Each recipient row is claimed from
   * pending before the send, so calling this again never messages anybody twice.
   */
  async send(adAccountId: string, id: string, actor: string, options: { dryRun?: boolean; limit?: number }, requestId?: string) {
    const found = rows(
      await this.database.execute(sql`
        select * from message_campaigns where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`campaign ${id} not found`);
    if (String(found.status) === 'cancelled') return { ok: false, reason: 'cancelled', sent: 0, failed: 0, skipped: 0 };

    const channel = String(found.channel) as 'email' | 'sms';
    const dryRun = options.dryRun === true;
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const resolved = await resolveRecipients(this.database, adAccountId, (found.audience ?? {}) as AddressAudience | SegmentAudience);

    // A segment that moved or emptied since approval stops the send with the
    // reason it stopped, and the campaign keeps the state it had.
    if (resolved.refusal && !dryRun) {
      await this.recordRefusal(adAccountId, id, resolved.refusal, resolved.note);
      return { ok: false, reason: resolved.refusal, note: resolved.note, sent: 0, failed: 0, skipped: 0, remaining: 0 };
    }

    // Nothing to do is not "sent". A campaign that reaches a send with no
    // recipient keeps the state it had and says why.
    if (resolved.recipients.length === 0 && !dryRun) {
      const existing = Number(
        rows(await this.database.execute(sql`select count(*)::int as n from message_campaign_recipients where campaign_id = ${id}`))[0]?.n ?? 0,
      );
      if (existing === 0) {
        await this.recordRefusal(adAccountId, id, 'no_recipients', resolved.note);
        return { ok: false, reason: 'no_recipients', note: resolved.note, sent: 0, failed: 0, skipped: 0, remaining: 0 };
      }
    }

    if (dryRun) {
      return {
        ok: true,
        dryRun: true,
        sent: 0,
        failed: 0,
        skipped: 0,
        remaining: resolved.recipients.length,
        previews: resolved.recipients.map((recipient) => ({
          contactKey: recipient.contactKey,
          address: recipient.address ?? null,
          name: recipient.name,
        })),
      };
    }

    // Materialise the fan-out rows once.
    for (const recipient of resolved.recipients) {
      await this.database.execute(sql`
        insert into message_campaign_recipients
          (id, campaign_id, ad_account_id, contact_key, wa_id, name, status, channel, address, dry_run)
        values (${newId('mcr')}, ${id}, ${adAccountId}, ${recipient.contactKey}, ${recipient.waId},
                ${recipient.name}, 'pending', ${channel}, ${recipient.address ?? null}, false)
        on conflict (campaign_id, contact_key) do nothing
      `);
    }

    await this.database.execute(sql`
      update message_campaigns
         set status = 'sending', recipient_count = (select count(*) from message_campaign_recipients where campaign_id = ${id}),
             started_at = coalesce(started_at, now()), updated_at = now()
       where id = ${id}
    `);

    const pending = rows(
      await this.database.execute(sql`
        select id, contact_key, address, name from message_campaign_recipients
         where campaign_id = ${id} and status = 'pending'
         order by created_at
         limit ${limit}
      `),
    );

    let sent = 0;
    let failed = 0;
    let skipped = 0;
    for (const recipient of pending) {
      const claimed = rows(
        await this.database.execute(sql`
          update message_campaign_recipients set status = 'sending'
           where id = ${String(recipient.id)} and status = 'pending'
           returning id
        `),
      );
      if (claimed.length === 0) continue;
      const outcome = await this.sends.sendMessage({
        adAccountId,
        channel,
        campaignId: id,
        templateId: found.template_id ? String(found.template_id) : null,
        templateName: found.template_name ? String(found.template_name) : null,
        language: found.template_language ? String(found.template_language) : null,
        pinnedVersion: found.template_version === null || found.template_version === undefined ? null : Number(found.template_version),
        contactId: String(recipient.contact_key),
        address: String(recipient.address ?? recipient.contact_key),
        variables: { ...((found.template_params ?? {}) as Record<string, string>), name: recipient.name ? String(recipient.name) : '' },
        requestedBy: actor,
      });
      await this.database.execute(sql`
        update message_campaign_recipients
           set status = ${outcome.status},
               send_id = ${outcome.sendId},
               refusal_code = ${outcome.code ?? null},
               refusal_reason = ${outcome.reason ?? null},
               provider_message_id = ${outcome.providerMessageId ?? null},
               sent_at = ${outcome.status === 'sent' ? new Date().toISOString() : null}::timestamptz
         where id = ${String(recipient.id)}
      `);
      if (outcome.status === 'sent') sent += 1;
      else if (outcome.status === 'skipped') skipped += 1;
      else failed += 1;
    }

    const remaining = Number(
      rows(
        await this.database.execute(sql`
          select count(*)::int as n from message_campaign_recipients where campaign_id = ${id} and status in ('pending','sending')
        `),
      )[0]?.n ?? 0,
    );
    await this.database.execute(sql`
      update message_campaigns
         set sent_count = (select count(*) from message_campaign_recipients where campaign_id = ${id} and status = 'sent'),
             failed_count = (select count(*) from message_campaign_recipients where campaign_id = ${id} and status = 'failed'),
             skipped_count = (select count(*) from message_campaign_recipients where campaign_id = ${id} and status = 'skipped'),
             status = ${remaining === 0 ? 'sent' : 'sending'},
             finished_at = ${remaining === 0 ? new Date().toISOString() : null}::timestamptz,
             updated_at = now()
       where id = ${id}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'message.campaign_sent',
      entityType: 'message_campaign',
      entityId: id,
      adAccountId,
      after: { channel, sent, failed, skipped, remaining },
      requestId,
    });
    // A send that actually ran clears the last refusal: the reason is history now.
    if (sent > 0 || failed > 0) await this.clearRefusal(adAccountId, id);
    return { ok: true, sent, failed, skipped, remaining };
  }

  async cancel(adAccountId: string, id: string, actor: string, requestId?: string) {
    await this.database.execute(sql`
      update message_campaigns set status = 'cancelled', updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId} and status in ('draft','sending')
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'message.campaign_cancelled',
      entityType: 'message_campaign',
      entityId: id,
      adAccountId,
      requestId,
    });
    return this.detail(adAccountId, id);
  }
}
