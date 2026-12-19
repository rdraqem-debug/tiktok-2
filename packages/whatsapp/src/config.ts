/**
 * Configuration for the official WhatsApp Cloud API connector.
 *
 * Everything here is read from the environment (Vault-backed in production) the
 * same way packages/crm does it, so a missing value shows up as a named problem
 * on the settings page instead of a vague "not connected".
 *
 * There is no unofficial bridge anywhere in this package: one Graph endpoint,
 * one webhook, one signature.
 */

export type WhatsAppMode = 'sandbox' | 'production';

export interface WhatsAppConfig {
  mode: WhatsAppMode;
  /** Graph version, e.g. v21.0. */
  apiVersion: string;
  /** https://graph.facebook.com in production; overridable so the sandbox can point at a stand-in. */
  graphBaseUrl: string;
  phoneNumberId: string;
  businessAccountId: string | null;
  accessToken: string;
  /** App secret: the key Meta signs every webhook body with. */
  appSecret: string;
  /** The string Meta echoes back during the GET verification handshake. */
  verifyToken: string;
  /** Token the CRM presents when it asks us to send a reply. */
  relayToken: string | null;
  /** Numbers allowed to receive messages while the app is still in development mode. */
  testRecipients: string[];
  timeoutMs: number;
}

const DEFAULT_GRAPH_BASE = 'https://graph.facebook.com';

function positiveInt(value: string | undefined, fallback: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.min(Math.floor(n), max);
}

/** Numbers as Meta compares them: digits only. */
export function normaliseWaNumber(value: string | null | undefined): string {
  return String(value ?? '').replace(/[^\d]/g, '');
}

export function parseRecipients(value: string | undefined): string[] {
  return String(value ?? '')
    .split(',')
    .map((item) => normaliseWaNumber(item))
    .filter((item) => item.length >= 8);
}

/** Which settings are missing, in the words the page shows. */
export function whatsappConfigProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  if (!env.WHATSAPP_PHONE_NUMBER_ID) problems.push('WHATSAPP_PHONE_NUMBER_ID غير مضبوط (معرّف رقم واتساب من Meta)');
  if (!env.WHATSAPP_ACCESS_TOKEN) problems.push('WHATSAPP_ACCESS_TOKEN غير مضبوط (رمز وصول دائم من مستخدم النظام)');
  if (!env.WHATSAPP_APP_SECRET) problems.push('WHATSAPP_APP_SECRET غير مضبوط (سر التطبيق: به يُتحقق من توقيع الـwebhook)');
  if (!env.WHATSAPP_VERIFY_TOKEN) problems.push('WHATSAPP_VERIFY_TOKEN غير مضبوط (كلمة تحقق الـwebhook)');
  else if ((env.WHATSAPP_VERIFY_TOKEN || '').length < 16) problems.push('WHATSAPP_VERIFY_TOKEN أقصر من 16 حرفاً');
  if (!env.WHATSAPP_RELAY_TOKEN) problems.push('WHATSAPP_RELAY_TOKEN غير مضبوط (المفتاح الذي يرسل به الـCRM ردوده عبر الموصل)');
  else if ((env.WHATSAPP_RELAY_TOKEN || '').length < 24) problems.push('WHATSAPP_RELAY_TOKEN أقصر من 24 حرفاً');
  return problems;
}

/** The four values without which nothing can be signed, verified or sent. */
function essentialsMissing(env: NodeJS.ProcessEnv): boolean {
  return !env.WHATSAPP_PHONE_NUMBER_ID || !env.WHATSAPP_ACCESS_TOKEN || !env.WHATSAPP_APP_SECRET || !env.WHATSAPP_VERIFY_TOKEN;
}

export function loadWhatsAppConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig | null {
  if (essentialsMissing(env)) return null;
  const mode: WhatsAppMode = env.WHATSAPP_MODE === 'production' ? 'production' : 'sandbox';
  return {
    mode,
    apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    graphBaseUrl: (env.WHATSAPP_GRAPH_BASE_URL || DEFAULT_GRAPH_BASE).replace(/\/+$/, ''),
    phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || '',
    businessAccountId: env.WHATSAPP_BUSINESS_ACCOUNT_ID || null,
    accessToken: env.WHATSAPP_ACCESS_TOKEN || '',
    appSecret: env.WHATSAPP_APP_SECRET || '',
    verifyToken: env.WHATSAPP_VERIFY_TOKEN || '',
    relayToken: env.WHATSAPP_RELAY_TOKEN || null,
    testRecipients: parseRecipients(env.WHATSAPP_TEST_RECIPIENTS),
    timeoutMs: positiveInt(env.WHATSAPP_TIMEOUT_MS, 15_000, 60_000),
  };
}

/**
 * In sandbox mode the app is still in development, so Meta only delivers to
 * numbers added to the test list. We refuse the rest here with the reason,
 * instead of spending a Graph call to be told "recipient not allowed".
 */
export function recipientAllowed(config: WhatsAppConfig, to: string): { ok: boolean; reason?: string } {
  if (config.mode === 'production') return { ok: true };
  const number = normaliseWaNumber(to);
  if (config.testRecipients.length === 0) {
    return { ok: false, reason: 'الوضع التجريبي: أضف أرقام الاختبار في WHATSAPP_TEST_RECIPIENTS أو حوّل WHATSAPP_MODE إلى production' };
  }
  if (!config.testRecipients.includes(number)) {
    return { ok: false, reason: `الوضع التجريبي: ${number} ليس من أرقام الاختبار المسجلة عند ميتا` };
  }
  return { ok: true };
}
