import { index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * First-party tracking: the events our own pages and servers report, kept here
 * before anything is forwarded to a platform.
 *
 * A site is one key per ad account. The key is public by design (it sits in a
 * page tag), so it names the account and nothing else; it never authorises a
 * read.
 */
export const trackingSites = pgTable(
  'tracking_sites',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    name: text('name').notNull(),
    /** The public key a page tag carries. Rotating it is a new key, not an edit. */
    publicKey: text('public_key').notNull(),
    /** Empty means no origin is allowed yet, which is the honest default. */
    allowedOrigins: jsonb('allowed_origins').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('tracking_sites_key_key').on(table.publicKey),
    index('tracking_sites_account_idx').on(table.adAccountId),
  ],
);

/**
 * One row per event we received.
 *
 * `identifiers` holds what the caller sent (ctwa_clid, ttclid, phone, email,
 * campaign or ad ids). The matched_* columns are what we could resolve against
 * our own data at receive time, so a later change to attribution does not
 * rewrite history. The forward_* columns are the queue to TikTok's Events API:
 * until an account is connected they stay `not_connected`, which is a state the
 * screen shows rather than an error.
 */
export const trackingEvents = pgTable(
  'tracking_events',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    siteId: text('site_id'),
    eventName: text('event_name').notNull(),
    /** The caller's id for the event, so a retried beacon is one row. */
    eventId: text('event_id'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    source: text('source').notNull().default('browser'),
    identifiers: jsonb('identifiers').$type<Record<string, unknown>>().notNull().default({}),
    url: text('url'),
    referrer: text('referrer'),
    userAgent: text('user_agent'),
    /** A hash, never the address itself. */
    ipHash: text('ip_hash'),
    matchedContactKey: text('matched_contact_key'),
    matchedCustomerId: text('matched_customer_id'),
    matchedCampaignId: text('matched_campaign_id'),
    matchedAdGroupId: text('matched_ad_group_id'),
    matchedAdId: text('matched_ad_id'),
    matchNote: text('match_note'),
    forwardStatus: text('forward_status').notNull().default('not_connected'),
    forwardAttempts: text('forward_attempts').notNull().default('0'),
    forwardError: text('forward_error'),
    forwardedAt: timestamp('forwarded_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('tracking_events_idempotency_key').on(table.adAccountId, table.eventId),
    index('tracking_events_account_time_idx').on(table.adAccountId, table.receivedAt),
    index('tracking_events_name_idx').on(table.adAccountId, table.eventName),
    index('tracking_events_forward_idx').on(table.forwardStatus),
    index('tracking_events_contact_idx').on(table.matchedContactKey),
  ],
);

export type TrackingSiteRow = typeof trackingSites.$inferSelect;
export type TrackingEventRow = typeof trackingEvents.$inferSelect;
