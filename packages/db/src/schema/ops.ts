import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { adAccounts } from './accounts';

/**
 * Local mirror of the TikTok entities we read. Rows are written by the sync job
 * (or by the demo seeder) and never edited by hand, so the UI always reads one
 * shape whether the data came from TikTok or from a seeded snapshot.
 */
export const campaigns = pgTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    objective: text('objective'),
    status: text('status').notNull().default('ENABLE'),
    budgetMode: text('budget_mode'),
    budget: numeric('budget', { precision: 20, scale: 2 }),
    /** Set by the builder: a campaign the portal owns is a draft until a human says it is ready. */
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    destinationUrl: text('destination_url'),
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    source: text('source').notNull().default('tiktok'),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('campaigns_account_idx').on(table.adAccountId, table.status)],
);

export const adGroups = pgTable(
  'ad_groups',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    adAccountId: text('ad_account_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('ENABLE'),
    budget: numeric('budget', { precision: 20, scale: 2 }),
    bid: numeric('bid', { precision: 20, scale: 4 }),
    optimizationGoal: text('optimization_goal'),
    targeting: jsonb('targeting').$type<Record<string, unknown>>().notNull().default({}),
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ad_groups_campaign_idx').on(table.campaignId)],
);

export const ads = pgTable(
  'ads',
  {
    id: text('id').primaryKey(),
    adGroupId: text('ad_group_id')
      .notNull()
      .references(() => adGroups.id, { onDelete: 'cascade' }),
    adAccountId: text('ad_account_id').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('ENABLE'),
    creative: jsonb('creative').$type<Record<string, unknown>>().notNull().default({}),
    /** The library asset this ad's creative came from, when it came from one. */
    creativeAssetId: text('creative_asset_id'),
    createdBy: text('created_by'),
    updatedBy: text('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('ads_adgroup_idx').on(table.adGroupId)],
);

/** Saved, custom and lookalike audiences, with their size history. */
export const audiences = pgTable(
  'audiences',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('custom'),
    source: text('source'),
    /** Null until somebody measures it: a definition is not a measurement. */
    size: integer('size'),
    status: text('status').notNull().default('ready'),
    /** 'local' is ours to edit; demo_seed, unknown_legacy and synced are read-only here. */
    origin: text('origin').notNull().default('local'),
    definition: jsonb('definition').$type<Record<string, unknown>>().notNull().default({}),
    excluded: boolean('excluded').notNull().default(false),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    sizeHistory: jsonb('size_history')
      .$type<Array<{ day: string; size: number; source?: string; actor?: string; recordedAt?: string }>>()
      .notNull()
      .default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    refreshedAt: timestamp('refreshed_at', { withTimezone: true }),
    /** Set when the row is archived: hidden from the working lists, never deleted. */
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [index('audiences_account_idx').on(table.adAccountId, table.kind)],
);

export const coupons = pgTable(
  'coupons',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    kind: text('kind').notNull().default('percent'),
    value: numeric('value', { precision: 12, scale: 2 }).notNull(),
    minSpend: numeric('min_spend', { precision: 12, scale: 2 }),
    maxRedemptions: integer('max_redemptions'),
    redemptions: integer('redemptions').notNull().default(0),
    status: text('status').notNull().default('active'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [uniqueIndex('coupons_account_code_key').on(table.adAccountId, table.code)],
);

/** One wallet per ad account: the money the client funds, not TikTok credit. */
export const wallets = pgTable(
  'wallets',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    currency: text('currency').notNull().default('SAR'),
    balance: numeric('balance', { precision: 20, scale: 2 }).notNull().default('0'),
    lowBalanceThreshold: numeric('low_balance_threshold', { precision: 20, scale: 2 })
      .notNull()
      .default('500'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('wallets_account_key').on(table.adAccountId)],
);

/**
 * Append-only ledger. Every row carries the balance after it, so the history can
 * be replayed and checked against the wallet balance at any point.
 */
export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: text('id').primaryKey(),
    walletId: text('wallet_id')
      .notNull()
      .references(() => wallets.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull(),
    amount: numeric('amount', { precision: 20, scale: 2 }).notNull(),
    balanceAfter: numeric('balance_after', { precision: 20, scale: 2 }).notNull(),
    reference: text('reference'),
    note: text('note'),
    changeRequestId: text('change_request_id'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('wallet_transactions_wallet_idx').on(table.walletId, table.createdAt)],
);

/** Email campaigns for the CRM side of the system. */
export const emailCampaigns = pgTable(
  'email_campaigns',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    subject: text('subject').notNull(),
    audienceId: text('audience_id'),
    status: text('status').notNull().default('draft'),
    recipients: integer('recipients').notNull().default(0),
    opens: integer('opens').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('email_campaigns_account_idx').on(table.adAccountId, table.status)],
);

/** Daily spend target used by the wallet burn-down projection. */
export const spendPlans = pgTable(
  'spend_plans',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    plannedSpend: numeric('planned_spend', { precision: 20, scale: 2 }).notNull().default('0'),
    actualSpend: numeric('actual_spend', { precision: 20, scale: 2 }).notNull().default('0'),
  },
  (table) => [uniqueIndex('spend_plans_account_day_key').on(table.adAccountId, table.day)],
);

/** Alerts raised by the system (low balance, spend anomaly, sync failure). */
export const alerts = pgTable(
  'alerts',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    severity: text('severity').notNull().default('warning'),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    acknowledged: boolean('acknowledged').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('alerts_account_idx').on(table.adAccountId, table.acknowledged)],
);
