import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { adAccounts } from './accounts';
import { changeRequestSource, changeRequestStatus, entityType } from './enums';

/**
 * The approval queue. Nothing writes to TikTok without a row here that reached
 * status `approved`, and the executor re-checks that status before it acts.
 */
export const changeRequests = pgTable(
  'change_requests',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'restrict' }),
    action: text('action').notNull(),
    targetType: entityType('target_type').notNull(),
    targetId: text('target_id'),
    /** The exact payload that will be sent upstream, stored before approval. */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    before: jsonb('before').$type<Record<string, unknown> | null>(),
    expectedImpact: jsonb('expected_impact').$type<Record<string, unknown>>().notNull(),
    reason: text('reason').notNull(),
    source: changeRequestSource('source').notNull(),
    sourceRef: text('source_ref'),
    status: changeRequestStatus('status').notNull().default('pending'),
    requestedBy: text('requested_by').notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedBy: text('decided_by'),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    decisionNote: text('decision_note'),
    executedAt: timestamp('executed_at', { withTimezone: true }),
    failureReason: text('failure_reason'),
    idempotencyKey: text('idempotency_key').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('change_requests_idempotency_key').on(table.idempotencyKey),
    index('change_requests_status_idx').on(table.status),
    index('change_requests_account_idx').on(table.adAccountId, table.requestedAt),
  ],
);

/** Append-only trail of every state transition on a change request. */
export const changeRequestEvents = pgTable(
  'change_request_events',
  {
    id: text('id').primaryKey(),
    changeRequestId: text('change_request_id')
      .notNull()
      .references(() => changeRequests.id, { onDelete: 'cascade' }),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    actor: text('actor').notNull(),
    event: text('event').notNull(),
    fromStatus: changeRequestStatus('from_status'),
    toStatus: changeRequestStatus('to_status'),
    note: text('note'),
  },
  (table) => [index('change_request_events_request_idx').on(table.changeRequestId, table.at)],
);
