CREATE TYPE "public"."audit_actor_type" AS ENUM('user', 'rule', 'agent', 'system');--> statement-breakpoint
CREATE TYPE "public"."change_request_source" AS ENUM('human', 'rule', 'agent');--> statement-breakpoint
CREATE TYPE "public"."change_request_status" AS ENUM('pending', 'approved', 'rejected', 'executing', 'executed', 'failed', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."entity_type" AS ENUM('campaign', 'ad_group', 'ad', 'creative', 'audience', 'account');--> statement-breakpoint
CREATE TYPE "public"."grant_effect" AS ENUM('allow', 'deny');--> statement-breakpoint
CREATE TABLE "clients" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"surface" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"display_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ad_account_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"ad_account_id" text NOT NULL,
	"vault_path" text NOT NULL,
	"key_version" text DEFAULT 'v1' NOT NULL,
	"ciphertext_hash" text NOT NULL,
	"scope" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "ad_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"tiktok_advertiser_id" text NOT NULL,
	"name" text NOT NULL,
	"currency" text,
	"timezone" text,
	"status" text DEFAULT 'unknown' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "permission_grants" (
	"id" text PRIMARY KEY NOT NULL,
	"subject" text NOT NULL,
	"ad_account" text DEFAULT '*' NOT NULL,
	"action" text NOT NULL,
	"client" text DEFAULT '*' NOT NULL,
	"effect" "grant_effect" DEFAULT 'allow' NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "change_request_events" (
	"id" text PRIMARY KEY NOT NULL,
	"change_request_id" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor" text NOT NULL,
	"event" text NOT NULL,
	"from_status" "change_request_status",
	"to_status" "change_request_status",
	"note" text
);
--> statement-breakpoint
CREATE TABLE "change_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"ad_account_id" text NOT NULL,
	"action" text NOT NULL,
	"target_type" "entity_type" NOT NULL,
	"target_id" text,
	"payload" jsonb NOT NULL,
	"before" jsonb,
	"expected_impact" jsonb NOT NULL,
	"reason" text NOT NULL,
	"source" "change_request_source" NOT NULL,
	"source_ref" text,
	"status" "change_request_status" DEFAULT 'pending' NOT NULL,
	"requested_by" text NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"executed_at" timestamp with time zone,
	"failure_reason" text,
	"idempotency_key" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" "audit_actor_type" NOT NULL,
	"actor_id" text NOT NULL,
	"action" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"ad_account_id" text,
	"before" jsonb,
	"after" jsonb,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"request_id" text
);
--> statement-breakpoint
CREATE TABLE "rule_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"rule_id" text NOT NULL,
	"version" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rules" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"ad_account_id" text,
	"enabled" boolean DEFAULT false NOT NULL,
	"priority" integer DEFAULT 100 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"condition" jsonb NOT NULL,
	"actions" jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_by" text,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "metric_snapshots" (
	"captured_at" timestamp with time zone NOT NULL,
	"ad_account_id" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" text NOT NULL,
	"metric" text NOT NULL,
	"value" numeric(20, 6) NOT NULL,
	"dimensions" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sync_cursors" (
	"id" text PRIMARY KEY NOT NULL,
	"ad_account_id" text NOT NULL,
	"resource" text NOT NULL,
	"cursor" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_synced_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"provider" text DEFAULT 'tiktok' NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text,
	"signature_valid" boolean NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	"processed_at" timestamp with time zone,
	"status" text DEFAULT 'received' NOT NULL,
	"failure_reason" text
);
--> statement-breakpoint
ALTER TABLE "ad_account_credentials" ADD CONSTRAINT "ad_account_credentials_ad_account_id_ad_accounts_id_fk" FOREIGN KEY ("ad_account_id") REFERENCES "public"."ad_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_request_events" ADD CONSTRAINT "change_request_events_change_request_id_change_requests_id_fk" FOREIGN KEY ("change_request_id") REFERENCES "public"."change_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_requests" ADD CONSTRAINT "change_requests_ad_account_id_ad_accounts_id_fk" FOREIGN KEY ("ad_account_id") REFERENCES "public"."ad_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rule_versions" ADD CONSTRAINT "rule_versions_rule_id_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."rules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rules" ADD CONSTRAINT "rules_ad_account_id_ad_accounts_id_fk" FOREIGN KEY ("ad_account_id") REFERENCES "public"."ad_accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clients_surface_idx" ON "clients" USING btree ("surface");--> statement-breakpoint
CREATE INDEX "ad_account_credentials_account_idx" ON "ad_account_credentials" USING btree ("ad_account_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ad_accounts_advertiser_id_key" ON "ad_accounts" USING btree ("tiktok_advertiser_id");--> statement-breakpoint
CREATE UNIQUE INDEX "permission_grants_cell_key" ON "permission_grants" USING btree ("subject","ad_account","action","client","effect");--> statement-breakpoint
CREATE INDEX "permission_grants_subject_idx" ON "permission_grants" USING btree ("subject");--> statement-breakpoint
CREATE INDEX "change_request_events_request_idx" ON "change_request_events" USING btree ("change_request_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "change_requests_idempotency_key" ON "change_requests" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "change_requests_status_idx" ON "change_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "change_requests_account_idx" ON "change_requests" USING btree ("ad_account_id","requested_at");--> statement-breakpoint
CREATE INDEX "audit_events_entity_idx" ON "audit_events" USING btree ("entity_type","entity_id","at");--> statement-breakpoint
CREATE INDEX "audit_events_account_idx" ON "audit_events" USING btree ("ad_account_id","at");--> statement-breakpoint
CREATE UNIQUE INDEX "rule_versions_rule_version_key" ON "rule_versions" USING btree ("rule_id","version");--> statement-breakpoint
CREATE INDEX "rules_account_idx" ON "rules" USING btree ("ad_account_id","enabled");--> statement-breakpoint
CREATE INDEX "metric_snapshots_entity_idx" ON "metric_snapshots" USING btree ("ad_account_id","entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "metric_snapshots_metric_idx" ON "metric_snapshots" USING btree ("metric","captured_at");--> statement-breakpoint
CREATE INDEX "sync_cursors_resource_idx" ON "sync_cursors" USING btree ("ad_account_id","resource");--> statement-breakpoint
CREATE UNIQUE INDEX "webhook_events_event_id_key" ON "webhook_events" USING btree ("provider","event_id");--> statement-breakpoint
CREATE INDEX "webhook_events_received_idx" ON "webhook_events" USING btree ("received_at");