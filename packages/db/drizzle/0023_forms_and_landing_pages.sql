-- 0023: lead forms, landing pages, and the submissions that connect them.
--
-- A public form is anonymous, so a submission is a claim: the consent row carries
-- evidence.kind='form_claim' and the address carries verified_at = null. An
-- operator-attested import sets verified_at and says what kind of verification it
-- was, so the email gate can tell "we were told" from "someone typed it".

create table if not exists lead_forms (
  id                text primary key,
  ad_account_id     text not null,
  public_key        text not null unique,
  name              text not null,
  fields            jsonb not null default '[]'::jsonb,
  consent_text      text not null,
  consent_channels  jsonb not null default '["whatsapp"]'::jsonb,
  success_action    text not null default 'message',
  success_message   text,
  redirect_url      text,
  whatsapp_number   text,
  allowed_origins   jsonb not null default '[]'::jsonb,
  status            text not null default 'draft',
  submission_count  int not null default 0,
  created_by        text not null,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists lead_forms_account_idx on lead_forms (ad_account_id, status);

create table if not exists landing_pages (
  id               text primary key,
  ad_account_id    text not null,
  slug             text not null unique,
  title            text not null,
  blocks           jsonb not null default '[]'::jsonb,
  form_id          text references lead_forms(id),
  seo_title        text,
  seo_description  text,
  og_image         text,
  status           text not null default 'draft',
  created_by       text not null,
  created_at       timestamptz not null default now(),
  published_at     timestamptz
);
create index if not exists landing_pages_account_idx on landing_pages (ad_account_id, status);

create table if not exists form_submissions (
  id               text primary key,
  ad_account_id    text not null,
  form_id          text not null references lead_forms(id),
  submission_id    text not null,
  payload          jsonb not null default '{}'::jsonb,
  contact_key      text,
  consent_given    boolean not null default false,
  consent_channels jsonb not null default '[]'::jsonb,
  evidence         jsonb not null default '{}'::jsonb,
  ip_hash          text,
  user_agent       text,
  referrer         text,
  utm              jsonb not null default '{}'::jsonb,
  outcome          text not null,
  reason           text,
  created_at       timestamptz not null default now(),
  unique (form_id, submission_id)
);
create index if not exists form_submissions_rate_idx on form_submissions (form_id, ip_hash, created_at desc);
create index if not exists form_submissions_contact_idx on form_submissions (ad_account_id, contact_key);
create index if not exists form_submissions_form_idx on form_submissions (form_id, created_at desc);

-- how an address came to be verified: operator attestation with its batch, a
-- confirmed double opt-in, or an inbound reply. verified_at stays the fact the
-- gate reads; this says what the fact rests on.
alter table contact_addresses add column if not exists verified_source text;
alter table contact_addresses add column if not exists verified_by text;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_form_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'form.read', g.client, 'allow', 'migration:0023', now()
  from permission_grants g where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_form_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'form.write', g.client, 'allow', 'migration:0023', now()
  from permission_grants g where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_page_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'page.read', g.client, 'allow', 'migration:0023', now()
  from permission_grants g where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_page_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'page.write', g.client, 'allow', 'migration:0023', now()
  from permission_grants g where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;
