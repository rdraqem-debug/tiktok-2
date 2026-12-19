import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { approvedTemplate } from '@raqeem/whatsapp';
import { newId, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { CrmService } from '../crm/crm.service';
import { resolveRecipients, type Audience, type Recipient } from './audience';
import { readConnectorAnswer } from './connector-outcome';
import { previewOf, resolveParams, templateBody, unboundPlaceholders, type ParamBinding } from './templates';

type Row = Record<string, unknown>;

export interface CampaignInput {
  name: string;
  templateName: string;
  templateLanguage: string;
  templateParams?: ParamBinding[];
  audience: Audience;
}

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * Template campaigns: a segment, one approved template, and a row per recipient
 * saying exactly what happened to them.
 *
 * The connector does the sending, so opt-in, the 24-hour window and template
 * approval are enforced where they already live. What this service adds is the
 * decision - who, with which parameters - and the record of it. A recipient row
 * is claimed before the send, so re-running a send never messages anybody twice.
 */
@Injectable()
export class MessageCampaignsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WhatsappService) private readonly whatsapp: WhatsappService,
    @Inject(CrmService) private readonly crm: CrmService,
  ) {}

  /**
   * Each recipient's own values for the bindings. The CRM customer name wins
   * over the WhatsApp profile name, because that is the name the user knows the
   * person by; when the CRM cannot be read we fall back rather than send blank.
   */
  private async withValues(recipients: Recipient[], bindings: ParamBinding[]) {
    const needsName = bindings.some((binding) => typeof binding === 'object' && binding.field === 'name');
    const crmNames = new Map<string, string>();
    if (needsName && recipients.length > 0) {
      try {
        const found = await this.crm.byHandles(recipients.map((recipient) => recipient.waId));
        for (const [handle, contact] of found) crmNames.set(handle, contact.name);
      } catch {
        // A CRM that cannot be read only costs the name; the fallback below stands.
      }
    }
    const digits = (value: string) => value.replace(/[^0-9]/g, '');
    return recipients.map((recipient) => {
      const isPhone = (value: string | null) =>
        Boolean(value) && digits(String(value)).length > 0 && digits(String(value)) === digits(recipient.waId);
      // A CRM "name" that is only the phone number is not a name, and it must
      // not erase the WhatsApp profile name either. When nothing usable is left
      // the binding stays empty, so {{1}} shows in the preview instead of
      // greeting someone by their number.
      const crmName = crmNames.get(recipient.waId) ?? null;
      const name = !isPhone(crmName) && crmName ? crmName : !isPhone(recipient.name) ? (recipient.name ?? null) : null;
      return {
        recipient,
        values: { name, phone: recipient.waId, campaign: recipient.campaign },
      };
    });
  }

  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select id, name, template_name, template_language, audience, status, recipient_count, sent_count,
               failed_count, skipped_count, created_by, created_at, started_at, finished_at
          from message_campaigns
         where ad_account_id = ${adAccountId}
         order by created_at desc
         limit 100
      `),
    );
    return list.map((row) => this.mapCampaign(row));
  }

  private mapCampaign(row: Row) {
    return {
      id: String(row.id),
      name: String(row.name),
      templateName: String(row.template_name),
      templateLanguage: String(row.template_language),
      audience: (row.audience ?? {}) as Record<string, unknown>,
      status: String(row.status),
      recipientCount: Number(row.recipient_count ?? 0),
      sentCount: Number(row.sent_count ?? 0),
      failedCount: Number(row.failed_count ?? 0),
      skippedCount: Number(row.skipped_count ?? 0),
      createdBy: String(row.created_by),
      createdAt: new Date(String(row.created_at)).toISOString(),
      startedAt: row.started_at ? new Date(String(row.started_at)).toISOString() : null,
      finishedAt: row.finished_at ? new Date(String(row.finished_at)).toISOString() : null,
    };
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
        select contact_key, wa_id, name, status, refusal_code, refusal_reason, message_id, rendered_body, dry_run, sent_at
          from message_campaign_recipients
         where campaign_id = ${id}
         order by created_at
         limit 500
      `),
    );
    return {
      ...this.mapCampaign(found),
      templateParams: Array.isArray(found.template_params) ? (found.template_params as string[]) : [],
      recipients: recipients.map((row) => ({
        contactKey: String(row.contact_key),
        waId: String(row.wa_id),
        name: row.name ? String(row.name) : null,
        status: String(row.status),
        refusalCode: row.refusal_code ? String(row.refusal_code) : null,
        refusalReason: row.refusal_reason ? String(row.refusal_reason) : null,
        messageId: row.message_id ? String(row.message_id) : null,
        renderedBody: row.rendered_body ? String(row.rendered_body) : null,
        dryRun: row.dry_run === true,
        sentAt: row.sent_at ? new Date(String(row.sent_at)).toISOString() : null,
      })),
    };
  }

  /**
   * What would go out, to whom, with the body filled in - before anything is
   * written or sent. The composer shows this, and the dry run is the same
   * answer for a campaign that already exists.
   */
  async preview(adAccountId: string, input: CampaignInput) {
    const approved = await approvedTemplate(this.database, input.templateName, input.templateLanguage);
    const body = approved.row ? templateBody(approved.row.components) : null;
    const bindings = input.templateParams ?? [];
    const resolved = await resolveRecipients(this.database, adAccountId, input.audience);
    const withValues = await this.withValues(resolved.recipients, bindings);
    const renderFor = (values: { name: string | null; phone: string; campaign: string | null }) =>
      previewOf({
        templateName: input.templateName,
        language: input.templateLanguage,
        params: resolveParams(bindings, values),
        body,
      });
    return {
      templateApproved: approved.ok,
      templateProblem: approved.ok ? null : (approved.reason ?? 'القالب غير معتمد'),
      rendered: withValues[0]
        ? renderFor(withValues[0].values)
        : previewOf({ templateName: input.templateName, language: input.templateLanguage, params: [], body }),
      unboundPlaceholders: unboundPlaceholders(body, bindings),
      recipientCount: resolved.recipients.length,
      note: resolved.note,
      recipients: withValues.slice(0, 200).map((entry) => ({
        contactKey: entry.recipient.contactKey,
        name: entry.values.name,
        wouldSend: renderFor(entry.values).body,
      })),
    };
  }

  async create(adAccountId: string, input: CampaignInput, actor: string, requestId?: string) {
    const id = newId('mcp');
    await this.database.execute(sql`
      insert into message_campaigns
        (id, ad_account_id, name, template_name, template_language, template_params, audience, status, created_by)
      values (${id}, ${adAccountId}, ${input.name}, ${input.templateName}, ${input.templateLanguage},
              ${JSON.stringify(input.templateParams ?? [])}::jsonb, ${JSON.stringify(input.audience)}::jsonb, 'draft', ${actor})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'message.campaign_created',
      entityType: 'message_campaign',
      entityId: id,
      adAccountId,
      after: { name: input.name, template: input.templateName, audience: input.audience },
      requestId,
    });
    return this.detail(adAccountId, id);
  }

  /**
   * Sending, once per recipient. Each row is claimed with an update that only
   * succeeds from 'pending', so two sends racing cannot both message somebody.
   */
  async send(adAccountId: string, id: string, actor: string, options: { dryRun?: boolean; limit?: number }, requestId?: string) {
    const found = rows(
      await this.database.execute(sql`
        select * from message_campaigns where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`campaign ${id} not found`);
    if (String(found.status) === 'cancelled') return { ok: false, reason: 'cancelled', sent: 0, failed: 0, skipped: 0 };

    const dryRun = options.dryRun === true;
    const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
    const templateName = String(found.template_name);
    const language = String(found.template_language);
    const bindings = Array.isArray(found.template_params) ? (found.template_params as ParamBinding[]) : [];
    const approved = await approvedTemplate(this.database, templateName, language);
    const body = approved.row ? templateBody(approved.row.components) : null;
    const rendered = previewOf({ templateName, language, params: resolveParams(bindings, { name: null, phone: '', campaign: null }), body }).body;

    if (!approved.ok && !dryRun) {
      await this.database.execute(sql`
        update message_campaigns set status = 'draft', updated_at = now() where id = ${id}
      `);
      return { ok: false, reason: approved.reason ?? 'template_not_approved', code: approved.code ?? null, sent: 0, failed: 0, skipped: 0 };
    }

    // A dry run shows exactly what would go to each person and writes nothing:
    // nobody is claimed, so the real send afterwards still has every recipient.
    if (dryRun) {
      const audience = (found.audience ?? {}) as Audience;
      const resolved = await resolveRecipients(this.database, adAccountId, audience);
      const withValues = await this.withValues(resolved.recipients, bindings);
      return {
        ok: true,
        dryRun: true,
        sent: 0,
        failed: 0,
        skipped: 0,
        remaining: resolved.recipients.length,
        unboundPlaceholders: unboundPlaceholders(body, bindings),
        rendered,
        previews: withValues.map((entry) => ({
          contactKey: entry.recipient.contactKey,
          name: entry.values.name,
          body: previewOf({ templateName, language, params: resolveParams(bindings, entry.values), body }).body,
        })),
      };
    }

    // Materialise the recipients once: a second call reuses the same rows.
    const existing = Number(
      rows(await this.database.execute(sql`select count(*)::int as n from message_campaign_recipients where campaign_id = ${id}`))[0]
        ?.n ?? 0,
    );
    if (existing === 0) {
      const resolved = await resolveRecipients(this.database, adAccountId, (found.audience ?? {}) as Audience);
      const withValues = await this.withValues(resolved.recipients, bindings);
      for (const entry of withValues) {
        const ownBody = previewOf({
          templateName,
          language,
          params: resolveParams(bindings, entry.values),
          body,
        }).body;
        await this.database.execute(sql`
          insert into message_campaign_recipients
            (id, campaign_id, ad_account_id, contact_key, wa_id, name, status, rendered_body, dry_run)
          values (${newId('mcr')}, ${id}, ${adAccountId}, ${entry.recipient.contactKey}, ${entry.recipient.waId},
                  ${entry.values.name}, 'pending', ${ownBody}, ${dryRun})
          on conflict (campaign_id, contact_key) do nothing
        `);
      }
    }

    await this.database.execute(sql`
      update message_campaigns
         set status = ${dryRun ? 'draft' : 'sending'},
             recipient_count = (select count(*) from message_campaign_recipients where campaign_id = ${id}),
             started_at = coalesce(started_at, now()),
             updated_at = now()
       where id = ${id}
    `);

    const pending = rows(
      await this.database.execute(sql`
        select id, contact_key, wa_id, name, rendered_body from message_campaign_recipients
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
          update message_campaign_recipients
             set status = 'sending'
           where id = ${String(recipient.id)} and status = 'pending'
           returning id
        `),
      );
      if (claimed.length === 0) continue;

      const ownParams = resolveParams(bindings, {
        name: recipient.name ? String(recipient.name) : null,
        phone: String(recipient.contact_key),
        campaign: null,
      });
      const outcome = await this.whatsapp.send(
        { to: String(recipient.contact_key), template: { name: templateName, language, bodyParams: ownParams } },
        'campaign',
      );
      const answer = readConnectorAnswer(outcome.status, outcome.ok, outcome.body);
      if (answer.sent) {
        await this.database.execute(sql`
          update message_campaign_recipients
             set status = 'sent', message_id = ${answer.messageId}, sent_at = now()
           where id = ${String(recipient.id)}
        `);
        sent += 1;
        continue;
      }
      await this.database.execute(sql`
        update message_campaign_recipients
           set status = 'failed', refusal_code = ${answer.code}, refusal_reason = ${answer.reason}
         where id = ${String(recipient.id)}
      `);
      failed += 1;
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
             skipped_count = (select count(*) from message_campaign_recipients where campaign_id = ${id} and status in ('skipped','dry_run')),
             status = ${dryRun ? 'draft' : remaining === 0 ? 'sent' : 'sending'},
             finished_at = ${remaining === 0 ? new Date().toISOString() : null}::timestamptz,
             updated_at = now()
       where id = ${id}
    `);
    if (!dryRun) {
      await this.audit.record({
        actorType: 'user',
        actorId: actor,
        action: 'message.campaign_sent',
        entityType: 'message_campaign',
        entityId: id,
        adAccountId,
        after: { sent, failed, remaining },
        requestId,
      });
    }
    return { ok: true, dryRun, sent, failed, skipped, remaining, rendered };
  }

  async cancel(adAccountId: string, id: string, actor: string, requestId?: string) {
    await this.database.execute(sql`
      update message_campaigns set status = 'cancelled', updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId} and status in ('draft','queued','sending')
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
    return { ok: true, id, status: 'cancelled' };
  }
}
