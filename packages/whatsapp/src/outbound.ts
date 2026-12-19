import type { Database } from '@raqeem/db';
import { sendTemplate, sendText, type FetchLike } from './client';
import { normaliseWaNumber, recipientAllowed, type WhatsAppConfig } from './config';
import { assertPublicLink, mediaKindForMime } from './media';
import { optInAllowsSend } from './optin';
import { recordOutbound } from './store';
import { approvedTemplate } from './templates';
import type { GraphError } from './types';
import { assertWindowOpen } from './window';

/**
 * The outbound half, and the three rules every send passes before Meta sees it:
 *
 *   1. an explicit opt-out blocks everything;
 *   2. a free-form message needs an open 24-hour window (the customer wrote);
 *   3. a template needs an approved template and a recorded opt-in.
 *
 * A refusal is a row with its reason and a code the caller can act on, never a
 * silent failure.
 */

export interface OutboundMedia {
  /** Public https link Meta fetches itself. */
  link?: string;
  mimeType?: string | null;
  filename?: string | null;
  caption?: string | null;
}

export interface OutboundRequest {
  to: string;
  text?: string;
  template?: { name: string; language: string; bodyParams?: string[]; headerParams?: string[] };
  media?: OutboundMedia;
  replyTo?: string | null;
  source?: string;
}

export interface OutboundOutcome {
  ok: boolean;
  messageId: string | null;
  providerMessageId: string | null;
  status: string;
  code: string | null;
  error: GraphError | null;
}

function refusal(message: string, code: string): GraphError {
  return { code: null, subcode: null, title: code, message, arabic: message };
}

export async function sendMessage(
  db: Database,
  config: WhatsAppConfig,
  request: OutboundRequest,
  fetchImpl?: FetchLike,
): Promise<OutboundOutcome> {
  const to = normaliseWaNumber(request.to);
  const source = request.source ?? 'connector';
  const isTemplate = Boolean(request.template);
  const mediaKind = request.media?.link ? mediaKindForMime(request.media.mimeType) : null;
  const body = isTemplate
    ? `قالب: ${request.template?.name}`
    : (request.media?.caption || request.text || (mediaKind ? `[${mediaKind}]` : ''));
  const base = {
    phoneNumberId: config.phoneNumberId,
    to,
    body,
    type: isTemplate ? 'template' : mediaKind ?? 'text',
    templateName: request.template?.name ?? null,
    source,
    replyToProviderId: request.replyTo ?? null,
    mediaLink: request.media?.link ?? null,
    mediaMimeType: request.media?.mimeType ?? null,
    mediaFilename: request.media?.filename ?? null,
  };

  const fail = async (reason: string, code: string, extra: { errorCode?: number | null } = {}): Promise<OutboundOutcome> => {
    const messageId = await recordOutbound(db, {
      ...base,
      status: 'failed',
      errorTitle: code,
      errorCode: extra.errorCode ?? null,
      errorMessage: reason,
    });
    return { ok: false, messageId, providerMessageId: null, status: 'failed', code, error: refusal(reason, code) };
  };

  if (to.length < 8) return fail('رقم المستلم غير صالح', 'bad_recipient');
  const allowed = recipientAllowed(config, to);
  if (!allowed.ok) return fail(allowed.reason ?? 'المستلم غير مسموح', 'recipient_not_allowed');
  if (!isTemplate && !mediaKind && !(request.text ?? '').trim()) return fail('لا يوجد نص للإرسال', 'empty');

  // 1. An opt-out always wins.
  const optIn = await optInAllowsSend(db, to);
  if (optIn.code === 'opted_out') return fail(optIn.reason ?? 'العميل طلب إيقاف الرسائل', 'opted_out');

  if (isTemplate) {
    // 3. Approved template, and a recorded opt-in.
    const approved = await approvedTemplate(db, request.template!.name, request.template!.language);
    if (!approved.ok) return fail(approved.reason ?? 'القالب غير معتمد', approved.code ?? 'template_not_approved');
    if (!optIn.ok) return fail(optIn.reason ?? 'لا توجد موافقة مسجلة', optIn.code ?? 'no_opt_in');
  } else {
    // 2. Free-form only inside the window.
    const window = await assertWindowOpen(db, to);
    if (!window.ok) return fail(window.reason ?? 'النافذة مغلقة', window.code ?? 'window_closed');
  }

  if (request.media?.link) {
    const link = assertPublicLink(request.media.link);
    if (!link.ok) return fail(link.reason ?? 'رابط الملف غير صالح', 'bad_media_link');
  }

  const result = request.template
    ? await sendTemplate(
        config,
        {
          to,
          name: request.template.name,
          language: request.template.language,
          ...(request.template.bodyParams ? { bodyParams: request.template.bodyParams } : {}),
          ...(request.template.headerParams ? { headerParams: request.template.headerParams } : {}),
        },
        fetchImpl,
      )
    : mediaKind && request.media?.link
      ? await sendMedia(config, {
          to,
          kind: mediaKind,
          link: request.media.link,
          caption: request.media.caption ?? request.text ?? null,
          filename: request.media.filename ?? null,
          replyTo: request.replyTo ?? null,
        }, fetchImpl)
      : await sendText(config, { to, text: request.text ?? '', replyTo: request.replyTo ?? null }, fetchImpl);

  const messageId = await recordOutbound(db, {
    ...base,
    status: result.ok ? 'sent' : 'failed',
    providerMessageId: result.providerMessageId,
    errorCode: result.error?.code ?? null,
    errorTitle: result.error?.title ?? null,
    errorMessage: result.error ? `${result.error.arabic} ${result.error.message}`.slice(0, 500) : null,
    raw: result.raw && typeof result.raw === 'object' ? (result.raw as Record<string, unknown>) : null,
  });

  return {
    ok: result.ok,
    messageId,
    providerMessageId: result.providerMessageId,
    status: result.ok ? 'sent' : 'failed',
    code: result.ok ? null : 'platform_error',
    error: result.error,
  };
}

