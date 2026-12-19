import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, ValidationError, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { normaliseEmail, normalisePhone, hashIp } from '../tracking/pii';

type Row = Record<string, unknown>;
function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

const IP_SALT = 'form-submit-salt';
const MAX_PER_IP_FORM_HOUR = 5;
const MAX_PER_IP_HOUR = 10;
const MAX_PER_FORM_HOUR = 60;
const MIN_SUBMIT_MS = 2000;
const MAX_SUBMIT_MS = 30 * 60 * 1000;

export interface SubmitContext {
  origin: string | null;
  ip: string | null;
  userAgent: string | null;
  host: string | null;
}

/**
 * Lead forms and the submissions they take.
 *
 * A submission is a claim: anyone can type a number. So the consent row says
 * form_claim, the address carries verified_at null, and the panel shows it as
 * unconfirmed until the person replies or confirms.
 */
@Injectable()
export class FormsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select f.*, 
               (select count(*)::int from form_submissions s where s.form_id = f.id) as total,
               (select count(*)::int from form_submissions s where s.form_id = f.id and s.consent_given) as consented,
               (select count(*)::int from form_submissions s where s.form_id = f.id and s.outcome <> 'accepted') as rejected
          from lead_forms f
         where f.ad_account_id = ${adAccountId}
         order by f.created_at desc limit 200
      `),
    );
    return list.map((row) => this.map(row));
  }

  async detail(adAccountId: string, id: string) {
    const found = rows(
      await this.database.execute(sql`select * from lead_forms where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!found) throw new NotFoundException(`form ${id} not found`);
    const stats = rows(
      await this.database.execute(sql`
        select count(*)::int as total,
               count(*) filter (where consent_given)::int as consented,
               count(*) filter (where not consent_given)::int as no_consent,
               count(*) filter (where outcome <> 'accepted')::int as rejected
          from form_submissions where form_id = ${id}
      `),
    )[0];
    const reasons = rows(
      await this.database.execute(sql`
        select coalesce(reason, outcome) as reason, count(*)::int as n
          from form_submissions where form_id = ${id} and outcome <> 'accepted'
         group by 1 order by n desc limit 5
      `),
    );
    return {
      ...this.map(found),
      stats: {
        total: Number(stats?.total ?? 0),
        consented: Number(stats?.consented ?? 0),
        noConsent: Number(stats?.no_consent ?? 0),
        rejected: Number(stats?.rejected ?? 0),
        topReasons: reasons.map((row) => ({ reason: String(row.reason), count: Number(row.n) })),
      },
    };
  }

  async create(adAccountId: string, input: Record<string, unknown>, actor: string) {
    const id = newId('frm');
    const publicKey = randomBytes(16).toString('hex');
    await this.database.execute(sql`
      insert into lead_forms
        (id, ad_account_id, public_key, name, fields, consent_text, consent_channels, success_action,
         success_message, redirect_url, whatsapp_number, allowed_origins, created_by)
      values (${id}, ${adAccountId}, ${publicKey}, ${String(input.name)},
              ${JSON.stringify(input.fields ?? [])}::jsonb, ${String(input.consentText)},
              ${JSON.stringify(input.consentChannels ?? ['whatsapp'])}::jsonb,
              ${String(input.successAction ?? 'message')}, ${input.successMessage ? String(input.successMessage) : null},
              ${input.redirectUrl ? String(input.redirectUrl) : null}, ${input.whatsappNumber ? String(input.whatsappNumber) : null},
              ${JSON.stringify(input.allowedOrigins ?? [])}::jsonb, ${actor})
    `);
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'form.created', entityType: 'lead_form', entityId: id,
      adAccountId, after: { name: input.name, channels: input.consentChannels },
    });
    return this.detail(adAccountId, id);
  }

  async update(adAccountId: string, id: string, input: Record<string, unknown>, actor: string) {
    const found = rows(
      await this.database.execute(sql`select * from lead_forms where id = ${id} and ad_account_id = ${adAccountId} limit 1`),
    )[0];
    if (!found) throw new NotFoundException(`form ${id} not found`);
    await this.database.execute(sql`
      update lead_forms set
        name = ${input.name ? String(input.name) : String(found.name)},
        fields = ${JSON.stringify(input.fields ?? found.fields)}::jsonb,
        consent_text = ${input.consentText ? String(input.consentText) : String(found.consent_text)},
        consent_channels = ${JSON.stringify(input.consentChannels ?? found.consent_channels)}::jsonb,
        success_action = ${input.successAction ? String(input.successAction) : String(found.success_action)},
        success_message = ${input.successMessage !== undefined ? (input.successMessage ? String(input.successMessage) : null) : found.success_message},
        redirect_url = ${input.redirectUrl !== undefined ? (input.redirectUrl ? String(input.redirectUrl) : null) : found.redirect_url},
        whatsapp_number = ${input.whatsappNumber !== undefined ? (input.whatsappNumber ? String(input.whatsappNumber) : null) : found.whatsapp_number},
        allowed_origins = ${JSON.stringify(input.allowedOrigins ?? found.allowed_origins)}::jsonb,
        status = ${input.status ? String(input.status) : String(found.status)},
        updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    await this.audit.record({
      actorType: 'user', actorId: actor, action: 'form.updated', entityType: 'lead_form', entityId: id, adAccountId,
      after: { status: input.status ?? found.status },
    });
    return this.detail(adAccountId, id);
  }

  async submissions(adAccountId: string, formId: string, limit = 100) {
    const list = rows(
      await this.database.execute(sql`
        select id, submission_id, contact_key, consent_given, consent_channels, outcome, reason, payload, evidence,
               ip_hash, created_at
          from form_submissions
         where ad_account_id = ${adAccountId} and form_id = ${formId}
         order by created_at desc limit ${Math.min(limit, 500)}
      `),
    );
    return list.map((row) => ({
      id: String(row.id),
      submissionId: String(row.submission_id),
      contactKey: row.contact_key ? String(row.contact_key) : null,
      consentGiven: Boolean(row.consent_given),
      consentChannels: Array.isArray(row.consent_channels) ? row.consent_channels : [],
      outcome: String(row.outcome),
      reason: row.reason ? String(row.reason) : null,
      payload: row.payload ?? {},
      evidence: row.evidence ?? {},
      at: new Date(String(row.created_at)).toISOString(),
    }));
  }

  /** The public form a visitor can actually fill: live only. */
  async publicForm(publicKey: string) {
    const found = rows(
      await this.database.execute(sql`
        select id, ad_account_id, name, fields, consent_text, consent_channels, success_action,
               success_message, redirect_url, whatsapp_number, status
          from lead_forms where public_key = ${publicKey} limit 1
      `),
    )[0];
    if (!found || String(found.status) !== 'live') return null;
    return {
      id: String(found.id),
      name: String(found.name),
      fields: found.fields ?? [],
      consentText: String(found.consent_text),
      consentChannels: found.consent_channels ?? [],
      successAction: String(found.success_action),
      successMessage: found.success_message ? String(found.success_message) : null,
      redirectUrl: found.redirect_url ? String(found.redirect_url) : null,
      whatsappNumber: found.whatsapp_number ? String(found.whatsapp_number) : null,
    };
  }

  /**
   * The public submit. Every refusal is a row with its reason: the operator sees
   * the spam that was turned away instead of wondering why a lead is missing.
   */
  async submit(publicKey: string, body: Record<string, unknown>, ctx: SubmitContext) {
    const form = rows(
      await this.database.execute(sql`select * from lead_forms where public_key = ${publicKey} limit 1`),
    )[0];
    // An unknown or paused key answers the same shape as a live one.
    if (!form || String(form.status) !== 'live') {
      return { ok: false, reason: 'rejected_invalid', detail: 'هذا النموذج غير متاح' };
    }
    const formId = String(form.id);
    const adAccountId = String(form.ad_account_id);
    const submissionId = String(body.submission_id ?? '');

    // Every refusal is a row. A duplicate keeps the original submission id in its
    // evidence and writes under a distinct key, because the unique index on
    // (form_id, submission_id) would otherwise swallow the row that records it.
    const refuse = async (outcome: string, reason: string, extra: Record<string, unknown> = {}) => {
      const rowKey = `${submissionId || 'no-id'}#${outcome}-${Date.now().toString(36)}`;
      await this.database.execute(sql`
        insert into form_submissions (id, ad_account_id, form_id, submission_id, payload, outcome, reason, ip_hash, user_agent, referrer, evidence)
        values (${newId('fsub')}, ${adAccountId}, ${formId}, ${rowKey},
                ${JSON.stringify(extra)}::jsonb, ${outcome}, ${reason}, ${hashIp(ctx.ip, IP_SALT)}, ${ctx.userAgent}, ${ctx.origin},
                ${JSON.stringify({ page_url: ctx.origin, form_id: formId, ip_hash: hashIp(ctx.ip, IP_SALT), ua: ctx.userAgent,
                                  consent_text: String(form.consent_text), submitted_id: submissionId || null, detail: reason })}::jsonb)
        on conflict do nothing
      `);
      return { ok: false, reason, detail: reason };
    };

    // 1. origin
    // Our own page host, from the public base URL: an empty allowlist means the
    // page we serve, not "anything". A missing origin is refused, not waved through.
    const hostOf = (value: string | null): string | null => {
      if (!value) return null;
      try {
        return new URL(value).host;
      } catch {
        return null;
      }
    };
    const allowed = Array.isArray(form.allowed_origins) ? (form.allowed_origins as string[]) : [];
    const originHost = hostOf(ctx.origin);
    if (allowed.length > 0) {
      const allowedHosts = allowed.map((entry) => hostOf(entry) ?? entry);
      if (!originHost || !allowedHosts.includes(originHost)) {
        return refuse('rejected_invalid', 'origin_not_allowed');
      }
    } else {
      const ourHost = hostOf(process.env.MESSAGING_PUBLIC_URL ?? null);
      if (!originHost || !ourHost || originHost !== ourHost) {
        return refuse('rejected_invalid', 'origin_not_allowed');
      }
    }

    // 2. rate, counted from the rows so it survives a restart
    const ipHash = hashIp(ctx.ip, IP_SALT);
    const rate = rows(
      await this.database.execute(sql`
        select
          count(*) filter (where form_id = ${formId} and ip_hash = ${ipHash})::int as per_form,
          count(*) filter (where ip_hash = ${ipHash})::int as per_ip,
          count(*) filter (where form_id = ${formId})::int as form_total
          from form_submissions where created_at > now() - interval '1 hour'
      `),
    )[0];
    if (
      Number(rate?.per_form ?? 0) >= MAX_PER_IP_FORM_HOUR ||
      Number(rate?.per_ip ?? 0) >= MAX_PER_IP_HOUR ||
      Number(rate?.form_total ?? 0) >= MAX_PER_FORM_HOUR
    ) {
      return refuse('rejected_rate', 'too_many_submissions');
    }

    // 3. honeypot: answer normally, create nothing
    if (body._hp !== undefined && String(body._hp).length > 0) {
      await refuse('rejected_honeypot', 'honeypot');
      return { ok: true, message: 'تم الاستلام' };
    }

    // 4. time to submit
    const submittedAt = Number(body._t ?? 0);
    if (!submittedAt) return refuse('rejected_too_fast', 'missing_timestamp');
    const age = Date.now() - submittedAt;
    if (age < MIN_SUBMIT_MS || age > MAX_SUBMIT_MS) return refuse('rejected_too_fast', 'too_fast_or_stale');

    // 5. shape, from the fields the form defines
    const fields = Array.isArray(form.fields) ? (form.fields as Array<Record<string, unknown>>) : [];
    const payload: Record<string, string> = {};
    for (const field of fields) {
      const key = String(field.key);
      const value = body[key] === undefined || body[key] === null ? '' : String(body[key]);
      if (value.length > (String(field.type) === 'textarea' ? 2000 : 120)) {
        return refuse('rejected_invalid', `field_too_long:${key}`);
      }
      if (Boolean(field.required) && value.trim() === '') return refuse('rejected_invalid', `missing:${key}`);
      payload[key] = value;
    }
    const phoneField = fields.find((field) => String(field.type) === 'tel') ?? fields.find((field) => String(field.key).includes('phone'));
    const phone = normalisePhone(payload[String(phoneField?.key ?? 'phone')] ?? '');
    if (!phone) return refuse('rejected_invalid', 'phone_required');
    const emailField = fields.find((field) => String(field.type) === 'email');
    const email = emailField ? normaliseEmail(payload[String(emailField.key)] ?? '') : null;
    const contactKey = phone.replace(/[^0-9]/g, '');
    const consentGiven = body.consent === true;
    const channels = consentGiven && Array.isArray(form.consent_channels) ? (form.consent_channels as string[]) : [];

    // 6. idempotency
    const existing = rows(
      await this.database.execute(sql`select id from form_submissions where form_id = ${formId} and submission_id = ${submissionId} limit 1`),
    );
    if (existing.length > 0) return refuse('rejected_duplicate', 'duplicate_submission');

    // 7. the writes
    const submissionRowId = newId('fsub');
    await this.database.execute(sql`
      insert into form_submissions
        (id, ad_account_id, form_id, submission_id, payload, contact_key, consent_given, consent_channels, evidence,
         ip_hash, user_agent, referrer, utm, outcome)
      values (${submissionRowId}, ${adAccountId}, ${formId}, ${submissionId},
              ${JSON.stringify(payload)}::jsonb, ${contactKey}, ${consentGiven}, ${JSON.stringify(channels)}::jsonb,
              ${JSON.stringify({
                page_url: ctx.origin, form_id: formId, ip_hash: ipHash, ua: ctx.userAgent,
                consent_text: String(form.consent_text),
                consent_hash: Buffer.from(String(form.consent_text)).toString('base64').slice(0, 40),
                utm: body.utm ?? null, ctwa_clid: body.ctwa_clid ?? null, ttclid: body.ttclid ?? null,
              })}::jsonb,
              ${ipHash}, ${ctx.userAgent}, ${ctx.origin}, ${JSON.stringify(body.utm ?? {})}::jsonb, 'accepted')
    `);
    await this.database.execute(sql`
      insert into contact_addresses (id, ad_account_id, contact_key, channel, address, source, source_ref)
      values (${newId('cad')}, ${adAccountId}, ${contactKey}, 'sms', ${phone}, 'form', ${submissionRowId})
      on conflict (ad_account_id, channel, address) do nothing
    `);
    if (email) {
      await this.database.execute(sql`
        insert into contact_addresses (id, ad_account_id, contact_key, channel, address, source, source_ref)
        values (${newId('cad')}, ${adAccountId}, ${contactKey}, 'email', ${email}, 'form', ${submissionRowId})
        on conflict (ad_account_id, channel, address) do nothing
      `);
    }
    for (const channel of channels) {
      const address = channel === 'email' ? email : phone;
      if (!address) continue;
      await this.database.execute(sql`
        insert into whatsapp_optins (id, wa_id, status, source, evidence, recorded_by, channel, address)
        values (${newId('woe')}, ${contactKey}, 'opted_in', 'web_form',
                ${'form_claim — ' + String(form.name) + ' — ' + String(form.consent_text).slice(0, 200)},
                ${'form:' + formId}, ${channel}, ${address})
      `);
    }
    // the Lead event, on the same tracking path the rest of the system uses
    const site = rows(
      await this.database.execute(sql`select id from tracking_sites where ad_account_id = ${adAccountId} order by created_at limit 1`),
    )[0];
    if (site) {
      await this.database.execute(sql`
        insert into tracking_events
          (id, ad_account_id, site_id, event_name, event_id, occurred_at, source, identifiers, url, referrer,
           user_agent, ip_hash, matched_contact_key, match_note, forward_status)
        values (${newId('tev')}, ${adAccountId}, ${String(site.id)}, 'Lead', ${submissionId}, now(), 'server',
                ${JSON.stringify({ phone: phone, email: email, utm: body.utm ?? null })}::jsonb,
                ${ctx.origin}, ${ctx.origin}, ${ctx.userAgent}, ${ipHash}, ${contactKey}, 'form_submission', 'not_connected')
        on conflict do nothing
      `);
    }
    // the CRM outbox: a pending row, delivered by the existing drainer
    await this.database.execute(sql`
      insert into crm_events (id, event_id, type, payload, status, attempts, next_attempt_at)
      values (${newId('crm')}, ${'form:' + submissionId}, 'lead.created',
              ${JSON.stringify({ name: payload.name ?? null, phone: phone, email: email, source: 'form:' + String(form.name), payload: payload })}::jsonb,
              'pending', 0, now())
      on conflict (event_id) do nothing
    `);
    await this.database.execute(sql`update lead_forms set submission_count = submission_count + 1, updated_at = now() where id = ${formId}`);

    const action = String(form.success_action);
    return {
      ok: true,
      message: form.success_message ? String(form.success_message) : 'تم الاستلام، شكرًا لك',
      redirectUrl: action === 'redirect' && form.redirect_url ? String(form.redirect_url) : null,
      whatsappNumber: action === 'whatsapp' && form.whatsapp_number ? String(form.whatsapp_number) : null,
    };
  }

  private map(row: Row) {
    return {
      id: String(row.id),
      name: String(row.name),
      publicKey: String(row.public_key),
      fields: row.fields ?? [],
      consentText: String(row.consent_text),
      consentChannels: row.consent_channels ?? [],
      successAction: String(row.success_action),
      successMessage: row.success_message ? String(row.success_message) : null,
      redirectUrl: row.redirect_url ? String(row.redirect_url) : null,
      whatsappNumber: row.whatsapp_number ? String(row.whatsapp_number) : null,
      allowedOrigins: row.allowed_origins ?? [],
      status: String(row.status),
      submissionCount: Number(row.submission_count ?? 0),
      total: row.total === undefined ? undefined : Number(row.total),
      consented: row.consented === undefined ? undefined : Number(row.consented),
      rejected: row.rejected === undefined ? undefined : Number(row.rejected),
      createdAt: new Date(String(row.created_at)).toISOString(),
    };
  }
}
