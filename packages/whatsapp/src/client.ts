import { normaliseWaNumber, type WhatsAppConfig } from './config';
import type { GraphError, SendResult } from './types';

/**
 * The Cloud API client: the only place in this system that talks to Meta.
 *
 * Two sends are supported, which is exactly what the CRM needs:
 *   - a template (the only thing allowed outside the 24-hour window)
 *   - a free-form text reply (inside the window, after the customer wrote)
 */

const TIMEOUT_FALLBACK = 15_000;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function baseUrl(config: WhatsAppConfig): string {
  return `${config.graphBaseUrl}/${config.apiVersion}/${config.phoneNumberId}`;
}

async function readJson(response: Response): Promise<any> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    return { error: { message: text.slice(0, 300) } };
  }
}

/**
 * Meta's numeric errors, translated into something an operator can act on.
 * The codes are the documented Cloud API ones; anything unknown keeps Meta's
 * own message so the page never hides the real reason.
 */
export function explainGraphError(error: any): GraphError {
  const code = Number.isFinite(Number(error?.code)) ? Number(error.code) : null;
  const subcode = Number.isFinite(Number(error?.error_subcode)) ? Number(error.error_subcode) : null;
  const message = String(error?.error_data?.details || error?.message || 'رفضت ميتا الطلب').slice(0, 400);
  const title = error?.type ? String(error.type) : null;

  const byCode: Record<number, string> = {
    190: 'رمز الوصول منتهٍ أو أُلغي. أنشئ رمزاً دائماً جديداً من مستخدم النظام في Meta وضعه في WHATSAPP_ACCESS_TOKEN.',
    100: 'طلب غير صالح: راجع معرّف الرقم أو صيغة الرقم المرسل إليه (أرقام فقط مع رمز الدولة).',
    131026: 'الرقم ليس على واتساب أو لم يوافق على استقبال رسائل من هذا الرقم.',
    131047: 'انتهت نافذة الـ24 ساعة: لا يُسمح برد حر. أرسل قالباً معتمداً (template) بدلاً من النص الحر.',
    131051: 'نوع الرسالة غير مدعوم على هذا الرقم.',
    131053: 'تعذّر تحميل الملف المرفق.',
    132000: 'القالب غير موجود بهذا الاسم واللغة، أو لم يُعتمد بعد.',
    132001: 'القالب غير معتمد لهذا الحساب بعد؛ انتظر اعتماده من Meta.',
    132005: 'عدد متغيرات القالب لا يطابق تعريفه.',
    132007: 'القالب مرفوض من ميتا لمخالفة السياسة.',
    133010: 'الرقم غير مسجّل على Cloud API بعد (register the phone number).',
    131056: 'محاولات متكررة لنفس الزوج (رقم/مستلم) في وقت قصير؛ انتظر قليلاً.',
    4: 'تجاوزنا حد الطلبات عند ميتا. أعد المحاولة بعد دقائق.',
    80007: 'تجاوزنا حد الطلبات عند ميتا. أعد المحاولة بعد دقائق.',
  };

  const arabic =
    (code !== null ? byCode[code] : undefined) ||
    (subcode !== null ? byCode[subcode] : undefined) ||
    'رفضت ميتا الرسالة. السبب كما ورد منها في الأسفل.';

  return { code, subcode, title, message, arabic };
}

function graphErrorFromBody(body: any): GraphError {
  return explainGraphError(body?.error ?? body);
}

function providerIdFrom(body: any): string | null {
  const id = body?.messages?.[0]?.id;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

async function post(config: WhatsAppConfig, payload: Record<string, unknown>, fetchImpl?: FetchLike): Promise<SendResult> {
  const doFetch = fetchImpl ?? (globalThis.fetch as FetchLike);
  let response: Response;
  try {
    response = await doFetch(`${baseUrl(config)}/messages`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(config.timeoutMs || TIMEOUT_FALLBACK),
    });
  } catch (error: any) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return {
      ok: false,
      providerMessageId: null,
      raw: null,
      error: {
        code: null,
        subcode: null,
        title: timedOut ? 'timeout' : 'network',
        message: String(error?.message || error).slice(0, 300),
        arabic: timedOut ? 'انتهت مهلة الاتصال بميتا. لم نتأكد من وصول الرسالة؛ راجع الحالة قبل الإعادة.' : 'تعذّر الوصول إلى ميتا من الخادم.',
      },
    };
  }

  const body = await readJson(response);
  if (!response.ok) {
    return { ok: false, providerMessageId: null, raw: body, error: graphErrorFromBody(body) };
  }
  const providerMessageId = providerIdFrom(body);
  if (!providerMessageId) {
    return {
      ok: false,
      providerMessageId: null,
      raw: body,
      error: {
        code: null,
        subcode: null,
        title: 'no_message_id',
        message: JSON.stringify(body).slice(0, 300),
        arabic: 'ردّت ميتا بدون معرّف رسالة، فلا يمكن تتبّع حالتها.',
      },
    };
  }
  return { ok: true, providerMessageId, error: null, raw: body };
}

