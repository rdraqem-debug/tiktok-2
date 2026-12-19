-- CRM connector: the outbox every event to crm.rdraqeem.com passes through.
CREATE TABLE IF NOT EXISTS "crm_events" (
  "id" text PRIMARY KEY NOT NULL,
  "event_id" text NOT NULL,
  "type" text NOT NULL,
  "payload" jsonb NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "attempts" integer DEFAULT 0 NOT NULL,
  "next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_status_code" integer,
  "last_error" text,
  "crm_ref_type" text,
  "crm_ref_id" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "delivered_at" timestamp with time zone,
  "dead_at" timestamp with time zone
);
CREATE UNIQUE INDEX IF NOT EXISTS "crm_events_event_id_key" ON "crm_events" ("event_id");
CREATE INDEX IF NOT EXISTS "crm_events_due_idx" ON "crm_events" ("status","next_attempt_at");
CREATE INDEX IF NOT EXISTS "crm_events_created_idx" ON "crm_events" ("created_at");
CREATE INDEX IF NOT EXISTS "crm_events_type_idx" ON "crm_events" ("type");
