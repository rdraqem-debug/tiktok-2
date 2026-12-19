import { index, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core';
import { adAccounts } from './accounts';

/**
 * The creative library. One row per file a buyer keeps: an image or a video,
 * uploaded (stored as a data URL) or linked, with the dimensions the library
 * lists next to it. An ad points at an asset instead of carrying its own copy,
 * so the same file goes into a second ad without uploading it again.
 */
export const creativeAssets = pgTable(
  'creative_assets',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id')
      .notNull()
      .references(() => adAccounts.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** image or video, taken from the mime type, not guessed from the name. */
    kind: text('kind').notNull().default('image'),
    mime: text('mime'),
    byteSize: integer('byte_size'),
    width: integer('width'),
    height: integer('height'),
    /** One of the two is set: a link, or the bytes as a data URL. */
    url: text('url'),
    dataUrl: text('data_url'),
    source: text('source').notNull().default('upload'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [index('creative_assets_account_idx').on(table.adAccountId, table.createdAt)],
);
