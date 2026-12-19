import { index, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { grantEffect } from './enums';

/**
 * One row per cell of the four-dimensional matrix: subject x adAccount x action x client.
 * `*` is a wildcard. A deny row always wins over an allow row (deny override).
 */
export const permissionGrants = pgTable(
  'permission_grants',
  {
    id: text('id').primaryKey(),
    subject: text('subject').notNull(),
    adAccount: text('ad_account').notNull().default('*'),
    action: text('action').notNull(),
    client: text('client').notNull().default('*'),
    effect: grantEffect('effect').notNull().default('allow'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('permission_grants_cell_key').on(
      table.subject,
      table.adAccount,
      table.action,
      table.client,
      table.effect,
    ),
    index('permission_grants_subject_idx').on(table.subject),
  ],
);
