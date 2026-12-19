import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

/**
 * Journeys and messaging campaigns.
 *
 * A journey is a trigger plus an ordered list of steps. The definition is data
 * (rows), the running of it is data too: every entry, every step and every send
 * leaves a row, so "what did this contact receive, and when" is a query and not
 * a reconstruction from logs.
 *
 * Messages themselves never live here. A send goes through the WhatsApp
 * connector, which writes its own outbound row and enforces opt-in, the 24-hour
 * window and approved templates. What these tables keep is the decision to send
 * and the connector's answer.
 */

export interface JourneyTrigger {
  /** tracking_event | booking_created | conversation_state | no_reply */
  kind: string;
  /** For tracking_event: the event name. For conversation_state: the state. */
  eventName?: string | null;
  state?: string | null;
  /** For no_reply: hours of silence, counted from the customer's last message. */
  hours?: number | null;
}

export const journeys = pgTable(
  'journeys',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    name: text('name').notNull(),
    /** draft | active | paused | archived. Paused is read before every send. */
    status: text('status').notNull().default('draft'),
    trigger: jsonb('trigger').$type<JourneyTrigger>().notNull().default({ kind: 'tracking_event' }),
    /** The brake: how many sends one tick may emit for this journey. */
    sendCapPerTick: integer('send_cap_per_tick').notNull().default(20),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    index('journeys_account_status_idx').on(table.adAccountId, table.status),
    index('journeys_trigger_idx').on(table.adAccountId, table.status),
  ],
);

export const journeySteps = pgTable(
  'journey_steps',
  {
    id: text('id').primaryKey(),
    journeyId: text('journey_id').notNull(),
    /** 0-based, in the order the run walks them. */
    position: integer('position').notNull(),
    /** send_template | wait | branch | end */
    kind: text('kind').notNull(),
    /** Template name/language/params, hours, or the branch condition. */
    config: jsonb('config').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex('journey_steps_position_key').on(table.journeyId, table.position)],
);

export const journeyRuns = pgTable(
  'journey_runs',
  {
    id: text('id').primaryKey(),
    journeyId: text('journey_id').notNull(),
    adAccountId: text('ad_account_id').notNull(),
    /** The contact's key: WhatsApp wa_id digits, the same key the inbox uses. */
    contactKey: text('contact_key').notNull(),
    waId: text('wa_id').notNull(),
    /** active | completed | exited | failed */
    status: text('status').notNull().default('active'),
    currentPosition: integer('current_position').notNull().default(0),
    /** When a wait step or a retry wants the run picked up again. */
    nextRunAt: timestamp('next_run_at', { withTimezone: true }).notNull().defaultNow(),
    enteredAt: timestamp('entered_at', { withTimezone: true }).notNull().defaultNow(),
    exitedAt: timestamp('exited_at', { withTimezone: true }),
    exitReason: text('exit_reason'),
    /** What let them in: the trigger row's payload, kept for the log. */
    triggerPayload: jsonb('trigger_payload').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // One active run per contact across all journeys. Declared as a partial
    // unique index in 0019: the database, not a check, refuses a second entry.
    index('journey_runs_active_idx').on(table.adAccountId, table.contactKey),
    index('journey_runs_due_idx').on(table.status, table.nextRunAt),
    index('journey_runs_journey_idx').on(table.journeyId, table.status),
  ],
);

export const journeyRunSteps = pgTable(
  'journey_run_steps',
  {
    id: text('id').primaryKey(),
    runId: text('run_id').notNull(),
    journeyId: text('journey_id').notNull(),
    position: integer('position').notNull(),
    kind: text('kind').notNull(),
    /** pending | sent | failed | skipped | dry_run | waiting | branched | ended */
    status: text('status').notNull().default('pending'),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    /** The connector's outbound row, when a message left. */
    messageId: text('message_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // The idempotency guard for a send: the row is inserted before the send,
    // and a conflict means that step already ran for this run.
    uniqueIndex('journey_run_steps_position_key').on(table.runId, table.position),
    index('journey_run_steps_journey_idx').on(table.journeyId, table.createdAt),
  ],
);

export const journeyTriggers = pgTable(
  'journey_triggers',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    /** tracking_event | booking_created | conversation_state | inbound_message */
    kind: text('kind').notNull(),
    contactKey: text('contact_key').notNull(),
    /** The event name, the new state, the booking id: what the trigger matched on. */
    eventKey: text('event_key'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('journey_triggers_pending_idx').on(table.adAccountId, table.consumedAt, table.occurredAt)],
);

export const messageCampaigns = pgTable(
  'message_campaigns',
  {
    id: text('id').primaryKey(),
    adAccountId: text('ad_account_id').notNull(),
    name: text('name').notNull(),
    templateName: text('template_name').notNull(),
    templateLanguage: text('template_language').notNull().default('ar'),
    /** Ordered body parameters, filled per recipient. */
    templateParams: jsonb('template_params').$type<string[]>().notNull().default([]),
    /** { kind: 'filter' | 'crm_selection', ... } - resolved to recipients before sending. */
    audience: jsonb('audience').$type<Record<string, unknown>>().notNull().default({}),
    /** draft | queued | sending | sent | cancelled */
    status: text('status').notNull().default('draft'),
    recipientCount: integer('recipient_count').notNull().default(0),
    sentCount: integer('sent_count').notNull().default(0),
    failedCount: integer('failed_count').notNull().default(0),
    skippedCount: integer('skipped_count').notNull().default(0),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [index('message_campaigns_account_idx').on(table.adAccountId, table.status, table.createdAt)],
);

export const messageCampaignRecipients = pgTable(
  'message_campaign_recipients',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id').notNull(),
    adAccountId: text('ad_account_id').notNull(),
    contactKey: text('contact_key').notNull(),
    waId: text('wa_id').notNull(),
    name: text('name'),
    /** pending | sent | failed | skipped | dry_run */
    status: text('status').notNull().default('pending'),
    refusalCode: text('refusal_code'),
    refusalReason: text('refusal_reason'),
    messageId: text('message_id'),
    renderedBody: text('rendered_body'),
    dryRun: boolean('dry_run').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('message_campaign_recipients_key').on(table.campaignId, table.contactKey),
    index('message_campaign_recipients_status_idx').on(table.campaignId, table.status),
  ],
);
