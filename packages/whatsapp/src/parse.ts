import type { NormalizedInboundMessage, NormalizedStatus, ParsedWebhook, Referral } from './types';

/**
 * Turns Meta's webhook envelope into the two lists we care about: messages the
 * customer sent us, and status updates for messages we sent.
 *
 * The envelope nests three levels deep (object → entry → changes → value) and a
 * single POST can carry messages from more than one number, so nothing here
 * assumes "one payload, one message".
 */

function toDate(value: unknown): Date {
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds > 0) return new Date(seconds * 1000);
  return new Date();
}

function asRecord(value: unknown): Record<string, any> {
  return value && typeof value === 'object' ? (value as Record<string, any>) : {};
}

/**
 * The human-readable part of an inbound message. Media has no text, so it gets
 * a short bracket label; a caption, when present, wins over the label.
 */
export function extractText(message: Record<string, any>): string {
  const type = String(message?.type || 'text');
  switch (type) {
    case 'text':
      return String(message?.text?.body ?? '');
    case 'button':
      return String(message?.button?.text ?? '');
    case 'interactive':
      return String(message?.interactive?.button_reply?.title ?? message?.interactive?.list_reply?.title ?? '');
    case 'image':
      return String(message?.image?.caption ?? '[صورة]');
    case 'video':
      return String(message?.video?.caption ?? '[فيديو]');
    case 'document':
      return String(message?.document?.caption ?? `[ملف] ${message?.document?.filename ?? ''}`).trim();
    case 'audio':
      return '[رسالة صوتية]';
    case 'voice':
      return '[رسالة صوتية]';
    case 'sticker':
      return '[ملصق]';
    case 'location':
      return `[موقع] ${message?.location?.name ?? message?.location?.address ?? ''}`.trim();
    case 'contacts':
      return '[جهة اتصال]';
    case 'reaction':
      return `[تفاعل] ${message?.reaction?.emoji ?? ''}`.trim();
    case 'order':
      return '[طلب]';
    case 'system':
      return '[رسالة نظام]';
    default:
      return `[${type}]`;
  }
}

function mediaOf(message: Record<string, any>): { id: string | null; mime: string | null; filename: string | null; caption: string | null } {
  for (const key of ['image', 'video', 'document', 'audio', 'voice', 'sticker']) {
    const node = message?.[key];
    if (node && typeof node === 'object') {
      return {
        id: typeof node.id === 'string' && node.id.length > 0 ? node.id : null,
        mime: node.mime_type ? String(node.mime_type) : null,
        filename: node.filename ? String(node.filename) : null,
        caption: node.caption ? String(node.caption) : null,
      };
    }
  }
  return { id: null, mime: null, filename: null, caption: null };
}

/** The ad referral Meta attaches to a click-to-WhatsApp conversation's first message. */
export function extractReferral(message: Record<string, any>): Referral | null {
  const referral = message?.referral;
  if (!referral || typeof referral !== 'object') return null;
  const raw = referral as Record<string, unknown>;
  return {
    ...raw,
    ...(raw.source_url ? { source_url: String(raw.source_url) } : {}),
    ...(raw.source_id ? { source_id: String(raw.source_id) } : {}),
    ...(raw.source_type ? { source_type: String(raw.source_type) } : {}),
    ...(raw.headline ? { headline: String(raw.headline) } : {}),
    ...(raw.ctwa_clid ? { ctwa_clid: String(raw.ctwa_clid) } : {}),
  };
}

export function parseWebhook(payload: unknown): ParsedWebhook {
  const root = asRecord(payload);
  const messages: NormalizedInboundMessage[] = [];
  const statuses: NormalizedStatus[] = [];
  let phoneNumberId: string | null = null;

  const entries = Array.isArray(root.entry) ? root.entry : [];
  for (const entry of entries) {
    const changes = Array.isArray(asRecord(entry).changes) ? asRecord(entry).changes : [];
    for (const change of changes) {
      const value = asRecord(asRecord(change).value);
      const numberId = value?.metadata?.phone_number_id ? String(value.metadata.phone_number_id) : null;
      if (numberId) phoneNumberId = numberId;

      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      const nameByWaId = new Map<string, string>();
      for (const contact of contacts) {
        const waId = String(asRecord(contact).wa_id ?? '');
        const name = asRecord(asRecord(contact).profile).name;
        if (waId && typeof name === 'string' && name.length > 0) nameByWaId.set(waId, name);
      }

      for (const raw of Array.isArray(value.messages) ? value.messages : []) {
        const message = asRecord(raw);
        const providerMessageId = String(message.id ?? '');
        const waId = String(message.from ?? '');
        if (!providerMessageId || !waId) continue;
        const media = mediaOf(message);
        messages.push({
          providerMessageId,
          phoneNumberId: numberId,
          waId,
          contactName: nameByWaId.get(waId) ?? null,
          type: String(message.type ?? 'text'),
          text: extractText(message),
          mediaId: media.id,
          mediaMimeType: media.mime,
          mediaFilename: media.filename,
          mediaCaption: media.caption,
          replyToProviderId: message?.context?.id ? String(message.context.id) : null,
          referral: extractReferral(message),
          timestamp: toDate(message.timestamp),
          raw: message,
        });
      }

      for (const raw of Array.isArray(value.statuses) ? value.statuses : []) {
        const status = asRecord(raw);
        const providerMessageId = String(status.id ?? '');
        if (!providerMessageId) continue;
        const firstError = Array.isArray(status.errors) ? asRecord(status.errors[0]) : {};
        statuses.push({
          providerMessageId,
          phoneNumberId: numberId,
          status: String(status.status ?? 'unknown'),
          errorCode: Number.isFinite(Number(firstError.code)) ? Number(firstError.code) : null,
          errorTitle: firstError.title ? String(firstError.title) : null,
          errorMessage: firstError.message
            ? String(firstError.message)
            : firstError.error_data?.details
              ? String(firstError.error_data.details)
              : null,
          timestamp: toDate(status.timestamp),
          raw: status,
        });
      }
    }
  }

  return { phoneNumberId, messages, statuses };
}
