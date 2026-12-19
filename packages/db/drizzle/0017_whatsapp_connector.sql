-- WAM: templates, opt-in, media and the 24-hour window.
--
-- whatsapp_templates mirrors the templates that exist at Meta for this WABA,
-- with the approval state we last read from Meta. A send is refused unless the
-- template is APPROVED here, so an unapproved template can never leave.
--
-- whatsapp_optins is the record of permission: who agreed, where, when, and by
-- whom it was recorded. A template send needs a live opted_in row.

create table if not exists whatsapp_templates (
  id text primary key,
  name text not null,
  language text not null,
  category text,
  status text not null default 'UNKNOWN',
  meta_template_id text,
  rejected_reason text,
  components jsonb,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  last_synced_at timestamptz,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists whatsapp_templates_name_lang_key on whatsapp_templates (name, language);
create index if not exists whatsapp_templates_status_idx on whatsapp_templates (status);

create table if not exists whatsapp_optins (
  id text primary key,
  wa_id text not null,
  status text not null default 'opted_in' check (status in ('opted_in', 'opted_out')),
  source text not null,
  evidence text,
  recorded_by text,
  note text,
  recorded_at timestamptz not null default now(),
  expires_at timestamptz
);

create index if not exists whatsapp_optins_wa_idx on whatsapp_optins (wa_id, recorded_at desc);
create index if not exists whatsapp_optins_status_idx on whatsapp_optins (status);

-- Media and quoting on the messages we already store. Nullable: every existing
-- row stays valid, and the inbox agent reads these columns as extra fields.
alter table whatsapp_messages add column if not exists media_id text;
alter table whatsapp_messages add column if not exists media_mime_type text;
alter table whatsapp_messages add column if not exists media_filename text;
alter table whatsapp_messages add column if not exists media_size integer;
alter table whatsapp_messages add column if not exists media_path text;
alter table whatsapp_messages add column if not exists media_link text;
alter table whatsapp_messages add column if not exists reply_to_provider_id text;
alter table whatsapp_messages add column if not exists template_id text;

create index if not exists whatsapp_messages_wa_time_idx on whatsapp_messages (wa_id, created_at desc);

-- Click-to-WhatsApp attribution. Meta sends a referral object on the first
-- inbound message of a conversation that started from an ad: the ad or post it
-- came from, the headline, and ctwa_clid, the click id that is the only real
-- link between a conversation and the ad that produced it. Kept whole (raw) and
-- lifted into columns so the inbox can attribute without parsing JSON.
alter table whatsapp_messages add column if not exists referral jsonb;
alter table whatsapp_messages add column if not exists ctwa_clid text;
alter table whatsapp_messages add column if not exists referral_source_url text;
alter table whatsapp_messages add column if not exists referral_source_id text;
alter table whatsapp_messages add column if not exists referral_source_type text;
alter table whatsapp_messages add column if not exists referral_headline text;

create index if not exists whatsapp_messages_ctwa_idx on whatsapp_messages (ctwa_clid);