export interface SendTextInput {
  to: string;
  text: string;
  previewUrl?: boolean;
  /** Provider id of the message being answered (native quote). */
  replyTo?: string | null;
}

/** A free-form reply. Meta accepts it only inside the 24-hour customer window. */
export async function sendText(
  config: WhatsAppConfig,
  input: SendTextInput,
  fetchImpl?: FetchLike,
): Promise<SendResult> {
  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normaliseWaNumber(input.to),
    type: 'text',
    text: { preview_url: input.previewUrl === true, body: input.text },
  };
  if (input.replyTo) payload.context = { message_id: input.replyTo };
  return post(config, payload, fetchImpl);
}

export interface SendTemplateInput {
  to: string;
  name: string;
  language: string;
  /** Body parameters, in order: ["اسم", "رقم"]. */
  bodyParams?: string[];
  /** Header text parameter, when the template has a text header. */
  headerParams?: string[];
  /** A quick-reply/URL button payload, when the template has buttons. */
  buttonParams?: Array<{ index: string; text: string }>;
}

/** A template message: the only way to open a conversation, or to reply after 24h. */
export async function sendTemplate(
  config: WhatsAppConfig,
  input: SendTemplateInput,
  fetchImpl?: FetchLike,
): Promise<SendResult> {
  const components: Array<Record<string, unknown>> = [];
  if (input.headerParams && input.headerParams.length > 0) {
    components.push({
      type: 'header',
      parameters: input.headerParams.map((text) => ({ type: 'text', text })),
    });
  }
  if (input.bodyParams && input.bodyParams.length > 0) {
    components.push({
      type: 'body',
      parameters: input.bodyParams.map((text) => ({ type: 'text', text })),
    });
  }
  for (const button of input.buttonParams ?? []) {
    components.push({ type: 'button', sub_type: 'url', index: button.index, parameters: [{ type: 'text', text: button.text }] });
  }

  const payload: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: normaliseWaNumber(input.to),
    type: 'template',
    template: {
      name: input.name,
      language: { code: input.language },
      ...(components.length > 0 ? { components } : {}),
    },
  };
  return post(config, payload, fetchImpl);
}

export interface PhoneNumberState {
  displayPhoneNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
  codeVerificationStatus: string | null;
  platformType: string | null;
  nameStatus: string | null;
}

/**
 * The number as Meta sees it right now. This is what makes the settings page
 * tell the truth about the connection instead of repeating our own config.
 */
export async function fetchPhoneNumberState(
  config: WhatsAppConfig,
  fetchImpl?: FetchLike,
): Promise<{ ok: boolean; error?: GraphError; state?: PhoneNumberState; raw?: unknown }> {
  const doFetch = fetchImpl ?? (globalThis.fetch as FetchLike);
  const fields = 'display_phone_number,verified_name,quality_rating,code_verification_status,platform_type,name_status';
  try {
    const response = await doFetch(`${config.graphBaseUrl}/${config.apiVersion}/${config.phoneNumberId}?fields=${fields}`, {
      headers: { authorization: `Bearer ${config.accessToken}` },
      signal: AbortSignal.timeout(config.timeoutMs || TIMEOUT_FALLBACK),
    });
    const body = await readJson(response);
    if (!response.ok) return { ok: false, error: graphErrorFromBody(body), raw: body };
    return {
      ok: true,
      raw: body,
      state: {
        displayPhoneNumber: body?.display_phone_number ? String(body.display_phone_number) : null,
        verifiedName: body?.verified_name ? String(body.verified_name) : null,
        qualityRating: body?.quality_rating ? String(body.quality_rating) : null,
        codeVerificationStatus: body?.code_verification_status ? String(body.code_verification_status) : null,
        platformType: body?.platform_type ? String(body.platform_type) : null,
        nameStatus: body?.name_status ? String(body.name_status) : null,
      },
    };
  } catch (error: any) {
    return {
      ok: false,
      error: {
        code: null,
        subcode: null,
        title: 'network',
        message: String(error?.message || error).slice(0, 300),
        arabic: 'تعذّر الوصول إلى ميتا من الخادم.',
      },
    };
  }
}
