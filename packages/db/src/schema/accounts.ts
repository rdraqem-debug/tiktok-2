import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

export const adAccounts = pgTable(
  'ad_accounts',
  {
    id: text('id').primaryKey(),
    tiktokAdvertiserId: text('tiktok_advertiser_id').notNull(),
    name: text('name').notNull(),
    currency: text('currency'),
    timezone: text('timezone'),
    /** The single human who owns this account: the only one allowed to approve their own request. */
    ownerSubject: text('owner_subject'),
    status: text('status').notNull().default('unknown'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('ad_accounts_advertiser_id_key').on(table.tiktokAdvertiserId)],
);

/**
 * The access token itself never lives in this table. We store only the Vault
 * transit reference and metadata; decryption happens in the token vault client
 * and the plaintext never leaves the process that needs it.
 */
export const adAccountCredentials = pgTable(
  'ad_account_credentials',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    vaultPath: text('vault_path').notNull(),
    keyVersion: text('key_version').notNull().default('v1'),
    ciphertextHash: text('ciphertext_hash').notNull(),
    scope: jsonb('scope').$type<string[]>().notNull().default([]),
    revoked: boolean('revoked').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    rotatedAt: timestamp('rotated_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (table) => [index('ad_account_credentials_account_idx').on(table.adAccountId)],
);
