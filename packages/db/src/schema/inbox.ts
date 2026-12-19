import { boolean, index, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * The shared inbox: the state a team keeps about a conversation, never the
 * conversation itself.
 *
 * Messages stay in whatsapp_messages (the connector's own record) and the
 * contact stays in the CRM's Customer table. What lives here is what only the
 * inbox knows: who owns the thread, what state it is in, who read it when, the
 * notes written on it, the follow-ups owed on it, and which ad produced it.
 *
 * Rows are created lazily: a conversation exists in this table the first time
 * somebody changes it. Until then the inbox lists it straight from the message
 * store, so an inbound WhatsApp message shows up without anyone writing a row.
 */
export const inboxConversations = pgTable(
  'inbox_conversations',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    /** whatsapp today; the column exists so a second channel does not need a new table. */
    channel: text('channel').notNull().default('whatsapp'),
    /** The channel's own handle: the WhatsApp wa_id, digits only, no plus. */
    externalHandle: text('external_handle').notNull(),
    /** Customer.id in the CRM. Never a copy of the contact, only the key to it. */
    crmCustomerId: text('crm_customer_id'),
    /** The name WhatsApp itself gave us, kept for when the CRM row cannot be read. */
    contactName: text('contact_name'),
    state: text('state').notNull().default('open'),
    priority: text('priority').notNull().default('normal'),
    /** A portal user subject (user:someone@example.com), never a CRM user. */
    assigneeSubject: text('assignee_subject'),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }),
    lastInboundAt: timestamp('last_inbound_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('inbox_conversations_handle_key').on(table.adAccountId, table.channel, table.externalHandle),
    index('inbox_conversations_state_idx').on(table.adAccountId, table.state, table.lastActivityAt),
    index('inbox_conversations_assignee_idx').on(table.assigneeSubject, table.state),
    index('inbox_conversations_customer_idx').on(table.crmCustomerId),
  ],
);

/**
 * How far each person has read a shared thread.
 *
 * Unread is counted from this mark against the message store, so two people
 * reading the same inbox never overwrite each other's count and no counter can
 * drift away from the messages it is supposed to describe.
 */
export const inboxReadMarks = pgTable(
  'inbox_read_marks',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id').notNull(),
    readerSubject: text('reader_subject').notNull(),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('inbox_read_marks_reader_key').on(table.conversationId, table.readerSubject)],
);

/** An internal note on a conversation. Never sent to the customer. */
export const inboxNotes = pgTable(
  'inbox_notes',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id').notNull(),
    authorSubject: text('author_subject').notNull(),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('inbox_notes_conversation_idx').on(table.conversationId, table.createdAt)],
);

/** A reply a person saves once and reuses, scoped to one ad account. */
export const inboxSavedReplies = pgTable(
  'inbox_saved_replies',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [index('inbox_saved_replies_account_idx').on(table.adAccountId, table.archivedAt)],
);

/** Something a person owes this conversation: a call back, a quote, a reminder. */
export const inboxFollowUps = pgTable(
  'inbox_follow_ups',
  {
    id: text('id').primaryKey(),
    conversationId: text('conversation_id').notNull(),
    assigneeSubject: text('assignee_subject').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    note: text('note'),
    status: text('status').notNull().default('open'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    index('inbox_follow_ups_due_idx').on(table.status, table.dueAt),
    index('inbox_follow_ups_conversation_idx').on(table.conversationId, table.status),
    index('inbox_follow_ups_assignee_idx').on(table.assigneeSubject, table.status, table.dueAt),
  ],
);

/**
 * Where a conversation came from, recorded as events rather than one row.
 *
 * A click-to-WhatsApp ad delivers a referral object on the first inbound
 * message: source_url, source_id, source_type and the ctwa_clid that is the
 * real click identifier. A customer may click twice, so every referral becomes
 * its own row with first_touch and last_touch marked, and the raw payload is
 * kept so a click can be resolved later without another guess.
 *
 * `ad_id` is the platform's ad id when the referral named one; the campaign and
 * ad group are resolved by joining the portal's own mirror (ads -> ad_groups ->
 * campaigns). When nothing resolved, the row still exists and the thread says
 * the source is unknown instead of inventing one.
 */
export const inboxLeadAttribution = pgTable(
  'inbox_lead_attribution',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    channel: text('channel').notNull().default('whatsapp'),
    /** The contact as the channel names it (wa_id, digits only). */
    contactKey: text('contact_key').notNull(),
    conversationId: text('conversation_id'),
    crmCustomerId: text('crm_customer_id'),
    /** The inbound message that carried the referral, so a click maps to a message. */
    providerMessageId: text('provider_message_id'),
    source: text('source').notNull(),
    ctwaClid: text('ctwa_clid'),
    sourceUrl: text('source_url'),
    sourceId: text('source_id'),
    sourceType: text('source_type'),
    headline: text('headline'),
    adId: text('ad_id'),
    adGroupId: text('ad_group_id'),
    campaignId: text('campaign_id'),
    firstTouch: boolean('first_touch').notNull().default(false),
    lastTouch: boolean('last_touch').notNull().default(false),
    capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
    raw: jsonb('raw').$type<Record<string, unknown>>(),
  },
  (table) => [
    uniqueIndex('inbox_lead_attribution_message_key').on(table.adAccountId, table.contactKey, table.providerMessageId, table.source),
    index('inbox_lead_attribution_contact_idx').on(table.contactKey, table.capturedAt),
    index('inbox_lead_attribution_ad_idx').on(table.adId),
    index('inbox_lead_attribution_campaign_idx').on(table.campaignId),
  ],
);

export type InboxConversationRow = typeof inboxConversations.$inferSelect;
export type InboxNoteRow = typeof inboxNotes.$inferSelect;
export type InboxSavedReplyRow = typeof inboxSavedReplies.$inferSelect;
export type InboxFollowUpRow = typeof inboxFollowUps.$inferSelect;
export type InboxLeadAttributionRow = typeof inboxLeadAttribution.$inferSelect;
