import { index, jsonb, numeric, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Time-series store for ad metrics. `captured_at` is the hypertable partition
 * column (see the timescale migration); the primary key includes it because
 * TimescaleDB requires the partition column in every unique constraint.
 */
export const metricSnapshots = pgTable(
  'metric_snapshots',
  {
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull(),
    adAccountId: text('ad_account_id').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    metric: text('metric').notNull(),
    value: numeric('value', { precision: 20, scale: 6 }).notNull(),
    dimensions: jsonb('dimensions').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    index('metric_snapshots_entity_idx').on(table.adAccountId, table.entityType, table.entityId),
    index('metric_snapshots_metric_idx').on(table.metric, table.capturedAt),
  ],
);

/** Per-account, per-resource sync bookkeeping for the read-only phase. */
export const syncCursors = pgTable(
  'sync_cursors',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    resource: text('resource').notNull(),
    cursor: jsonb('cursor').$type<Record<string, unknown>>().notNull().default({}),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('sync_cursors_resource_idx').on(table.adAccountId, table.resource)],
);
