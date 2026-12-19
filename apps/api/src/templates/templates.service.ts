import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { approvedTemplate } from '@raqeem/whatsapp';
import { newId, type Logger, ValidationError } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { maySelfApprove } from '../change-requests/decide-policy';
import { DB, LOGGER } from '../common/tokens';

type Row = Record<string, unknown>;

export type Channel = 'whatsapp' | 'email' | 'sms';

export interface TemplateVariable {
  name: string;
  label_ar?: string;
  sample?: string;
  required?: boolean;
  source?: 'contact' | 'campaign' | 'fixed';
}

export interface TemplateInput {
  channel: Channel;
  slug: string;
  nameAr: string;
  language?: string;
  category?: string;
  subject?: string | null;
  bodyText: string;
  bodyHtml?: string | null;
  variables?: TemplateVariable[];
  whatsappTemplateId?: string | null;
}

export interface RenderResult {
  ok: boolean;
  subject?: string | null;
  text?: string;
  html?: string | null;
  variables?: Record<string, string>;
  smsSegments?: number;
  reason?: string;
}

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/** Arabic SMS is UCS-2: 70 characters in the first segment, 67 in each after. */
export function smsSegments(text: string): number {
  const length = [...text].length;
  if (length === 0) return 1;
  if (length <= 70) return 1;
  return 1 + Math.ceil((length - 70) / 67);
}

/** {{name}} substitution only. No expressions, no escaping in plain text. */
function substitute(text: string, values: Record<string, string>, escape: boolean): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, name: string) => {
    const value = values[name];
    if (value === undefined) return match;
    if (!escape) return value;
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  });
}

function placeholders(text: string | null): string[] {
  if (!text) return [];
  const found = new Set<string>();
  for (const match of text.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)) {
    const name = match[1];
    if (name) found.add(name);
  }
  return [...found];
}

/**
 * One library for three channels.
 *
 * Email and SMS rows are authored here: editing an approved one writes the next
 * version as a draft, and approval is four-eyes through a change request, so an
 * approved campaign never silently changes its words. A WhatsApp row is derived
 * from the Meta mirror (whatsapp_templates): its words are read-only here and
 * its approval is the mirror's, read at send time.
 */
