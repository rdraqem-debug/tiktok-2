-- The shared inbox (INB): conversation state, read marks, notes, saved replies,
-- follow-ups and ad attribution.
--
-- Nothing here duplicates a message or a contact. Messages stay in
-- whatsapp_messages, the contact stays in the CRM's Customer table, and this
-- schema only adds what only the inbox knows. Additive and idempotent.

create table if not exists inbox_conversations (
  id text primary key,
  ad_account_id text not null,
  channel text not null default 'whatsapp',
  external_handle text not null,
  crm_customer_id text,
  contact_name text,
  state text not null default 'open' check (state in ('open', 'pending', 'closed')),
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high', 'urgent')),
  assignee_subject text,
  last_activity_at timestamptz,
  last_inbound_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists inbox_conversations_handle_key
  on inbox_conversations (ad_account_id, channel, external_handle);
create index if not exists inbox_conversations_state_idx
  on inbox_conversations (ad_account_id, state, last_activity_at);
create index if not exists inbox_conversations_assignee_idx
  on inbox_conversations (assignee_subject, state);
create index if not exists inbox_conversations_customer_idx
  on inbox_conversations (crm_customer_id);

create table if not exists inbox_read_marks (
  id text primary key,
  conversation_id text not null,
  reader_subject text not null,
  last_read_at timestamptz not null default now()
);

create unique index if not exists inbox_read_marks_reader_key
  on inbox_read_marks (conversation_id, reader_subject);

create table if not exists inbox_notes (
  id text primary key,
  conversation_id text not null,
  author_subject text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists inbox_notes_conversation_idx
  on inbox_notes (conversation_id, created_at);

create table if not exists inbox_saved_replies (
  id text primary key,
  ad_account_id text not null,
  title text not null,
  body text not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create index if not exists inbox_saved_replies_account_idx
  on inbox_saved_replies (ad_account_id, archived_at);

create table if not exists inbox_follow_ups (
  id text primary key,
  conversation_id text not null,
  assignee_subject text not null,
  due_at timestamptz not null,
  note text,
  status text not null default 'open' check (status in ('open', 'done', 'cancelled')),
  created_by text not null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists inbox_follow_ups_due_idx on inbox_follow_ups (status, due_at);
create index if not exists inbox_follow_ups_conversation_idx on inbox_follow_ups (conversation_id, status);
create index if not exists inbox_follow_ups_assignee_idx on inbox_follow_ups (assignee_subject, status, due_at);

create table if not exists inbox_lead_attribution (
  id text primary key,
  ad_account_id text not null,
  channel text not null default 'whatsapp',
  contact_key text not null,
  conversation_id text,
  crm_customer_id text,
  provider_message_id text,
  source text not null,
  ctwa_clid text,
  source_url text,
  source_id text,
  source_type text,
  headline text,
  ad_id text,
  ad_group_id text,
  campaign_id text,
  first_touch boolean not null default false,
  last_touch boolean not null default false,
  captured_at timestamptz not null default now(),
  raw jsonb
);

create unique index if not exists inbox_lead_attribution_message_key
  on inbox_lead_attribution (ad_account_id, contact_key, provider_message_id, source);
create index if not exists inbox_lead_attribution_contact_idx
  on inbox_lead_attribution (contact_key, captured_at);
create index if not exists inbox_lead_attribution_ad_idx on inbox_lead_attribution (ad_id);
create index if not exists inbox_lead_attribution_campaign_idx on inbox_lead_attribution (campaign_id);

-- The inbox is a new pair of actions. Grant them to the people who already hold
-- the matching rights on that account (reading the account, writing campaigns),
-- so the module is usable without widening anyone's rights. Idempotent, and
-- removable with: delete from permission_grants where action in ('inbox.read','inbox.write');
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_inbox_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'inbox.read', g.client, 'allow', 'migration:0016', now()
from permission_grants g
where g.action = 'account.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_inbox_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'inbox.write', g.client, 'allow', 'migration:0016', now()
from permission_grants g
where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;
