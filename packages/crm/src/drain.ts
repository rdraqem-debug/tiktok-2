import type { Database } from '@raqeem/db'
import { postEvents } from './client'
import { claimDue, markDelivered, markFailed, type OutboxRow } from './outbox'
import type { CrmConfig, FetchLike } from './types'

export interface DrainReport {
  claimed: number
  delivered: number
  failed: number
  dead: number
  error?: string
  rows: Array<{ eventId: string; type: string; status: string; refType?: string | null; refId?: string | null; error?: string }>
}

/** The three outbox operations the drain uses; replaced in unit tests. */
export interface DrainDeps {
  claimDue: (db: Database, options: { now?: Date; limit?: number }) => Promise<OutboxRow[]>
  markDelivered: (
    db: Database,
    rows: Array<{ id: string; refType?: string | null; refId?: string | null }>,
    now?: Date,
  ) => Promise<void>
  markFailed: (
    db: Database,
    rows: Array<{ id: string; attempts: number; statusCode?: number | null; error: string }>,
    options: { maxAttempts: number; now?: Date },
  ) => Promise<{ failed: number; dead: number }>
}

/**
 * Send what is due, once. Called by the cron route every minute, and straight
 * after a test-send so the page can show the real answer instead of "queued".
 */
export async function drainOutbox(input: {
  db: Database
  config: CrmConfig
  fetchImpl?: FetchLike
  now?: Date
  limit?: number
  deps?: Partial<DrainDeps>
}): Promise<DrainReport> {
  const deps: DrainDeps = {
    claimDue,
    markDelivered,
    markFailed,
    ...(input.deps || {}),
  }
  const now = input.now ?? new Date()
  const claimed = await deps.claimDue(input.db, { now, limit: input.limit ?? input.config.batchSize })
  if (claimed.length === 0) return { claimed: 0, delivered: 0, failed: 0, dead: 0, rows: [] }

  let delivered = 0
  let failed = 0
  let dead = 0
  const report: DrainReport['rows'] = []
  const failedRows: Array<{ id: string; attempts: number; statusCode?: number | null; error: string }> = []

  const batches = chunk(claimed, input.config.batchSize)
  for (const batch of batches) {
    const result = await postEvents(
      input.config,
      batch.map(row => ({
        eventId: row.eventId,
        type: row.type,
        occurredAt: row.payload?.occurredAt as string | undefined,
        test: row.payload?.test === true,
        data: (row.payload?.data as Record<string, unknown>) || {},
      })),
      { fetchImpl: input.fetchImpl, now },
    )

    if (!result.ok && result.results.length === 0) {
      // Transport or auth failure: every row in the batch failed the same way.
      for (const row of batch) {
        failedRows.push({
          id: row.id,
          attempts: row.attempts,
          statusCode: result.statusCode,
          error: result.error || 'فشل الإرسال',
        })
        report.push({ eventId: row.eventId, type: row.type, status: 'failed', error: result.error })
      }
      continue
    }

    const byId = new Map(result.results.map(r => [r.eventId, r]))
    const okRows: Array<{ id: string; refType?: string | null; refId?: string | null }> = []
    for (const row of batch) {
      const answer = byId.get(row.eventId)
      if (!answer) {
        const reason = result.error || 'لا يوجد رد لهذا الحدث'
        failedRows.push({ id: row.id, attempts: row.attempts, statusCode: result.statusCode, error: reason })
        report.push({ eventId: row.eventId, type: row.type, status: 'failed', error: reason })
        continue
      }
      if (answer.status === 'processed' || answer.status === 'duplicate') {
        okRows.push({ id: row.id, refType: answer.refType ?? null, refId: answer.refId ?? null })
        report.push({
          eventId: row.eventId,
          type: row.type,
          status: answer.status,
          refType: answer.refType ?? null,
          refId: answer.refId ?? null,
        })
        continue
      }
      const reason = answer.error || (answer.status === 'rejected' ? 'رفضه الـCRM' : 'فشل في الـCRM')
      failedRows.push({ id: row.id, attempts: row.attempts, statusCode: result.statusCode, error: reason })
      report.push({ eventId: row.eventId, type: row.type, status: 'failed', error: reason })
    }
    if (okRows.length) {
      await deps.markDelivered(input.db, okRows, now)
      delivered += okRows.length
    }
  }

  if (failedRows.length) {
    const outcome = await deps.markFailed(input.db, failedRows, { maxAttempts: input.config.maxAttempts, now })
    failed += outcome.failed
    dead += outcome.dead
  }

  return { claimed: claimed.length, delivered, failed, dead, rows: report }
}

function chunk<T>(rows: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size))
  return out
}

export type { OutboxRow }
