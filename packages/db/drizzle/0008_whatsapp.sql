-- Official WhatsApp Cloud API connector: every message that crossed the
-- connector in both directions, every status callback, and the number as Meta
-- last described it. Nothing here is a second copy of the CRM's conversations:
-- these rows are the connector's own record of what Meta accepted and said.

create table if not exists whatsapp_messages (
  id text primary key,
  direction text not null check (direction in ('inbound', 'outbound')),
  phone_number_id text not null,
  wa_id text not null,
  contact_name text,
  type text not null default 'text',
  body text,
  template_name text,
  provider_message_id text,
  status text not null default 'received',
  error_code integer,
  error_title text,
  error_message text,
  crm_event_id text,
  crm_ref_type text,
  crm_ref_id text,
  source text not null default 'meta',
  raw jsonb,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  failed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists whatsapp_messages_provider_id_key on whatsapp_messages (provider_message_id);
create index if not exists whatsapp_messages_created_idx on whatsapp_messages (created_at);
create index if not exists whatsapp_messages_contact_idx on whatsapp_messages (wa_id, created_at);
create index if not exists whatsapp_messages_status_idx on whatsapp_messages (status);

create table if not exists whatsapp_status_events (
  id text primary key,
  provider_message_id text not null,
  status text not null,
  error_code integer,
  error_title text,
  error_message text,
  received_at timestamptz not null default now(),
  raw jsonb
);

create index if not exists whatsapp_status_events_message_idx on whatsapp_status_events (provider_message_id, received_at);

create table if not exists whatsapp_phone_numbers (
  phone_number_id text primary key,
  business_account_id text,
  display_phone_number text,
  verified_name text,
  quality_rating text,
  code_verification_status text,
  platform_type text,
  name_status text,
  mode text,
  last_synced_at timestamptz,
  last_sync_error text,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
