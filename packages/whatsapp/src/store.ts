import { and, desc, eq, gte, sql } from 'drizzle-orm';
import {
  whatsappMessages,
  whatsappPhoneNumbers,
  whatsappStatusEvents,
  type Database,
  type WhatsappMessageRow,
} from '@raqeem/db';
import type { MessageStatus, NormalizedInboundMessage, NormalizedStatus } from './types';

/**
 * All reads and writes of the connector's own tables. Kept in one file so the
 * API, the inbox agent, the sandbox script and the tests use the same statements.
 */

const RANK: Record<string, number> = { queued: 0, sent: 1, delivered: 2, read: 3 };

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
}

/** Store an inbound message once. A redelivery returns the row that exists. */
export async function recordInbound(
  db: Database,
  message: NormalizedInboundMessage,
  extra: { mediaPath?: string | null; mediaSize?: number | null; mediaMimeType?: string | null } = {},
): Promise<{ inserted: boolean; id: string }> {
  const id = newId('wam');
  const referral = message.referral ?? null;
  const inserted = await db
    .insert(whatsappMessages)
    .values({
      id,
      direction: 'inbound',
      phoneNumberId: message.phoneNumberId ?? 'unknown',
      waId: message.waId,
      contactName: message.contactName,
      type: message.type,
      body: message.text.slice(0, 4000),
      providerMessageId: message.providerMessageId,
      status: 'received',
      mediaId: message.mediaId,
      mediaMimeType: extra.mediaMimeType ?? message.mediaMimeType,
      mediaFilename: message.mediaFilename,
      mediaSize: extra.mediaSize ?? null,
      mediaPath: extra.mediaPath ?? null,
      mediaLink: message.mediaCaption,
      replyToProviderId: message.replyToProviderId,
      referral: referral as Record<string, unknown> | null,
      ctwaClid: referral?.ctwa_clid ? String(referral.ctwa_clid) : null,
      referralSourceUrl: referral?.source_url ? String(referral.source_url) : null,
      referralSourceId: referral?.source_id ? String(referral.source_id) : null,
      referralSourceType: referral?.source_type ? String(referral.source_type) : null,
      referralHeadline: referral?.headline ? String(referral.headline) : null,
      source: 'meta',
      raw: message.raw,
      createdAt: message.timestamp,
      updatedAt: message.timestamp,
    })
    .onConflictDoNothing({ target: whatsappMessages.providerMessageId })
    .returning({ id: whatsappMessages.id });

  const row = inserted[0];
  if (row) return { inserted: true, id: row.id };

  const existing = await db
    .select({ id: whatsappMessages.id })
    .from(whatsappMessages)
    .where(eq(whatsappMessages.providerMessageId, message.providerMessageId))
    .limit(1);
  return { inserted: false, id: existing[0]?.id ?? '' };
}

export interface OutboundInput {
  phoneNumberId: string;
  to: string;
  body: string;
  type: string;
  templateName?: string | null;
  templateId?: string | null;
  status: MessageStatus;
  providerMessageId?: string | null;
  errorCode?: number | null;
  errorTitle?: string | null;
  errorMessage?: string | null;
  mediaLink?: string | null;
  mediaMimeType?: string | null;
  mediaFilename?: string | null;
  replyToProviderId?: string | null;
  raw?: Record<string, unknown> | null;
  source?: string;
}

export async function recordOutbound(db: Database, input: OutboundInput): Promise<string> {
  const id = newId('wam');
  const now = new Date();
  const values = {
    id,
    direction: 'outbound',
    phoneNumberId: input.phoneNumberId,
    waId: input.to,
    type: input.type,
    body: input.body.slice(0, 4000),
    templateName: input.templateName ?? null,
    templateId: input.templateId ?? null,
    providerMessageId: input.providerMessageId ?? null,
    status: input.status,
    errorCode: input.errorCode ?? null,
    errorTitle: input.errorTitle ?? null,
    errorMessage: input.errorMessage ?? null,
    mediaLink: input.mediaLink ?? null,
    mediaMimeType: input.mediaMimeType ?? null,
    mediaFilename: input.mediaFilename ?? null,
    replyToProviderId: input.replyToProviderId ?? null,
    source: input.source ?? 'connector',
    raw: (input.raw as Record<string, unknown> | null) ?? null,
    sentAt: input.status === 'sent' || input.status === 'delivered' || input.status === 'read' ? now : null,
    failedAt: input.status === 'failed' ? now : null,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await db.insert(whatsappMessages).values(values);
  } catch (error: any) {
    // A provider id we already store is not a reason to lose the record of this
    // attempt: keep the row, drop the duplicate id, and say why.
    if (String(error?.cause?.code ?? error?.code ?? '') === '23505' && values.providerMessageId) {
      await db.insert(whatsappMessages).values({
        ...values,
        providerMessageId: null,
        errorMessage: `${values.errorMessage ?? ''} (معرّف ميتا ${values.providerMessageId} مسجّل لرسالة أخرى)`.trim(),
      });
      return id;
    }
    throw error;
  }
  return id;
}

