/**
 * The parts of the inbox that are decisions rather than queries, kept pure so
 * they can be tested without a database.
 *
 * Three rules live here:
 *   - what a WhatsApp referral object actually says (and what it does not),
 *   - which click is the first touch and which is the last,
 *   - whether the 24-hour customer-service window is still open.
 */

export interface ReferralExtract {
  ctwaClid: string | null;
  sourceUrl: string | null;
  sourceId: string | null;
  sourceType: string | null;
  headline: string | null;
  raw: Record<string, unknown>;
}

function record(value: unknown): Record<string, any> {
  return value && typeof value === 'object' ? (value as Record<string, any>) : {};
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Meta puts the referral on the message object for the first inbound message of
 * a click-to-WhatsApp conversation. Some payload shapes nest it under
 * `context`, so both are read. Nothing is invented: a field that is not there
 * comes back null.
 */
export function extractReferral(rawMessage: unknown): ReferralExtract | null {
  const message = record(rawMessage);
  const candidate = message.referral ?? record(message.context).referral;
  const referral = record(candidate);
  if (Object.keys(referral).length === 0) return null;

  const extract: ReferralExtract = {
    ctwaClid: text(referral.ctwa_clid),
    sourceUrl: text(referral.source_url),
    sourceId: text(referral.source_id),
    sourceType: text(referral.source_type),
    headline: text(referral.headline),
    raw: referral,
  };

  // A referral with nothing identifying is not evidence of a click.
  if (!extract.ctwaClid && !extract.sourceId && !extract.sourceUrl) return null;
  return extract;
}

/**
 * The ad id a referral names, when it names one.
 *
 * `source_type: ad` with a `source_id` is the ad id; a `post` referral names a
 * post, not an ad, so it is not treated as one. Whether that id exists in the
 * portal's mirror is a separate question the caller answers with a lookup.
 */
export function adIdFromReferral(referral: ReferralExtract): string | null {
  if (!referral.sourceId) return null;
  const type = (referral.sourceType ?? '').toLowerCase();
  if (type !== 'ad' && type !== 'ads') return null;
  return referral.sourceId;
}

export interface TouchDecision {
  firstTouch: boolean;
  lastTouch: boolean;
}

/**
 * Every referral is its own row, the earliest one for a contact is the first
 * touch and the latest is the last touch, so a customer who clicks twice keeps
 * both. The same rule runs in SQL after each insert; this pure version exists
 * so the rule can be tested on its own.
 */
export function touchFlags(rows: Array<{ id: string; capturedAt: Date }>): Map<string, TouchDecision> {
  const ordered = [...rows].sort((a, b) => a.capturedAt.getTime() - b.capturedAt.getTime());
  const flags = new Map<string, TouchDecision>();
  ordered.forEach((row, index) => {
    flags.set(row.id, {
      firstTouch: index === 0,
      lastTouch: index === ordered.length - 1,
    });
  });
  return flags;
}

export const SERVICE_WINDOW_HOURS = 24;

export interface WindowState {
  open: boolean;
  lastInboundAt: Date | null;
  closesAt: Date | null;
  reason: string | null;
}

/**
 * WhatsApp's customer-service window: a free-form message is allowed only while
 * fewer than 24 hours have passed since the customer's last message. Outside
 * it, only an approved template may be sent, and the caller says so instead of
 * letting Meta refuse the send with a generic error.
 */
export function serviceWindow(lastInboundAt: Date | null, now: Date = new Date()): WindowState {
  if (!lastInboundAt || Number.isNaN(lastInboundAt.getTime())) {
    return {
      open: false,
      lastInboundAt: null,
      closesAt: null,
      reason: 'لم يرسل العميل أي رسالة بعد؛ لا توجد نافذة خدمة مفتوحة',
    };
  }
  const closesAt = new Date(lastInboundAt.getTime() + SERVICE_WINDOW_HOURS * 60 * 60 * 1000);
  const open = now.getTime() < closesAt.getTime();
  return {
    open,
    lastInboundAt,
    closesAt,
    reason: open ? null : 'انتهت نافذة الـ24 ساعة منذ آخر رسالة من العميل: القالب المعتمد فقط',
  };
}

/** Digits only, which is how a WhatsApp wa_id and a CRM phone are compared. */
export function handleFromPhone(phone: string): string {
  return (phone || '').replace(/[^0-9]/g, '');
}

/** A WhatsApp handle as a readable international number, for display only. */
export function displayPhone(handle: string): string {
  const digits = handleFromPhone(handle);
  return digits ? `+${digits}` : '';
}

/** Phone numbers stay masked unless the caller holds crm.pii.read. */
export function maskPhone(phone: string): string {
  const digits = handleFromPhone(phone);
  if (digits.length <= 3) return '***';
  return `${'*'.repeat(Math.max(0, digits.length - 3))}${digits.slice(-3)}`;
}
