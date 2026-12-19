import { Inject, Injectable } from '@nestjs/common';
import { createHash, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { loadCrmConfig } from '@raqeem/crm';
import { webhookEvents, type Database } from '@raqeem/db';
import {
  approvedTemplate,
  contacts as listContacts,
  createTemplate,
  currentOptIn,
  fetchPhoneNumberState,
  getPhoneNumberState,
  ingestParsed,
  listTemplates,
  loadWhatsAppConfig,
  messageById,
  parseWebhook,
  recentMessages,
  recordOptIn,
  recordOptOut,
  savePhoneNumberState,
  sendMessage,
  syncTemplates,
  threadFor,
  verifyChallenge,
  verifySignature,
  whatsappConfigProblems,
  whatsappState,
  windowState,
  type OutboundRequest,
  type TemplateInput,
} from '@raqeem/whatsapp';
import { DB } from '../common/tokens';
import { JourneyTriggersService } from '../journeys/journey-triggers.service';

/**
 * The connector's behaviour in one place: the settings page, the Meta webhook,
 * the CRM relay and the inbox all call the same methods, so what the page
 * reports and what actually happens cannot drift apart.
 */

export interface WebhookInput {
  rawBody: Buffer | null;
  signature: string | null;
  payload: unknown;
}

export interface WebhookOutcome {
  status: number;
  body: Record<string, unknown>;
}

function sha256(value: Buffer | string): string {
  return createHash('sha256').update(value).digest('hex');
}

@Injectable()
export class WhatsappService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(JourneyTriggersService) private readonly triggers: JourneyTriggersService,
  ) {}

  config() {
    return loadWhatsAppConfig();
  }

  problems(): string[] {
    return whatsappConfigProblems();
  }

  /** Everything the settings page shows, each fact from the source that owns it. */
  async state() {
    const config = this.config();
    const problems = this.problems();
    const local = await whatsappState(this.db);
    const crmConfig = loadCrmConfig();

    let live: { ok: boolean; state: Record<string, unknown> | null; error: string | null } | null = null;
    let stored = null;

    if (config) {
      const result = await fetchPhoneNumberState(config);
      live = result.ok
        ? { ok: true, state: (result.state ?? null) as Record<string, unknown> | null, error: null }
        : { ok: false, state: null, error: result.error?.arabic ?? 'تعذّرت قراءة حالة الرقم من ميتا' };

      await savePhoneNumberState(this.db, {
        phoneNumberId: config.phoneNumberId,
        businessAccountId: config.businessAccountId,
        mode: config.mode,
        state: result.ok ? (result.state ?? null) : null,
        error: result.ok ? null : (result.error?.arabic ?? 'تعذّرت قراءة حالة الرقم'),
        raw: result.raw ?? null,
      }).catch(() => undefined);
      stored = await getPhoneNumberState(this.db, config.phoneNumberId);
    }

    const templates = await listTemplates(this.db).catch(() => []);
    const approved = templates.filter((row) => String(row.status).toUpperCase() === 'APPROVED').length;

    return {
      configured: !!config,
      mode: config?.mode ?? null,
      apiVersion: config?.apiVersion ?? null,
      graphBaseUrl: config?.graphBaseUrl ?? null,
      phoneNumberId: config?.phoneNumberId ?? null,
      businessAccountId: config?.businessAccountId ?? null,
      testRecipients: config?.testRecipients ?? [],
      relayConfigured: Boolean(process.env.WHATSAPP_RELAY_TOKEN),
      verifyTokenSet: !!config?.verifyToken,
      appSecretSet: !!config?.appSecret,
      accessTokenSet: !!config?.accessToken,
      problems,
      webhookPath: '/api/whatsapp/webhook',
      crmConfigured: !!crmConfig,
      goLive: this.goLive(config, live, templates.length, approved),
      local,
      live,
      stored,
    };
  }

  /**
   * Exactly what still stands between this connector and a real message, in the
   * order it has to be done. Each line is a fact we can check, and a missing one
   * says what to do instead of pretending.
   */
  private goLive(
    config: ReturnType<typeof loadWhatsAppConfig>,
    live: { ok: boolean; state: Record<string, unknown> | null; error: string | null } | null,
    templateCount: number,
    approvedCount: number,
  ) {
    const verified = live?.ok ? String(live.state?.codeVerificationStatus ?? '') : '';
    const nameStatus = live?.ok ? String(live.state?.nameStatus ?? '') : '';
    const steps: Array<{ key: string; label: string; done: boolean; detail: string }> = [];

    steps.push({
      key: 'number',
      label: 'رقم واتساب مربوط بالـCloud API',
      done: Boolean(config?.phoneNumberId) && Boolean(live?.ok),
      detail: config?.phoneNumberId
        ? live?.ok
          ? `الرقم ${String(live.state?.displayPhoneNumber ?? '')} — ${String(live.state?.verifiedName ?? '')}`
          : `المعرّف مضبوط لكن ميتا لم تُجب: ${live?.error ?? 'بلا سبب'}`
        : 'ضع WHATSAPP_PHONE_NUMBER_ID من WhatsApp → API Setup',
    });
    steps.push({
      key: 'token',
      label: 'رمز وصول دائم من مستخدم نظام',
      done: Boolean(config?.accessToken) && Boolean(live?.ok),
      detail: config?.accessToken ? (live?.ok ? 'مقبول من ميتا' : 'مرفوض أو منتهٍ: أنشئ رمزاً جديداً') : 'ضع WHATSAPP_ACCESS_TOKEN',
    });
    steps.push({
      key: 'waba',
      label: 'حساب واتساب للأعمال (WABA)',
      done: Boolean(config?.businessAccountId),
      detail: config?.businessAccountId ?? 'ضع WHATSAPP_BUSINESS_ACCOUNT_ID (تحتاجه القوالب)',
    });
    steps.push({
      key: 'verification',
      label: 'التحقق من النشاط عند ميتا',
      done: verified === 'VERIFIED',
      detail: verified
        ? `حالة التحقق: ${verified}${nameStatus ? ` · الاسم: ${nameStatus}` : ''}`
        : 'لم تُقرأ بعد (تحتاج رقماً ورمزاً صحيحين)',
    });
    steps.push({
      key: 'app_secret',
      label: 'سر التطبيق لتوقيع الـwebhook',
      done: Boolean(config?.appSecret),
      detail: config?.appSecret ? 'مضبوط' : 'ضع WHATSAPP_APP_SECRET من Settings → Basic',
    });
    steps.push({
      key: 'media_storage',
      label: 'تخزين الملفات دائم',
      done: false,
      detail:
        'ملفات الواردة تُحفظ داخل حاوية الـAPI (/data/whatsapp-media) بلا وحدة تخزين مثبتة، فتُفقد عند إعادة بناء الحاوية. تُضاف الوحدة عند تشغيل الرقم الحقيقي، وقبلها لا تعتمد على بقاء الصور.',
    });
    steps.push({
      key: 'template',
      label: 'قالب معتمد واحد على الأقل',
      done: approvedCount > 0,
      detail:
        approvedCount > 0
          ? `${approvedCount} قالباً معتمداً من ${templateCount}`
          : templateCount > 0
            ? `${templateCount} قالباً معروفاً ولا واحد معتمد: راجع حالتها عند ميتا`
            : 'لا قوالب بعد: أنشئ قالباً أو زامن الموجود عند ميتا',
    });

    return steps;
  }

  async messages(limit: number) {
    return recentMessages(this.db, limit);
  }

  async templates() {
    return listTemplates(this.db);
  }

  async syncTemplates() {
    const config = this.config();
    if (!config) return { ok: false, error: 'ربط واتساب غير مضبوط', templates: [] as unknown[] };
    const result = await syncTemplates(this.db, config);
    return {
      ok: result.ok,
      error: result.error?.arabic ?? null,
      synced: result.synced,
      templates: await listTemplates(this.db),
    };
  }

  async createTemplate(input: TemplateInput) {
    const config = this.config();
    if (!config) return { ok: false, error: 'ربط واتساب غير مضبوط', template: null };
    const result = await createTemplate(this.db, config, input);
    return {
      ok: result.ok,
      error: result.error?.arabic ?? null,
      template: result.template ?? null,
      metaStatus: result.metaStatus ?? null,
    };
  }

  /** One contact: permission, window, and the thread the inbox renders. */
  async contact(waId: string) {
    const optIn = await currentOptIn(this.db, waId);
    const window = await windowState(this.db, waId);
    const thread = await threadFor(this.db, waId, 100);
    return {
      waId,
      optIn: { status: optIn.status, row: optIn.row, expired: optIn.expired },
      window,
      thread,
    };
  }

  async contacts(limit: number) {
    const rows = await listContacts(this.db, limit);
    const enriched = [];
    for (const row of rows) {
      const window = await windowState(this.db, row.waId);
      const optIn = await currentOptIn(this.db, row.waId);
      enriched.push({
        ...row,
        window,
        optIn: { status: optIn.status, recordedAt: optIn.row?.recordedAt ?? null, source: optIn.row?.source ?? null },
      });
    }
    return enriched;
  }

  async recordPermission(
    waId: string,
    input: { status: 'opted_in' | 'opted_out'; source?: string; evidence?: string | null; note?: string | null; recordedBy?: string | null },
  ) {
    const payload = {
      waId,
      source: input.source || 'manual',
      evidence: input.evidence ?? null,
      note: input.note ?? null,
      recordedBy: input.recordedBy ?? null,
    };
    const row = input.status === 'opted_out' ? await recordOptOut(this.db, payload) : await recordOptIn(this.db, payload);
    return { ok: true, status: row.status, id: row.id, recordedAt: row.recordedAt };
  }

  async media(messageId: string) {
    return messageById(this.db, messageId);
  }

  async templateGate(name: string, language: string) {
    return approvedTemplate(this.db, name, language);
  }

  /** GET handshake: Meta echoes hub.challenge only when the token matches. */
  verifySubscription(query: Record<string, string | undefined>) {
    const config = this.config();
    if (!config) return { ok: false, reason: 'ربط واتساب غير مضبوط' };
    return verifyChallenge(query, config.verifyToken);
  }

  /**
   * POST webhook. Order matters: signature first (on the raw bytes), then the
   * delivery log, then the messages. A refused body is recorded as refused and
   * answered 401; it never reaches the tables the CRM reads.
   */
  async handleWebhook(input: WebhookInput): Promise<WebhookOutcome> {
    const config = this.config();
    if (!config) {
      return { status: 503, body: { error: 'ربط واتساب غير مضبوط: راجع صفحة الإعدادات' } };
    }

    const raw = input.rawBody ?? Buffer.from(JSON.stringify(input.payload ?? {}), 'utf8');
    const verdict = verifySignature({ appSecret: config.appSecret, rawBody: raw, header: input.signature });
    const eventId = `wa_${sha256(raw)}`;
    const objectType =
      input.payload && typeof input.payload === 'object'
        ? String((input.payload as Record<string, unknown>).object ?? 'messages')
        : 'messages';

    const inserted = await this.db
      .insert(webhookEvents)
      .values({
        id: `whe_${eventId.slice(3, 27)}`,
        provider: 'whatsapp',
        eventId,
        eventType: objectType,
        signatureValid: verdict.ok,
        payload: (input.payload as Record<string, unknown>) ?? {},
        status: verdict.ok ? 'received' : 'rejected',
        failureReason: verdict.ok ? null : (verdict.reason ?? 'توقيع غير صالح'),
      })
      .onConflictDoNothing({ target: [webhookEvents.provider, webhookEvents.eventId] })
      .returning({ id: webhookEvents.id });

    if (!verdict.ok) {
      return { status: 401, body: { error: 'توقيع غير صالح', reason: verdict.reason } };
    }
    if (inserted.length === 0) {
      return { status: 200, body: { received: true, duplicate: true } };
    }

    const parsed = parseWebhook(input.payload);
    const outcome = await ingestParsed(this.db, parsed, { config });

    await this.db
      .update(webhookEvents)
      .set({ processedAt: new Date(), status: 'processed' })
      .where(and(eq(webhookEvents.provider, 'whatsapp'), eq(webhookEvents.eventId, eventId)));

    return {
      status: 200,
      body: {
        received: true,
        messages: outcome.messages.length,
        stored: outcome.messages.filter((message) => message.inserted).length,
        media: outcome.messages.filter((message) => message.mediaStored).length,
        statuses: outcome.statuses.length,
        crm: outcome.crm,
      },
    };
  }

  /** Send from the settings page (a signed-in person) or from the CRM (relay token). */
  async send(request: OutboundRequest, source: string) {
    const config = this.config();
    if (!config) {
      return {
        ok: false,
        status: 503,
        body: { error: 'ربط واتساب غير مضبوط', problems: this.problems() } as Record<string, unknown>,
      };
    }
    const outcome = await sendMessage(this.db, config, { ...request, source });
    return {
      ok: outcome.ok,
      status: outcome.ok ? 200 : 422,
      body: {
        ok: outcome.ok,
        messageId: outcome.messageId,
        providerMessageId: outcome.providerMessageId,
        status: outcome.status,
        code: outcome.code,
        error: outcome.error
          ? { code: outcome.error.code, arabic: outcome.error.arabic, message: outcome.error.message }
          : null,
      } as Record<string, unknown>,
    };
  }

  /** The CRM's token, compared in constant time. */
  relayTokenMatches(given: string | null): boolean {
    const expected = process.env.WHATSAPP_RELAY_TOKEN ?? '';
    if (!expected || !given) return false;
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