/**
 * A status callback. The event is always recorded; the message row moves
 * forward only (sent → delivered → read), and a failure always applies.
 */
export async function applyStatus(
  db: Database,
  status: NormalizedStatus,
): Promise<{ known: boolean; applied: boolean; messageId: string | null }> {
  await db.insert(whatsappStatusEvents).values({
    id: newId('wast'),
    providerMessageId: status.providerMessageId,
    status: status.status,
    errorCode: status.errorCode,
    errorTitle: status.errorTitle,
    errorMessage: status.errorMessage,
    receivedAt: status.timestamp,
    raw: status.raw,
  });

  const rows = await db
    .select({ id: whatsappMessages.id, status: whatsappMessages.status })
    .from(whatsappMessages)
    .where(eq(whatsappMessages.providerMessageId, status.providerMessageId))
    .limit(1);
  const current = rows[0];
  if (!current) return { known: false, applied: false, messageId: null };

  const next = status.status;
  const currentRank = RANK[current.status] ?? -1;
  const nextRank = RANK[next] ?? -1;
  const isFailure = next === 'failed';
  if (!isFailure && nextRank <= currentRank) return { known: true, applied: false, messageId: current.id };

  const patch: Record<string, unknown> = { status: next, updatedAt: new Date() };
  if (next === 'sent') patch.sentAt = status.timestamp;
  if (next === 'delivered') patch.deliveredAt = status.timestamp;
  if (next === 'read') patch.readAt = status.timestamp;
  if (isFailure) {
    patch.failedAt = status.timestamp;
    patch.errorCode = status.errorCode;
    patch.errorTitle = status.errorTitle;
    patch.errorMessage = status.errorMessage;
  }

  await db.update(whatsappMessages).set(patch).where(eq(whatsappMessages.id, current.id));
  return { known: true, applied: true, messageId: current.id };
}

/** Link the row to the CRM event and the CRM record it created. */
export async function markCrmRef(
  db: Database,
  messageId: string,
  ref: { eventId: string; refType?: string | null; refId?: string | null },
): Promise<void> {
  await db
    .update(whatsappMessages)
    .set({ crmEventId: ref.eventId, crmRefType: ref.refType ?? null, crmRefId: ref.refId ?? null, updatedAt: new Date() })
    .where(eq(whatsappMessages.id, messageId));
}

export async function recentMessages(db: Database, limit = 20): Promise<WhatsappMessageRow[]> {
  return db
    .select()
    .from(whatsappMessages)
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(Math.min(Math.max(limit, 1), 200));
}

/** One conversation, oldest first: what the inbox renders for a contact. */
export async function threadFor(db: Database, waId: string, limit = 100): Promise<WhatsappMessageRow[]> {
  const rows = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.waId, waId))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(Math.min(Math.max(limit, 1), 500));
  return rows.reverse();
}

export async function messageById(db: Database, id: string): Promise<WhatsappMessageRow | null> {
  const rows = await db.select().from(whatsappMessages).where(eq(whatsappMessages.id, id)).limit(1);
  return rows[0] ?? null;
}

/** Every contact with their last message and the attribution that started it. */
export async function contacts(db: Database, limit = 100): Promise<
  Array<{
    waId: string;
    contactName: string | null;
    lastMessageAt: Date;
    lastBody: string | null;
    lastDirection: string;
    lastStatus: string;
    ctwaClid: string | null;
    referralSourceUrl: string | null;
    referralHeadline: string | null;
    inbound: number;
    outbound: number;
  }>
> {
  const rows = await db.execute(sql`
    select distinct on (wa_id)
      wa_id,
      contact_name,
      created_at as last_message_at,
      body as last_body,
      direction as last_direction,
      status as last_status,
      ctwa_clid,
      referral_source_url,
      referral_headline,
      count(*) filter (where direction = 'inbound') over (partition by wa_id) as inbound,
      count(*) filter (where direction = 'outbound') over (partition by wa_id) as outbound
    from whatsapp_messages
    order by wa_id, created_at desc
    limit ${Math.min(Math.max(limit, 1), 500)}
  `);
  const list = (rows as unknown as Array<Record<string, any>>) ?? [];
  return list.map((row) => ({
    waId: String(row.wa_id),
    contactName: row.contact_name ? String(row.contact_name) : null,
    lastMessageAt: new Date(row.last_message_at),
    lastBody: row.last_body ? String(row.last_body) : null,
    lastDirection: String(row.last_direction),
    lastStatus: String(row.last_status),
    ctwaClid: row.ctwa_clid ? String(row.ctwa_clid) : null,
    referralSourceUrl: row.referral_source_url ? String(row.referral_source_url) : null,
    referralHeadline: row.referral_headline ? String(row.referral_headline) : null,
    inbound: Number(row.inbound ?? 0),
    outbound: Number(row.outbound ?? 0),
  }));
}

