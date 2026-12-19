import { desc, eq } from 'drizzle-orm';
import { whatsappOptins, type Database, type WhatsappOptinRow } from '@raqeem/db';
import { normaliseWaNumber } from './config';
import { newId } from './store';

/**
 * Opt-in is the permission to message someone, and it is recorded with where
 * it came from and when: a form the person filled, a conversation they started,
 * a written note from the team. A template send needs a live opted_in row, and
 * an opt-out blocks everything until a new opt-in is recorded.
 */

export type OptInSource = 'web_form' | 'inbound_message' | 'crm' | 'manual' | 'import' | 'phone_call';

export interface OptInInput {
  waId: string;
  source: OptInSource | string;
  /** Exactly where it was given: the form URL, the conversation, the message id. */
  evidence?: string | null;
  recordedBy?: string | null;
  note?: string | null;
  expiresAt?: Date | null;
}

async function insertDecision(
  db: Database,
  input: OptInInput,
  status: 'opted_in' | 'opted_out',
): Promise<WhatsappOptinRow> {
  const id = newId('waopt');
  const now = new Date();
  await db.insert(whatsappOptins).values({
    id,
    waId: normaliseWaNumber(input.waId),
    status,
    source: String(input.source || 'manual'),
    evidence: input.evidence ?? null,
    recordedBy: input.recordedBy ?? null,
    note: input.note ?? null,
    recordedAt: now,
    expiresAt: input.expiresAt ?? null,
  });
  const rows = await db.select().from(whatsappOptins).where(eq(whatsappOptins.id, id)).limit(1);
  const row = rows[0];
  if (!row) throw new Error('تعذّر تسجيل الموافقة');
  return row;
}

export async function recordOptIn(db: Database, input: OptInInput): Promise<WhatsappOptinRow> {
  return insertDecision(db, input, 'opted_in');
}

export async function recordOptOut(db: Database, input: OptInInput): Promise<WhatsappOptinRow> {
  return insertDecision(db, input, 'opted_out');
}

/** The newest decision for this number: opted_in, opted_out, or nothing. */
export async function currentOptIn(
  db: Database,
  waId: string,
): Promise<{ status: 'opted_in' | 'opted_out' | 'none'; row: WhatsappOptinRow | null; expired: boolean }> {
  const rows = await db
    .select()
    .from(whatsappOptins)
    .where(eq(whatsappOptins.waId, normaliseWaNumber(waId)))
    .orderBy(desc(whatsappOptins.recordedAt))
    .limit(1);
  const row = rows[0] ?? null;
  if (!row) return { status: 'none', row: null, expired: false };
  const expired = row.status === 'opted_in' && row.expiresAt ? row.expiresAt.getTime() < Date.now() : false;
  return { status: row.status === 'opted_out' ? 'opted_out' : expired ? 'none' : 'opted_in', row, expired };
}

/** The gate a template send passes. */
export async function optInAllowsSend(
  db: Database,
  waId: string,
): Promise<{ ok: boolean; code?: string; reason?: string; row?: WhatsappOptinRow }> {
  const current = await currentOptIn(db, waId);
  if (current.status === 'opted_out') {
    return {
      ok: false,
      code: 'opted_out',
      reason: 'العميل طلب إيقاف الرسائل (opt-out). لا يُرسل له شيء حتى يسجل موافقة جديدة.',
      ...(current.row ? { row: current.row } : {}),
    };
  }
  if (current.status === 'none') {
    return {
      ok: false,
      code: 'no_opt_in',
      reason: current.expired
        ? 'موافقة العميل انتهت مدتها، فلا يمكن بدء محادثة بقالب حتى يجددها.'
        : 'لا توجد موافقة مسجلة لهذا الرقم: سجّل مصدر الموافقة وتاريخها قبل إرسال قالب.',
    };
  }
  return { ok: true, ...(current.row ? { row: current.row } : {}) };
}
