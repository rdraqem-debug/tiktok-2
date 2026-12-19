import { index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { auditActorType } from './enums';

/**
 * Append-only audit log. `before` and `after` hold the entity snapshot on both
 * sides of a change so a reviewer can see exactly what moved.
 */
export const auditEvents = pgTable(
  'audit_events',
  {
    id: text('id').primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    actorType: auditActorType('actor_type').notNull(),
    actorId: text('actor_id').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    adAccountId: text('ad_account_id'),
    before: jsonb('before').$type<Record<string, unknown> | null>(),
    after: jsonb('after').$type<Record<string, unknown> | null>(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    requestId: text('request_id'),
  },
  (table) => [
    index('audit_events_entity_idx').on(table.entityType, table.entityId, table.at),
    index('audit_events_account_idx').on(table.adAccountId, table.at),
  ],
);
