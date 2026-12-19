-- 0021: email channel, SMS channel, and one template library across whatsapp,
-- email and sms. Written to phase-4 spec v2, corrected against the tree.
--
-- Additive and idempotent. Nothing is dropped or renamed: whatsapp_templates
-- stays the Meta mirror, message_campaigns and message_campaign_recipients stay
-- the campaign header and the per-recipient log, and email_campaigns stays for
-- reporting.service.ts even after its rows are copied here.

-- 1. the library. One row per template version, channel as a discriminator.
--    A whatsapp row is derived from the mirror: whatsapp_template_id is the
--    "name|language" key into whatsapp_templates, approval is read from the
--    mirror at send time, so a later Meta rejection still blocks the send.
create table if not exists message_templates (
  id                  text primary key,
  ad_account_id       text not null,
  channel             text not null check (channel in ('whatsapp', 'email', 'sms')),
  slug                text not null,
  name_ar             text not null,
  language            text not null default 'ar',
  category            text not null default 'marketing',
  subject             text,
  body_text           text not null,
  body_html           text,
  variables           jsonb not null default '[]'::jsonb,
  status              text not null default 'draft'
    check (status in ('draft', 'pending_approval', 'approved', 'rejected', 'archived')),
  version             integer not null default 1,
  whatsapp_template_id text,
  created_by          text not null,
  approved_by         text,
  approved_at         timestamptz,
  rejection_reason    text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (ad_account_id, channel, slug, version)
);
create index if not exists message_templates_channel_status_idx
  on message_templates (ad_account_id, channel, status);
create index if not exists message_templates_whatsapp_idx
  on message_templates (whatsapp_template_id);

-- 2. consent is the table that already exists, widened. One table, one gate.
alter table whatsapp_optins add column if not exists channel text not null default 'whatsapp';
alter table whatsapp_optins add column if not exists address text;
update whatsapp_optins set address = wa_id where address is null;
create index if not exists whatsapp_optins_channel_address_idx
  on whatsapp_optins (channel, address, recorded_at desc);

-- 3. addresses, because the system holds none for email or sms today. An email
--    campaign has zero recipients until this table has rows, and the screen
--    says exactly that instead of showing a zero.
create table if not exists contact_addresses (
  id            text primary key,
  ad_account_id text not null,
  contact_key   text not null,
  channel       text not null check (channel in ('email', 'sms')),
  address       text not null,
  source        text not null,
  source_ref    text,
  verified_at   timestamptz,
  created_at    timestamptz not null default now(),
  unique (ad_account_id, channel, address)
);
create index if not exists contact_addresses_contact_idx on contact_addresses (ad_account_id, contact_key);

-- 4. campaign header: the channel and the template version it was approved with.
alter table message_campaigns add column if not exists channel text not null default 'whatsapp';
alter table message_campaigns add column if not exists template_id text;
alter table message_campaigns add column if not exists template_version integer;
alter table message_campaigns add column if not exists send_cap integer;
alter table message_campaigns add column if not exists scheduled_at timestamptz;
create index if not exists message_campaigns_channel_idx
  on message_campaigns (ad_account_id, channel, status);

-- 5. per-recipient log: same table, channel-aware, and email carries its own
--    subject and html. rendered_body already exists and stays the audit trail.
alter table message_campaign_recipients add column if not exists channel text not null default 'whatsapp';
alter table message_campaign_recipients add column if not exists address text;
alter table message_campaign_recipients add column if not exists provider text;
alter table message_campaign_recipients add column if not exists provider_message_id text;
-- the fan-out row points at its send; it is not a second log
alter table message_campaign_recipients add column if not exists send_id text;
update message_campaign_recipients set address = wa_id where address is null;

