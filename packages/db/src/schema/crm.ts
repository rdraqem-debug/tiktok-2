import { index, integer, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Outbox for everything this system tells the CRM (crm.rdraqeem.com).
 *
 * The row is written before anything is sent, so a CRM that is down costs a
 * retry, not a lost lead. `event_id` is what the CRM de-duplicates on, so a
 * retried delivery is safe. A row ends as `delivered` (with the CRM row it
 * created in crm_ref_*) or as `dead` after max attempts, which is the
 * dead-letter path the settings page shows and can requeue.
 */
export const crmEvents = pgTable(
  'crm_events',
  {
    id: text('id').primaryKey(),
    eventId: text('event_id').notNull().unique(),
    type: text('type').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastStatusCode: integer('last_status_code'),
    lastError: text('last_error'),
    crmRefType: text('crm_ref_type'),
    crmRefId: text('crm_ref_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    deadAt: timestamp('dead_at', { withTimezone: true }),
  },
  (table) => [
    index('crm_events_due_idx').on(table.status, table.nextAttemptAt),
    index('crm_events_created_idx').on(table.createdAt),
    index('crm_events_type_idx').on(table.type),
  ],
);

export type CrmEventRow = typeof crmEvents.$inferSelect;
export type NewCrmEventRow = typeof crmEvents.$inferInsert;