/** Media by public link: Meta fetches the file itself. */
async function sendMedia(
  config: WhatsAppConfig,
  input: {
    to: string;
    kind: 'image' | 'video' | 'audio' | 'document';
    link: string;
    caption?: string | null;
    filename?: string | null;
    replyTo?: string | null;
  },
  fetchImpl?: FetchLike,
): Promise<{ ok: boolean; providerMessageId: string | null; error: GraphError | null; raw: unknown }> {
  const doFetch = fetchImpl ?? (globalThis.fetch as FetchLike);
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: input.to,
    type: input.kind,
    [input.kind]: {
      link: input.link,
      ...(input.caption && input.kind !== 'audio' ? { caption: input.caption } : {}),
      ...(input.filename && input.kind === 'document' ? { filename: input.filename } : {}),
    },
  };
  if (input.replyTo) payload.context = { message_id: input.replyTo };

  try {
    const response = await doFetch(`${config.graphBaseUrl}/${config.apiVersion}/${config.phoneNumberId}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${config.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
    const body: any = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = body?.error ?? {};
      return {
        ok: false,
        providerMessageId: null,
        raw: body,
        error: {
          code: Number.isFinite(Number(error?.code)) ? Number(error.code) : null,
          subcode: null,
          title: error?.type ? String(error.type) : null,
          message: String(error?.error_data?.details || error?.message || 'رفضت ميتا الملف').slice(0, 400),
          arabic: 'رفضت ميتا إرسال الملف. تأكد أن الرابط https عام وأن نوعه مدعوم.',
        },
      };
    }
    const id = body?.messages?.[0]?.id;
    return { ok: Boolean(id), providerMessageId: id ? String(id) : null, error: id ? null : refusal('ردّت ميتا بلا معرّف رسالة', 'no_message_id'), raw: body };
  } catch (error: any) {
    return {
      ok: false,
      providerMessageId: null,
      raw: null,
      error: refusal(`تعذّر الوصول إلى ميتا: ${String(error?.message || error).slice(0, 200)}`, 'network'),
    };
  }
}
