import { index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Every WhatsApp message that crossed the official Cloud API connector, in
 * both directions, with the provider's own id and its current state.
 *
 * `provider_message_id` is unique: Meta delivers at least once, and the same
 * message must never become two rows. Media columns hold what arrived with the
 * message (Meta's media id, the mime type, and where we stored the bytes).
 */
export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: text('id').primaryKey(),
    direction: text('direction').notNull(),
    phoneNumberId: text('phone_number_id').notNull(),
    waId: text('wa_id').notNull(),
    contactName: text('contact_name'),
    type: text('type').notNull().default('text'),
    body: text('body'),
    templateName: text('template_name'),
    templateId: text('template_id'),
    providerMessageId: text('provider_message_id'),
    status: text('status').notNull().default('received'),
    errorCode: integer('error_code'),
    errorTitle: text('error_title'),
    errorMessage: text('error_message'),
    mediaId: text('media_id'),
    mediaMimeType: text('media_mime_type'),
    mediaFilename: text('media_filename'),
    mediaSize: integer('media_size'),
    mediaPath: text('media_path'),
    mediaLink: text('media_link'),
    replyToProviderId: text('reply_to_provider_id'),
    referral: jsonb('referral').$type<Record<string, unknown>>(),
    ctwaClid: text('ctwa_clid'),
    referralSourceUrl: text('referral_source_url'),
    referralSourceId: text('referral_source_id'),
    referralSourceType: text('referral_source_type'),
    referralHeadline: text('referral_headline'),
    crmEventId: text('crm_event_id'),
    crmRefType: text('crm_ref_type'),
    crmRefId: text('crm_ref_id'),
    source: text('source').notNull().default('meta'),
    raw: jsonb('raw').$type<Record<string, unknown>>(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('whatsapp_messages_provider_id_key').on(table.providerMessageId),
    index('whatsapp_messages_created_idx').on(table.createdAt),
    index('whatsapp_messages_contact_idx').on(table.waId, table.createdAt),
    index('whatsapp_messages_status_idx').on(table.status),
  ],
);

/** One row per status callback, so the history of a message is auditable. */
export const whatsappStatusEvents = pgTable(
  'whatsapp_status_events',
  {
    id: text('id').primaryKey(),
    providerMessageId: text('provider_message_id').notNull(),
    status: text('status').notNull(),
    errorCode: integer('error_code'),
    errorTitle: text('error_title'),
    errorMessage: text('error_message'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    raw: jsonb('raw').$type<Record<string, unknown>>(),
  },
  (table) => [index('whatsapp_status_events_message_idx').on(table.providerMessageId, table.receivedAt)],
);

/** The number as Meta last described it (display number, verified name, quality rating). */
export const whatsappPhoneNumbers = pgTable('whatsapp_phone_numbers', {
  phoneNumberId: text('phone_number_id').primaryKey(),
  businessAccountId: text('business_account_id'),
  displayPhoneNumber: text('display_phone_number'),
  verifiedName: text('verified_name'),
  qualityRating: text('quality_rating'),
  codeVerificationStatus: text('code_verification_status'),
  platformType: text('platform_type'),
  nameStatus: text('name_status'),
  mode: text('mode'),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
  lastSyncError: text('last_sync_error'),
  raw: jsonb('raw').$type<Record<string, unknown>>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * The templates that exist at Meta for this WABA, with the approval state we
 * last read. A send is refused unless the row says APPROVED.
 */
export const whatsappTemplates = pgTable(
  'whatsapp_templates',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    language: text('language').notNull(),
    category: text('category'),
    status: text('status').notNull().default('UNKNOWN'),
    metaTemplateId: text('meta_template_id'),
    rejectedReason: text('rejected_reason'),
    components: jsonb('components').$type<unknown[]>(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    raw: jsonb('raw').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('whatsapp_templates_name_lang_key').on(table.name, table.language),
    index('whatsapp_templates_status_idx').on(table.status),
  ],
);

/**
 * The permission to message someone, with where it came from and when it was
 * given. A template send needs a live opted_in row; an opt-out always wins.
 */
export const whatsappOptins = pgTable(
  'whatsapp_optins',
  {
    id: text('id').primaryKey(),
    waId: text('wa_id').notNull(),
    status: text('status').notNull().default('opted_in'),
    source: text('source').notNull(),
    evidence: text('evidence'),
    recordedBy: text('recorded_by'),
    note: text('note'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
  },
  (table) => [
    index('whatsapp_optins_wa_idx').on(table.waId, table.recordedAt),
    index('whatsapp_optins_status_idx').on(table.status),
  ],
);

export type WhatsappMessageRow = typeof whatsappMessages.$inferSelect;
export type NewWhatsappMessageRow = typeof whatsappMessages.$inferInsert;
export type WhatsappStatusEventRow = typeof whatsappStatusEvents.$inferSelect;
export type WhatsappPhoneNumberRow = typeof whatsappPhoneNumbers.$inferSelect;
export type WhatsappTemplateRow = typeof whatsappTemplates.$inferSelect;
export type WhatsappOptinRow = typeof whatsappOptins.$inferSelect;