@Injectable()
export class TemplatesService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(adAccountId: string, filters: { channel?: string; status?: string; language?: string }) {
    const channel = filters.channel ?? null;
    const status = filters.status ?? null;
    const language = filters.language ?? null;
    const list = rows(
      await this.database.execute(sql`
        select id, ad_account_id, channel, slug, name_ar, language, category, subject, body_text, body_html,
               variables, status, version, whatsapp_template_id, created_by, approved_by, approved_at,
               rejection_reason, created_at, updated_at
          from message_templates
         where ad_account_id = ${adAccountId}
           and (${channel}::text is null or channel = ${channel}::text)
           and (${status}::text is null or status = ${status}::text)
           and (${language}::text is null or language = ${language}::text)
         order by updated_at desc
         limit 200
      `),
    );
    return list.map((row) => this.map(row));
  }

  async detail(adAccountId: string, id: string) {
    const found = rows(
      await this.database.execute(sql`
        select * from message_templates where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`template ${id} not found`);
    const versions = rows(
      await this.database.execute(sql`
        select id, version, status, created_by, approved_by, approved_at, created_at
          from message_templates
         where ad_account_id = ${adAccountId} and channel = ${String(found.channel)} and slug = ${String(found.slug)}
         order by version desc
      `),
    );
    return {
      ...this.map(found),
      versions: versions.map((row) => ({
        id: String(row.id),
        version: Number(row.version),
        status: String(row.status),
        createdBy: String(row.created_by),
        approvedBy: row.approved_by ? String(row.approved_by) : null,
        approvedAt: row.approved_at ? new Date(String(row.approved_at)).toISOString() : null,
        createdAt: new Date(String(row.created_at)).toISOString(),
      })),
    };
  }

  /** The Meta mirror for a WhatsApp row, so the editor can show what Meta says. */
  async mirrorState(name: string, language: string) {
    const mirror = rows(
      await this.database.execute(sql`
        select id, name, language, status, last_synced_at
          from whatsapp_templates
         where name = ${name} and language = ${language}
         limit 1
      `),
    )[0];
    if (!mirror) return null;
    return {
      id: String(mirror.id),
      name: String(mirror.name),
      language: String(mirror.language),
      status: String(mirror.status),
      lastSyncedAt: mirror.last_synced_at ? new Date(String(mirror.last_synced_at)).toISOString() : null,
    };
  }

  async create(adAccountId: string, input: TemplateInput, actor: string, requestId?: string) {
    const language = input.language ?? 'ar';
    const variables = this.normaliseVariables(input.bodyText, input.bodyHtml ?? null, input.variables ?? []);
    const id = newId('mtp');
    const whatsappTemplateId =
      input.channel === 'whatsapp' ? (input.whatsappTemplateId ?? `${input.slug}|${language}`) : null;
    await this.database.execute(sql`
      insert into message_templates
        (id, ad_account_id, channel, slug, name_ar, language, category, subject, body_text, body_html,
         variables, status, version, whatsapp_template_id, created_by)
      values (${id}, ${adAccountId}, ${input.channel}, ${input.slug}, ${input.nameAr}, ${language},
              ${input.category ?? 'marketing'}, ${input.subject ?? null}, ${input.bodyText}, ${input.bodyHtml ?? null},
              ${JSON.stringify(variables)}::jsonb, 'draft', 1, ${whatsappTemplateId}, ${actor})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'template.created',
      entityType: 'message_template',
      entityId: id,
      adAccountId,
      after: { channel: input.channel, slug: input.slug, version: 1 },
      requestId,
    });
    return this.detail(adAccountId, id);
  }

  /**
   * Editing an approved email/SMS template writes the next version as a draft.
   * A WhatsApp row's words come from Meta, so only its operator-facing name may
   * change here.
   */
  async update(adAccountId: string, id: string, input: Partial<TemplateInput>, actor: string, requestId?: string) {
    const current = rows(
      await this.database.execute(sql`
        select * from message_templates where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!current) throw new NotFoundException(`template ${id} not found`);
    const channel = String(current.channel) as Channel;

    if (channel === 'whatsapp' && (input.bodyText !== undefined || input.bodyHtml !== undefined || input.variables)) {
      throw new ValidationError('قالب واتساب يُكتب عند ميتا: لا يمكن تعديل نصه من هنا');
    }

    const bodyText = input.bodyText ?? String(current.body_text);
    const bodyHtml = input.bodyHtml === undefined ? (current.body_html ? String(current.body_html) : null) : input.bodyHtml;
    const variables = this.normaliseVariables(
      bodyText,
      bodyHtml,
      (input.variables as TemplateVariable[] | undefined) ??
        (Array.isArray(current.variables) ? (current.variables as TemplateVariable[]) : []),
    );

    if (String(current.status) === 'approved') {
      const nextVersion = Number(current.version) + 1;
      const newTemplateId = newId('mtp');
      await this.database.execute(sql`
        insert into message_templates
          (id, ad_account_id, channel, slug, name_ar, language, category, subject, body_text, body_html,
           variables, status, version, whatsapp_template_id, created_by)
        values (${newTemplateId}, ${adAccountId}, ${channel}, ${String(current.slug)},
                ${input.nameAr ?? String(current.name_ar)}, ${input.language ?? String(current.language)},
                ${input.category ?? String(current.category)}, ${input.subject ?? (current.subject ? String(current.subject) : null)},
                ${bodyText}, ${bodyHtml}, ${JSON.stringify(variables)}::jsonb, 'draft', ${nextVersion},
                ${current.whatsapp_template_id ? String(current.whatsapp_template_id) : null}, ${actor})
      `);
      await this.audit.record({
        actorType: 'user',
        actorId: actor,
        action: 'template.version_created',
        entityType: 'message_template',
        entityId: newTemplateId,
        adAccountId,
        after: { slug: String(current.slug), version: nextVersion, from: id },
        requestId,
      });
      return this.detail(adAccountId, newTemplateId);
    }

    await this.database.execute(sql`
      update message_templates
         set name_ar = ${input.nameAr ?? String(current.name_ar)},
             language = ${input.language ?? String(current.language)},
             category = ${input.category ?? String(current.category)},
             subject = ${input.subject === undefined ? (current.subject ? String(current.subject) : null) : input.subject},
             body_text = ${bodyText},
             body_html = ${bodyHtml},
             variables = ${JSON.stringify(variables)}::jsonb,
             updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    return this.detail(adAccountId, id);
  }

  async submit(adAccountId: string, id: string, actor: string) {
    await this.database.execute(sql`
      update message_templates set status = 'pending_approval', updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId} and status in ('draft', 'rejected')
    `);
    return this.detail(adAccountId, id);
  }

  /**
   * Four-eyes, by the same rule the change-request queue uses: a second person
   * checks a write, and the account owner may approve their own because this
   * account has one human. When the owner approves their own template the
   * result says so plainly instead of hiding it, and the audit row names them
   * on both sides.
   */
  async approve(adAccountId: string, id: string, actor: string, requestId?: string) {
    const current = rows(
      await this.database.execute(sql`
        select id, created_by, status, channel, slug, version from message_templates
         where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!current) throw new NotFoundException(`template ${id} not found`);
    if (String(current.status) !== 'pending_approval') {
      throw new ValidationError('لا يُعتمد إلا قالب أُرسل للموافقة');
    }
    const owner = rows(
      await this.database.execute(sql`
        select owner_subject from ad_accounts where id = ${adAccountId} limit 1
      `),
    )[0];
    const selfApproved = String(current.created_by) === actor;
    if (selfApproved && !maySelfApprove(actor, String(current.created_by), owner ? String(owner.owner_subject) : null)) {
      throw new ValidationError('لا يوافق أحد على قالب كتبه هو: الموافقة تحتاج شخصاً ثانياً');
    }
    await this.database.execute(sql`
      update message_templates
         set status = 'approved', approved_by = ${actor}, approved_at = now(), updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'template.approved',
      entityType: 'message_template',
      entityId: id,
      adAccountId,
      after: {
        channel: String(current.channel),
        slug: String(current.slug),
        version: Number(current.version),
        createdBy: String(current.created_by),
        selfApproved,
      },
      requestId,
    });
    return { ...(await this.detail(adAccountId, id)), selfApproved };
  }

  async reject(adAccountId: string, id: string, actor: string, reason: string) {
    await this.database.execute(sql`
      update message_templates
         set status = 'rejected', rejection_reason = ${reason}, approved_by = ${actor}, updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId} and status = 'pending_approval'
    `);
    return this.detail(adAccountId, id);
  }

  /** Exactly what one contact would receive, from the stored template row. */
  async preview(adAccountId: string, id: string, values: Record<string, string>) {
    const found = rows(
      await this.database.execute(sql`
        select * from message_templates where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    )[0];
    if (!found) throw new NotFoundException(`template ${id} not found`);
    const rendered = this.render(found, values);
    return {
      template: this.map(found),
      ...rendered,
    };
  }

  /**
   * The render contract: a required variable with no value fails the render, so
   * a template never goes out with {{...}} still in it.
   */
  render(template: Row, values: Record<string, string>): RenderResult {
    const declared = Array.isArray(template.variables) ? (template.variables as TemplateVariable[]) : [];
    const bodyText = String(template.body_text ?? '');
    const bodyHtml = template.body_html ? String(template.body_html) : null;

    for (const variable of declared) {
      if (variable.required && !(values[variable.name] ?? '').trim()) {
        return { ok: false, reason: `missing_variable:${variable.name}` };
      }
    }
    for (const name of placeholders(bodyText)) {
      if (!declared.some((variable) => variable.name === name)) {
        return { ok: false, reason: `unknown_variable:${name}` };
      }
    }
    for (const name of placeholders(bodyHtml)) {
      if (!declared.some((variable) => variable.name === name)) {
        return { ok: false, reason: `unknown_variable:${name}` };
      }
    }

    const subject = template.subject ? substitute(String(template.subject), values, false) : null;
    const text = substitute(bodyText, values, false);
    const html = bodyHtml ? substitute(bodyHtml, values, true) : null;
    const channel = String(template.channel);
    const segments = channel === 'sms' ? smsSegments(text) : undefined;
    if (channel === 'sms' && (segments ?? 0) > 3) {
      return { ok: false, reason: 'sms_too_long', smsSegments: segments };
    }
    const unresolved = placeholders(text);
    if (unresolved.length > 0) {
      return { ok: false, reason: `missing_variable:${unresolved[0]}` };
    }
    return { ok: true, subject, text, html, variables: values, smsSegments: segments };
  }

  private normaliseVariables(bodyText: string, bodyHtml: string | null, given: TemplateVariable[]): TemplateVariable[] {
    const declared = new Map(given.map((variable) => [variable.name, variable]));
    for (const name of [...placeholders(bodyText), ...placeholders(bodyHtml)]) {
      if (!declared.has(name)) declared.set(name, { name, required: true, source: 'contact' });
    }
    return [...declared.values()];
  }

  private map(row: Row) {
    return {
      id: String(row.id),
      adAccountId: String(row.ad_account_id),
      channel: String(row.channel),
      slug: String(row.slug),
      nameAr: String(row.name_ar),
      language: String(row.language),
      category: String(row.category),
      subject: row.subject ? String(row.subject) : null,
      bodyText: String(row.body_text),
      bodyHtml: row.body_html ? String(row.body_html) : null,
      variables: Array.isArray(row.variables) ? (row.variables as TemplateVariable[]) : [],
      status: String(row.status),
      version: Number(row.version),
      whatsappTemplateId: row.whatsapp_template_id ? String(row.whatsapp_template_id) : null,
      createdBy: String(row.created_by),
      approvedBy: row.approved_by ? String(row.approved_by) : null,
      approvedAt: row.approved_at ? new Date(String(row.approved_at)).toISOString() : null,
      rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
      createdAt: new Date(String(row.created_at)).toISOString(),
      updatedAt: new Date(String(row.updated_at)).toISOString(),
    };
  }
}

/**
 * The one template gate, for every channel.
 *
 * WhatsApp delegates to approvedTemplate() against the Meta mirror, so a Meta
 * rejection after a local approval still blocks the send. Email and SMS read the
 * library row, and when a campaign pinned a version the approved row must be
 * that version.
 */
export async function templateAllowsSend(
  database: Database,
  input: { channel: Channel; templateId?: string | null; templateName?: string | null; language?: string | null; pinnedVersion?: number | null },
): Promise<{ ok: boolean; code?: string; reason?: string }> {
  if (input.channel === 'whatsapp') {
    const name = input.templateName ?? null;
    if (!name) return { ok: false, code: 'template_not_approved', reason: 'لا قالب محدد لهذه الحملة' };
    const approved = await approvedTemplate(database, name, input.language ?? 'ar');
    if (!approved.ok) return { ok: false, code: approved.code ?? 'template_not_approved', reason: approved.reason };
    return { ok: true };
  }
  if (!input.templateId) return { ok: false, code: 'template_not_approved', reason: 'لا قالب محدد لهذه الحملة' };
  const found = rows(
    await database.execute(sql`
      select id, status, version from message_templates where id = ${input.templateId} limit 1
    `),
  )[0];
  if (!found) return { ok: false, code: 'template_not_approved', reason: 'القالب غير موجود في المكتبة' };
  if (String(found.status) !== 'approved') {
    return { ok: false, code: 'template_not_approved', reason: `القالب حالته ${String(found.status)} وليست معتمداً` };
  }
  if (input.pinnedVersion != null && Number(found.version) !== input.pinnedVersion) {
    return {
      ok: false,
      code: 'template_version_changed',
      reason: `الحملة مثبتة على الإصدار ${input.pinnedVersion} والقالب المعتمد الآن ${Number(found.version)}`,
    };
  }
  return { ok: true };
}
