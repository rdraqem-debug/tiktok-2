-- JRN + MSG: journeys that run on real events, and template campaigns with a
-- per-recipient log.
--
-- Additive and idempotent. Messages stay in whatsapp_messages: what these tables
-- keep is the decision to send, the connector's answer, and the run log.

create table if not exists journeys (
  id text primary key,
  ad_account_id text not null,
  name text not null,
  status text not null default 'draft',
  trigger jsonb not null default '{"kind":"tracking_event"}'::jsonb,
  send_cap_per_tick integer not null default 20,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);
create index if not exists journeys_account_status_idx on journeys (ad_account_id, status);
create index if not exists journeys_trigger_idx on journeys (ad_account_id, status);

create table if not exists journey_steps (
  id text primary key,
  journey_id text not null,
  position integer not null,
  kind text not null,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create unique index if not exists journey_steps_position_key on journey_steps (journey_id, position);

create table if not exists journey_runs (
  id text primary key,
  journey_id text not null,
  ad_account_id text not null,
  contact_key text not null,
  wa_id text not null,
  status text not null default 'active',
  current_position integer not null default 0,
  next_run_at timestamptz not null default now(),
  entered_at timestamptz not null default now(),
  exited_at timestamptz,
  exit_reason text,
  trigger_payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
-- One active run per contact, across every journey: the database refuses a
-- second entry instead of a check in code hoping nobody raced it.
create unique index if not exists journey_runs_one_active_key
  on journey_runs (ad_account_id, contact_key) where status = 'active';
create index if not exists journey_runs_due_idx on journey_runs (status, next_run_at);
create index if not exists journey_runs_journey_idx on journey_runs (journey_id, status);

create table if not exists journey_run_steps (
  id text primary key,
  run_id text not null,
  journey_id text not null,
  position integer not null,
  kind text not null,
  status text not null default 'pending',
  detail jsonb not null default '{}'::jsonb,
  message_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- The send guard: the row is inserted before the send, so a crash between the
-- send and the commit leaves the row behind and the retry sees it.
create unique index if not exists journey_run_steps_position_key on journey_run_steps (run_id, position);
create index if not exists journey_run_steps_journey_idx on journey_run_steps (journey_id, created_at);

create table if not exists journey_triggers (
  id text primary key,
  ad_account_id text not null,
  kind text not null,
  contact_key text not null,
  event_key text,
  payload jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now(),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists journey_triggers_pending_idx on journey_triggers (ad_account_id, consumed_at, occurred_at);

create table if not exists message_campaigns (
  id text primary key,
  ad_account_id text not null,
  name text not null,
  template_name text not null,
  template_language text not null default 'ar',
  template_params jsonb not null default '[]'::jsonb,
  audience jsonb not null default '{}'::jsonb,
  status text not null default 'draft',
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  skipped_count integer not null default 0,
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists message_campaigns_account_idx on message_campaigns (ad_account_id, status, created_at);

create table if not exists message_campaign_recipients (
  id text primary key,
  campaign_id text not null,
  ad_account_id text not null,
  contact_key text not null,
  wa_id text not null,
  name text,
  status text not null default 'pending',
  refusal_code text,
  refusal_reason text,
  message_id text,
  rendered_body text,
  dry_run boolean not null default false,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create unique index if not exists message_campaign_recipients_key on message_campaign_recipients (campaign_id, contact_key);
create index if not exists message_campaign_recipients_status_idx on message_campaign_recipients (campaign_id, status);

-- New actions, granted to whoever already reads the inbox and writes campaigns,
-- so nobody's rights widen. Removable with:
-- delete from permission_grants where action in ('journey.read','journey.write','message.send');
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_journey_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'journey.read', g.client, 'allow', 'migration:0019', now()
from permission_grants g
where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_journey_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'journey.write', g.client, 'allow', 'migration:0019', now()
from permission_grants g
where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_message_send_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'message.send', g.client, 'allow', 'migration:0019', now()
from permission_grants g
where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;
