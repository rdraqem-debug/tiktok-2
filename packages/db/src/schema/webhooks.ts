import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Inbound webhook log. TikTok delivers at least once, so `event_id` is unique
 * and a repeat delivery is recorded and ignored instead of processed twice.
 */
export const webhookEvents = pgTable(
  'webhook_events',
  {
    id: text('id').primaryKey(),
    provider: text('provider').notNull().default('tiktok'),
    eventId: text('event_id').notNull(),
    eventType: text('event_type'),
    signatureValid: boolean('signature_valid').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
    status: text('status').notNull().default('received'),
    failureReason: text('failure_reason'),
  },
  (table) => [
    uniqueIndex('webhook_events_event_id_key').on(table.provider, table.eventId),
    index('webhook_events_received_idx').on(table.receivedAt),
  ],
);
