import { sql } from 'drizzle-orm'
import { crmEvents, type Database } from '@raqeem/db'
import { CRM_EVENT_TYPES, type CrmEventType, type DeliveryState } from './types'

/**
 * The outbox. An event is written here first, in the same database as the
 * business data, so "the message was captured" and "the CRM knows about it"
 * can never drift apart: a delivery that fails stays a row with its reason and
 * its next try, instead of disappearing into a log line.
 *
 * States: pending -> delivering -> delivered, or -> dead after maxAttempts.
 *
 * Timestamps are passed to SQL as ISO strings cast to timestamptz: the
 * postgres-js driver binds a raw Date badly inside these statements.
 */

export interface OutboxRow {
  id: string
  eventId: string
  type: string
  payload: Record<string, unknown>
  status: DeliveryState
  attempts: number
  nextAttemptAt: Date
  lastStatusCode: number | null
  lastError: string | null
  crmRefType: string | null
  crmRefId: string | null
  createdAt: Date
  updatedAt: Date
  deliveredAt: Date | null
  deadAt: Date | null
}

/** How long a claimed row stays leased before another worker may retry it. */
export const LEASE_MS = 5 * 60_000

/** 1 min, 2, 4, 8 ... capped at 6 hours. */
export function backoffMs(attempts: number): number {
  return Math.min(60_000 * 2 ** Math.max(0, attempts - 1), 6 * 3600_000)
}

export function isCrmEventType(value: string): value is CrmEventType {
  return (CRM_EVENT_TYPES as string[]).includes(value)
}

const iso = (date: Date): string => date.toISOString()

export async function enqueueEvent(
  db: Database,
  input: {
    type: CrmEventType
    data: Record<string, unknown>
    eventId?: string
    occurredAt?: Date
    test?: boolean
  },
): Promise<{ id: string; eventId: string }> {
  const eventId = input.eventId || crypto.randomUUID()
  const payload = {
    eventId,
    type: input.type,
    occurredAt: (input.occurredAt ?? new Date()).toISOString(),
    test: !!input.test,
    data: input.data,
  }
  const inserted = await db
    .insert(crmEvents)
    .values({ id: crypto.randomUUID(), eventId, type: input.type, payload, status: 'pending' })
    .returning({ id: crmEvents.id, eventId: crmEvents.eventId })
  const row = inserted[0]
  if (!row) throw new Error('تعذّر تسجيل الحدث في طابور الـCRM')
  return row
}

/**
 * Claim up to `limit` rows that are due. One statement with FOR UPDATE SKIP
 * LOCKED, so two drainers running at the same moment cannot send the same
 * event twice.
 */
export async function claimDue(db: Database, options: { now?: Date; limit?: number } = {}): Promise<OutboxRow[]> {
  const now = options.now ?? new Date()
  const limit = Math.min(Math.max(options.limit ?? 20, 1), 100)
  const leaseUntil = iso(new Date(now.getTime() + LEASE_MS))
  const rows = (await db.execute(sql`
    UPDATE crm_events SET
      status = 'delivering',
      attempts = attempts + 1,
      next_attempt_at = ${leaseUntil}::timestamptz,
      updated_at = ${iso(now)}::timestamptz
    WHERE id IN (
      SELECT id FROM crm_events
      WHERE status IN ('pending', 'delivering') AND next_attempt_at <= ${iso(now)}::timestamptz
      ORDER BY next_attempt_at ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, event_id AS "eventId", type, payload, status, attempts,
              next_attempt_at AS "nextAttemptAt", last_status_code AS "lastStatusCode",
              last_error AS "lastError", crm_ref_type AS "crmRefType", crm_ref_id AS "crmRefId",
              created_at AS "createdAt", updated_at AS "updatedAt",
              delivered_at AS "deliveredAt", dead_at AS "deadAt"
  `)) as unknown as OutboxRow[]
  return Array.isArray(rows) ? rows : []
}

export async function markDelivered(
  db: Database,
  rows: Array<{ id: string; refType?: string | null; refId?: string | null }>,
  now = new Date(),
): Promise<void> {
  for (const row of rows) {
    await db.execute(sql`
      UPDATE crm_events SET
        status = 'delivered',
        delivered_at = ${iso(now)}::timestamptz,
        updated_at = ${iso(now)}::timestamptz,
        crm_ref_type = ${row.refType ?? null}, crm_ref_id = ${row.refId ?? null},
        last_error = NULL
      WHERE id = ${row.id}
    `)
  }
}