-- 6. the one send log: every channel, every origin. A campaign fan-out row
--    points here through send_id; a journey step send has no campaign and only
--    this row. The rendered text and the variables actually substituted live
--    here and nowhere else, so there is one place to read what a person got.
create table if not exists message_sends (
  id                  text primary key,
  ad_account_id       text not null,
  channel             text not null check (channel in ('whatsapp', 'email', 'sms')),
  campaign_id         text references message_campaigns(id) on delete set null,
  journey_run_id      text,
  journey_run_step_id text,
  template_id         text references message_templates(id),
  template_version    integer,
  template_name       text,
  template_language   text,
  provider_snapshot   jsonb,
  contact_id          text,
  address             text not null,
  variables           jsonb not null default '{}'::jsonb,
  rendered_subject    text,
  rendered_body       text not null,
  rendered_html       text,
  status              text not null default 'pending'
    check (status in ('pending', 'sending', 'sent', 'delivered', 'failed', 'bounced', 'complained', 'skipped')),
  refusal_code        text,
  refusal_reason      text,
  provider            text,
  provider_message_id text,
  error_code          text,
  error_message       text,
  attempts            integer not null default 0,
  queued_at           timestamptz not null default now(),
  sent_at             timestamptz,
  delivered_at        timestamptz,
  opened_at           timestamptz,
  clicked_at          timestamptz,
  failed_at           timestamptz,
  crm_record_id       text,
  created_by          text not null
);
create index if not exists message_sends_campaign_status_idx on message_sends (campaign_id, status);
create index if not exists message_sends_channel_address_idx on message_sends (ad_account_id, channel, address, queued_at desc);
create index if not exists message_sends_provider_message_idx on message_sends (provider_message_id);
create index if not exists message_sends_journey_idx on message_sends (journey_run_id);

-- 6b. every import batch, with the operator's attestation in their own name.
--     The consent row an import writes points here, so a later reader sees
--     "an operator attested for this batch on this date", never "the person
--     opted in".
create table if not exists message_import_batches (
  id               text primary key,
  ad_account_id    text not null,
  channel          text not null check (channel in ('email', 'sms')),
  attestation_text text not null,
  attested_by      text not null,
  attested_at      timestamptz not null default now(),
  would_create     int not null default 0,
  created_count    int not null default 0,
  duplicate_count  int not null default 0,
  invalid_count    int not null default 0,
  skipped_opt_out  int not null default 0
);
create index if not exists message_import_batches_account_idx
  on message_import_batches (ad_account_id, channel, attested_at desc);

-- 7. sending identity per channel. config_ref names the env var that holds the
--    credential; the secret itself never lands in the database.
create table if not exists channel_accounts (
  id            text primary key,
  ad_account_id text not null,
  channel       text not null check (channel in ('email', 'sms')),
  from_address  text,
  from_name     text,
  reply_to      text,
  provider      text not null,
  config_ref    text not null,
  domain        text,
  domain_status text,
  sender_status text,
  daily_cap     integer,
  status        text not null default 'inactive',
  created_at    timestamptz not null default now(),
  unique (ad_account_id, channel)
);

-- 8. provider webhooks land raw first; the unique key absorbs a replay.
create table if not exists provider_events (
  id                text primary key,
  channel           text not null,
  provider          text not null,
  provider_event_id text not null,
  kind              text not null,
  send_id           text,
  payload           jsonb not null,
  received_at       timestamptz not null default now(),
  unique (provider, provider_event_id)
);

-- 9. the seeded email reporting rows move into the campaign table so /email can
--    read one source. email_campaigns itself is left alone for reporting.
insert into message_campaigns
  (id, ad_account_id, name, template_name, template_language, template_params, audience, status,
   recipient_count, sent_count, failed_count, skipped_count, created_by, created_at, updated_at,
   started_at, finished_at, channel)
-- template_name is not null on this table and these rows are reporting history
-- that will never send again, so they carry a migration marker, not a template.
select ec.id, ec.ad_account_id, ec.name, 'migrated:' || ec.id, 'ar', '[]'::jsonb, '{}'::jsonb,
       case ec.status
         when 'sent' then 'sent'
         when 'scheduled' then 'scheduled'
         when 'sending' then 'sending'
         when 'cancelled' then 'cancelled'
         else 'draft'
       end,
       coalesce(ec.recipients, 0), 0, 0, 0, 'migration:0021', ec.created_at, now(),
       ec.sent_at, ec.sent_at, 'email'
  from email_campaigns ec
 where not exists (select 1 from message_campaigns mc where mc.id = ec.id);

-- 10. the five actions the messaging and template screens need were missing from
--    the authz allowlist, so they could only be granted by raw SQL.
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_message_send_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'message.send', g.client, 'allow', 'migration:0021', now()
  from permission_grants g
 where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_template_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'template.read', g.client, 'allow', 'migration:0021', now()
  from permission_grants g
 where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_template_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'template.write', g.client, 'allow', 'migration:0021', now()
  from permission_grants g
 where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;
