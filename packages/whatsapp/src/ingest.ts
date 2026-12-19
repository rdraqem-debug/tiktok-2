import { drainOutbox, enqueueEvent, loadCrmConfig, type DrainReport } from '@raqeem/crm';
import type { Database } from '@raqeem/db';
import { downloadInboundMedia } from './media';
import { currentOptIn, recordOptIn } from './optin';
import { applyStatus, markCrmRef, recordInbound } from './store';
import type { ParsedWebhook } from './types';
import type { WhatsAppConfig } from './config';

/**
 * The inbound half of the connector: what Meta delivers becomes (1) a row in
 * our own table with the provider id, the media and the ad referral, (2) an
 * opt-in record, because a person who writes to us has agreed to hear back, and
 * (3) a `message.received` event on the CRM outbox — the same path a lead takes.
 */

export interface IngestOutcome {
  messages: Array<{
    providerMessageId: string;
    inserted: boolean;
    messageId: string;
    crmStatus: string | null;
    crmError: string | null;
    mediaStored: boolean;
    optInRecorded: boolean;
  }>;
  statuses: Array<{ providerMessageId: string; status: string; known: boolean; applied: boolean }>;
  crm: { configured: boolean; claimed: number; delivered: number; failed: number };
}

export async function ingestParsed(
  db: Database,
  parsed: ParsedWebhook,
  options: { drain?: boolean; config?: WhatsAppConfig | null } = {},
): Promise<IngestOutcome> {
  const outcome: IngestOutcome = {
    messages: [],
    statuses: [],
    crm: { configured: false, claimed: 0, delivered: 0, failed: 0 },
  };
  const enqueued: Array<{ messageId: string; eventId: string }> = [];

  for (const message of parsed.messages) {
    // The bytes first: Meta's media URL expires, and a row without its file is
    // a message the inbox cannot show.
    let mediaPath: string | null = null;
    let mediaSize: number | null = null;
    let mediaMimeType: string | null = null;
    if (message.mediaId && options.config) {
      const stored = await downloadInboundMedia(options.config, message.mediaId).catch(() => ({ ok: false as const }));
      if (stored.ok && stored.path) {
        mediaPath = stored.path;
        mediaSize = stored.size ?? null;
        mediaMimeType = stored.mimeType ?? null;
      }
    }

    const stored = await recordInbound(db, message, { mediaPath, mediaSize, mediaMimeType });
    let optInRecorded = false;

    if (stored.inserted) {
      // Writing to us is consent to be answered. Recorded once per contact with
      // the message that carried it, and never over an explicit opt-out.
      const current = await currentOptIn(db, message.waId).catch(() => null);
      if (!current || current.status === 'none') {
        await recordOptIn(db, {
          waId: message.waId,
          source: 'inbound_message',
          evidence: `رسالة واردة ${message.providerMessageId} في ${message.timestamp.toISOString()}`,
          note: message.referral?.ctwa_clid ? `من إعلان: ${String(message.referral.ctwa_clid)}` : null,
        }).catch(() => undefined);
        optInRecorded = true;
      }

      try {
        const { eventId } = await enqueueEvent(db, {
          eventId: `wa_${message.providerMessageId}`,
          type: 'message.received',
          occurredAt: message.timestamp,
          data: {
            channel: 'whatsapp',
            phone: `+${message.waId}`,
            name: message.contactName ?? '',
            text: message.text,
            type: message.type,
            phoneNumberId: message.phoneNumberId ?? '',
            providerMessageId: message.providerMessageId,
            mediaMimeType: mediaMimeType ?? message.mediaMimeType ?? '',
            hasMedia: Boolean(mediaPath),
            replyToProviderId: message.replyToProviderId ?? '',
            ...(message.referral
              ? {
                  referral: {
                    ctwaClid: message.referral.ctwa_clid ?? null,
                    sourceUrl: message.referral.source_url ?? null,
                    sourceId: message.referral.source_id ?? null,
                    sourceType: message.referral.source_type ?? null,
                    headline: message.referral.headline ?? null,
                  },
                }
              : {}),
          },
        });
        enqueued.push({ messageId: stored.id, eventId });
      } catch {
        // the row exists; the CRM will get it on the next drain
      }
    }

    outcome.messages.push({
      providerMessageId: message.providerMessageId,
      inserted: stored.inserted,
      messageId: stored.id,
      crmStatus: null,
      crmError: null,
      mediaStored: Boolean(mediaPath),
      optInRecorded,
    });
  }

  for (const status of parsed.statuses) {
    const result = await applyStatus(db, status);
    outcome.statuses.push({ providerMessageId: status.providerMessageId, status: status.status, known: result.known, applied: result.applied });
  }

  const crmConfig = loadCrmConfig();
  outcome.crm.configured = !!crmConfig;
  if (crmConfig && enqueued.length > 0 && options.drain !== false) {
    let report: DrainReport | null = null;
    try {
      report = await drainOutbox({ db, config: crmConfig, limit: Math.max(5, enqueued.length) });
    } catch {
      report = null;
    }
    if (report) {
      outcome.crm.claimed = report.claimed;
      outcome.crm.delivered = report.delivered;
      outcome.crm.failed = report.failed;
      for (const item of enqueued) {
        const row = report.rows.find((candidate) => candidate.eventId === item.eventId);
        const message = outcome.messages.find((candidate) => candidate.messageId === item.messageId);
        if (!message) continue;
        message.crmStatus = row?.status ?? 'pending';
        message.crmError = row?.error ?? null;
        await markCrmRef(db, item.messageId, { eventId: item.eventId, refType: row?.refType ?? null, refId: row?.refId ?? null });
      }
    }
  }

  return outcome;
}