export async function markFailed(
  db: Database,
  rows: Array<{ id: string; attempts: number; statusCode?: number | null; error: string }>,
  options: { maxAttempts: number; now?: Date },
): Promise<{ failed: number; dead: number }> {
  const now = options.now ?? new Date()
  let failed = 0
  let dead = 0
  for (const row of rows) {
    const isDead = row.attempts >= options.maxAttempts
    const nextAttemptAt = iso(new Date(now.getTime() + backoffMs(row.attempts)))
    await db.execute(sql`
      UPDATE crm_events SET
        status = ${isDead ? 'dead' : 'pending'},
        last_status_code = ${row.statusCode ?? null},
        last_error = ${row.error.slice(0, 500)},
        next_attempt_at = ${nextAttemptAt}::timestamptz,
        dead_at = ${isDead ? iso(now) : null}::timestamptz,
        updated_at = ${iso(now)}::timestamptz
      WHERE id = ${row.id}
    `)
    if (isDead) dead += 1
    else failed += 1
  }
  return { failed, dead }
}

export interface OutboxStats {
  pending: number
  delivering: number
  delivered: number
  dead: number
  dueNow: number
  oldestPendingAt: Date | null
  lastDeliveredAt: Date | null
  lastFailure: { eventId: string; type: string; error: string | null; statusCode: number | null; at: Date } | null
}

export async function outboxStats(db: Database, now = new Date()): Promise<OutboxStats> {
  const rows = (await db.execute(sql`
    SELECT
      count(*) FILTER (WHERE status = 'pending') AS pending,
      count(*) FILTER (WHERE status = 'delivering') AS delivering,
      count(*) FILTER (WHERE status = 'delivered') AS delivered,
      count(*) FILTER (WHERE status = 'dead') AS dead,
      count(*) FILTER (WHERE status IN ('pending', 'delivering') AND next_attempt_at <= ${iso(now)}::timestamptz) AS "dueNow",
      min(created_at) FILTER (WHERE status IN ('pending', 'delivering')) AS "oldestPendingAt",
      max(delivered_at) AS "lastDeliveredAt"
    FROM crm_events
  `)) as unknown as Array<Record<string, any>>
  const row = (Array.isArray(rows) ? rows[0] : null) || {}

  const failure = (await db.execute(sql`
    SELECT event_id AS "eventId", type, last_error AS "error", last_status_code AS "statusCode", updated_at AS "at"
    FROM crm_events
    WHERE status IN ('pending', 'dead') AND last_error IS NOT NULL
    ORDER BY updated_at DESC
    LIMIT 1
  `)) as unknown as Array<Record<string, any>>

  const lastFailure = Array.isArray(failure) && failure[0] ? failure[0] : null
  return {
    pending: Number(row.pending || 0),
    delivering: Number(row.delivering || 0),
    delivered: Number(row.delivered || 0),
    dead: Number(row.dead || 0),
    dueNow: Number(row.dueNow || 0),
    oldestPendingAt: row.oldestPendingAt ? new Date(row.oldestPendingAt) : null,
    lastDeliveredAt: row.lastDeliveredAt ? new Date(row.lastDeliveredAt) : null,
    lastFailure: lastFailure
      ? {
          eventId: String(lastFailure.eventId),
          type: String(lastFailure.type),
          error: lastFailure.error ? String(lastFailure.error) : null,
          statusCode: lastFailure.statusCode == null ? null : Number(lastFailure.statusCode),
          at: new Date(lastFailure.at),
        }
      : null,
  }
}

export async function recentDeliveries(db: Database, limit = 10): Promise<OutboxRow[]> {
  const rows = (await db.execute(sql`
    SELECT id, event_id AS "eventId", type, payload, status, attempts,
           next_attempt_at AS "nextAttemptAt", last_status_code AS "lastStatusCode",
           last_error AS "lastError", crm_ref_type AS "crmRefType", crm_ref_id AS "crmRefId",
           created_at AS "createdAt", updated_at AS "updatedAt",
           delivered_at AS "deliveredAt", dead_at AS "deadAt"
    FROM crm_events
    ORDER BY created_at DESC
    LIMIT ${Math.min(Math.max(limit, 1), 50)}
  `)) as unknown as OutboxRow[]
  return Array.isArray(rows) ? rows : []
}

/** Put failed or dead rows back in the queue now (the "retry" button). */
export async function requeue(db: Database, id?: string): Promise<number> {
  const now = iso(new Date())
  const rows = (await db.execute(sql`
    UPDATE crm_events SET
      status = 'pending', attempts = 0, next_attempt_at = ${now}::timestamptz,
      dead_at = NULL, updated_at = ${now}::timestamptz
    WHERE status IN ('pending', 'dead')
      ${id ? sql`AND id = ${id}` : sql``}
    RETURNING id
  `)) as unknown as Array<Record<string, any>>
  return Array.isArray(rows) ? rows.length : 0
}
