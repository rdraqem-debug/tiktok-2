-- 0024: platform connections, retargeting exports, and the dashboard's own tables.
--
-- A connection is connected only after a real read call succeeded against the
-- platform; the check that proved it is stored. Tokens live in the vault and only
-- the path and a ciphertext hash are here.

create table if not exists platform_connections (
  id                    text primary key,
  ad_account_id         text not null,
  platform              text not null check (platform in ('tiktok','meta','google','snap','mock')),
  external_account_id   text,
  display_name          text,
  status                text not null default 'unconfigured',
  capability_write      boolean not null default false,
  capability_read       boolean not null default false,
  scopes                jsonb not null default '[]'::jsonb,
  vault_path            text,
  key_version           text,
  ciphertext_hash       text,
  token_expires_at      timestamptz,
  last_verified_at      timestamptz,
  last_error            text,
  created_by            text not null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (ad_account_id, platform)
);

create table if not exists connection_checks (
  id            text primary key,
  connection_id text not null references platform_connections(id) on delete cascade,
  checked_at    timestamptz not null default now(),
  ok            boolean not null,
  probe         text not null,
  http_status   integer,
  code          text,
  message_ar    text,
  details       jsonb not null default '{}'::jsonb
);
create index if not exists connection_checks_conn_idx on connection_checks (connection_id, checked_at desc);

create table if not exists audience_exports (
  id                    text primary key,
  ad_account_id         text not null,
  segment_id            text not null,
  platform              text not null,
  connection_id         text references platform_connections(id),
  status                text not null default 'draft',
  member_count          int not null default 0,
  included_count        int not null default 0,
  excluded_no_consent   int not null default 0,
  excluded_no_identifier int not null default 0,
  identifier_kind       text not null default 'phone_sha256',
  payload_sha256        text,
  platform_audience_id  text,
  refusal_code          text,
  refusal_reason        text,
  created_by            text not null,
  created_at            timestamptz not null default now(),
  sent_at               timestamptz
);
create index if not exists audience_exports_account_idx on audience_exports (ad_account_id, created_at desc);

create table if not exists audience_export_members (
  export_id        text not null references audience_exports(id) on delete cascade,
  contact_key      text not null,
  hashed_identifier text,
  included         boolean not null,
  reason           text,
  primary key (export_id, contact_key)
);

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_' || a.action_name || '_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, a.action_name, g.client, 'allow', 'migration:0024', now()
  from permission_grants g
  cross join (values ('connection.read'), ('audience.export'), ('dashboard.read')) as a(action_name)
 where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_connection_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'connection.write', g.client, 'allow', 'migration:0024', now()
  from permission_grants g
 where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;