export interface WhatsAppState {
  totals: { inbound: number; outbound: number; failed: number; delivered: number; read: number; sent: number };
  lastInbound: WhatsappMessageRow | null;
  lastOutbound: WhatsappMessageRow | null;
  lastFailure: WhatsappMessageRow | null;
  since24h: { inbound: number; outbound: number; failed: number };
}

/** What the settings page shows from our own database (never from memory). */
export async function whatsappState(db: Database): Promise<WhatsAppState> {
  const [counts] = await db
    .select({
      inbound: sql<number>`count(*) filter (where ${whatsappMessages.direction} = 'inbound')`,
      outbound: sql<number>`count(*) filter (where ${whatsappMessages.direction} = 'outbound')`,
      failed: sql<number>`count(*) filter (where ${whatsappMessages.status} = 'failed')`,
      delivered: sql<number>`count(*) filter (where ${whatsappMessages.status} = 'delivered')`,
      read: sql<number>`count(*) filter (where ${whatsappMessages.status} = 'read')`,
      sent: sql<number>`count(*) filter (where ${whatsappMessages.status} = 'sent')`,
    })
    .from(whatsappMessages);

  const dayAgo = new Date(Date.now() - 24 * 3600_000);
  const [recent] = await db
    .select({
      inbound: sql<number>`count(*) filter (where ${whatsappMessages.direction} = 'inbound')`,
      outbound: sql<number>`count(*) filter (where ${whatsappMessages.direction} = 'outbound')`,
      failed: sql<number>`count(*) filter (where ${whatsappMessages.status} = 'failed')`,
    })
    .from(whatsappMessages)
    .where(gte(whatsappMessages.createdAt, dayAgo));

  const lastInbound = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.direction, 'inbound'))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(1);
  const lastOutbound = await db
    .select()
    .from(whatsappMessages)
    .where(eq(whatsappMessages.direction, 'outbound'))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(1);
  const lastFailure = await db
    .select()
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.status, 'failed'), eq(whatsappMessages.direction, 'outbound')))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(1);

  return {
    totals: {
      inbound: Number(counts?.inbound ?? 0),
      outbound: Number(counts?.outbound ?? 0),
      failed: Number(counts?.failed ?? 0),
      delivered: Number(counts?.delivered ?? 0),
      read: Number(counts?.read ?? 0),
      sent: Number(counts?.sent ?? 0),
    },
    since24h: {
      inbound: Number(recent?.inbound ?? 0),
      outbound: Number(recent?.outbound ?? 0),
      failed: Number(recent?.failed ?? 0),
    },
    lastInbound: lastInbound[0] ?? null,
    lastOutbound: lastOutbound[0] ?? null,
    lastFailure: lastFailure[0] ?? null,
  };
}

/** Save what Meta said about the number (or the reason it could not tell us). */
export async function savePhoneNumberState(
  db: Database,
  input: {
    phoneNumberId: string;
    businessAccountId?: string | null;
    mode: string;
    state?: {
      displayPhoneNumber: string | null;
      verifiedName: string | null;
      qualityRating: string | null;
      codeVerificationStatus: string | null;
      platformType: string | null;
      nameStatus: string | null;
    } | null;
    error?: string | null;
    raw?: unknown;
  },
): Promise<void> {
  const now = new Date();
  const values = {
    phoneNumberId: input.phoneNumberId,
    businessAccountId: input.businessAccountId ?? null,
    displayPhoneNumber: input.state?.displayPhoneNumber ?? null,
    verifiedName: input.state?.verifiedName ?? null,
    qualityRating: input.state?.qualityRating ?? null,
    codeVerificationStatus: input.state?.codeVerificationStatus ?? null,
    platformType: input.state?.platformType ?? null,
    nameStatus: input.state?.nameStatus ?? null,
    mode: input.mode,
    lastSyncedAt: input.state ? now : null,
    lastSyncError: input.error ?? null,
    raw: (input.raw as Record<string, unknown> | undefined) ?? null,
    updatedAt: now,
  };
  await db
    .insert(whatsappPhoneNumbers)
    .values({ ...values, createdAt: now })
    .onConflictDoUpdate({ target: whatsappPhoneNumbers.phoneNumberId, set: values });
}

export async function getPhoneNumberState(db: Database, phoneNumberId: string) {
  const rows = await db
    .select()
    .from(whatsappPhoneNumbers)
    .where(eq(whatsappPhoneNumbers.phoneNumberId, phoneNumberId))
    .limit(1);
  return rows[0] ?? null;
}
