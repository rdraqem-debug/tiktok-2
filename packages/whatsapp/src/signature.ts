import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Meta signs every webhook POST with the app secret:
 *
 *   X-Hub-Signature-256: sha256=<hex>   HMAC-SHA256(appSecret, raw body)
 *
 * The comparison runs on the raw bytes, before any JSON parsing, and in
 * constant time. A body that does not carry a valid signature is never stored
 * as a message: it is recorded as refused and answered 401.
 */

export const SIGNATURE_HEADER = 'x-hub-signature-256';

export function signPayload(appSecret: string, rawBody: Buffer | string): string {
  const digest = createHmac('sha256', appSecret).update(rawBody).digest('hex');
  return `sha256=${digest}`;
}

export function verifySignature(input: {
  appSecret: string;
  rawBody: Buffer | string;
  header: string | null | undefined;
}): { ok: boolean; reason?: string } {
  const header = String(input.header ?? '').trim();
  if (!header) return { ok: false, reason: 'توقيع الـwebhook غائب (X-Hub-Signature-256)' };
  const separator = header.indexOf('=');
  if (separator < 0) return { ok: false, reason: 'صيغة التوقيع غير معروفة' };
  const scheme = header.slice(0, separator).trim();
  const hex = header.slice(separator + 1).trim();
  if (scheme !== 'sha256' || !/^[0-9a-f]+$/i.test(hex)) return { ok: false, reason: 'صيغة التوقيع غير معروفة' };

  const expected = createHmac('sha256', input.appSecret).update(input.rawBody).digest();
  const given = Buffer.from(hex, 'hex');
  if (given.length !== expected.length) return { ok: false, reason: 'التوقيع لا يطابق السر' };
  return timingSafeEqual(given, expected) ? { ok: true } : { ok: false, reason: 'التوقيع لا يطابق السر' };
}

/**
 * The GET handshake Meta performs when the webhook URL is saved:
 * hub.mode=subscribe, hub.verify_token=<ours>, hub.challenge=<echo this>.
 */
export function verifyChallenge(
  query: Record<string, string | undefined>,
  verifyToken: string,
): { ok: boolean; challenge?: string; reason?: string } {
  if (query['hub.mode'] !== 'subscribe') return { ok: false, reason: 'hub.mode ليس subscribe' };
  if (!verifyToken) return { ok: false, reason: 'WHATSAPP_VERIFY_TOKEN غير مضبوط' };
  if (query['hub.verify_token'] !== verifyToken) return { ok: false, reason: 'hub.verify_token لا يطابق' };
  const challenge = query['hub.challenge'];
  if (!challenge) return { ok: false, reason: 'hub.challenge غائب' };
  return { ok: true, challenge };
}
