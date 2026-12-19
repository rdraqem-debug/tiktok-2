import { and, desc, eq } from 'drizzle-orm';
import { whatsappMessages, type Database } from '@raqeem/db';
import { normaliseWaNumber } from './config';

/**
 * The customer-service window: free-form messages are allowed for 24 hours
 * after the customer's last message. Outside it the only thing that can leave
 * is an approved template, and a refusal says so instead of failing silently.
 */

export const WINDOW_MS = 24 * 60 * 60 * 1000;

export interface WindowState {
  lastInboundAt: Date | null;
  expiresAt: Date | null;
  open: boolean;
  remainingMs: number;
}

export async function windowState(db: Database, waId: string): Promise<WindowState> {
  const rows = await db
    .select({ createdAt: whatsappMessages.createdAt })
    .from(whatsappMessages)
    .where(and(eq(whatsappMessages.waId, normaliseWaNumber(waId)), eq(whatsappMessages.direction, 'inbound')))
    .orderBy(desc(whatsappMessages.createdAt))
    .limit(1);
  const lastInboundAt = rows[0]?.createdAt ?? null;
  if (!lastInboundAt) return { lastInboundAt: null, expiresAt: null, open: false, remainingMs: 0 };
  const expiresAt = new Date(lastInboundAt.getTime() + WINDOW_MS);
  const remainingMs = expiresAt.getTime() - Date.now();
  return { lastInboundAt, expiresAt, open: remainingMs > 0, remainingMs: Math.max(remainingMs, 0) };
}

export async function assertWindowOpen(
  db: Database,
  waId: string,
): Promise<{ ok: boolean; code?: string; reason?: string; state: WindowState }> {
  const state = await windowState(db, waId);
  if (state.open) return { ok: true, state };
  return {
    ok: false,
    code: 'window_closed',
    state,
    reason: state.lastInboundAt
      ? 'انتهت نافذة الـ24 ساعة منذ آخر رسالة من العميل: لا يُسمح برد حر. أرسل قالباً معتمداً (template) لفتح المحادثة من جديد.'
      : 'لا توجد رسالة واردة من هذا الرقم، فالنافذة مغلقة: لا يُسمح برد حر. أرسل قالباً معتمداً (template).',
  };
}
