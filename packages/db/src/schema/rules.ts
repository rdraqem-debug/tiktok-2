import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';
import { adAccounts } from './accounts';

/**
 * Rules are data, not a separate engine: a condition tree and a list of actions
 * evaluated by plain TypeScript in the worker (packages/rules). Every rule is
 * versioned, and the version that ran is recorded on the change request.
 */
export const rules = pgTable(
  'rules',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    adAccountId: text('ad_account_id').references(() => adAccounts.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(false),
    priority: integer('priority').notNull().default(100),
    version: integer('version').notNull().default(1),
    condition: jsonb('condition').$type<Record<string, unknown>>().notNull(),
    actions: jsonb('actions').$type<Record<string, unknown>[]>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
  },
  (table) => [index('rules_account_idx').on(table.adAccountId, table.enabled)],
);

/** Immutable snapshot of every rule version, so an executed change can be replayed. */
export const ruleVersions = pgTable(
  'rule_versions',
  {
    id: text('id').primaryKey(),
    ruleId: text('rule_id')
      .notNull()
      .references(() => rules.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').$type<Record<string, unknown>>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('rule_versions_rule_version_key').on(table.ruleId, table.version)],
);
