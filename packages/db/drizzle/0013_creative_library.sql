-- The creative library: one row per file a buyer keeps, so the same image or
-- video goes into a second ad without being uploaded again. Additive and
-- idempotent: the table, the column and the backfill all check before they act.
create table if not exists creative_assets (
  id text primary key,
  ad_account_id text not null references ad_accounts(id) on delete cascade,
  name text not null,
  kind text not null default 'image',
  mime text,
  byte_size integer,
  width integer,
  height integer,
  url text,
  data_url text,
  source text not null default 'upload',
  created_by text,
  created_at timestamptz not null default now(),
  archived_at timestamptz
);

create index if not exists creative_assets_account_idx on creative_assets (ad_account_id, created_at);

-- An ad that took its creative from the library says which asset it used. The
-- bytes stay in ads.creative too, so every existing reader keeps working.
alter table ads add column if not exists creative_asset_id text;

-- Backfill: every creative already uploaded inside an ad becomes a library row
-- once, and the ad points at it. A second run inserts nothing and updates nothing.
insert into creative_assets (id, ad_account_id, name, kind, mime, data_url, source, created_by, created_at)
select 'ca_' || md5(a.id),
       a.ad_account_id,
       coalesce(nullif(a.creative -> 'upload' ->> 'name', ''), a.name),
       case when a.creative -> 'upload' ->> 'dataUrl' like 'data:video/%' then 'video' else 'image' end,
       substring(a.creative -> 'upload' ->> 'dataUrl' from '^data:([^;]+);'),
       a.creative -> 'upload' ->> 'dataUrl',
       'upload',
       a.created_by,
       coalesce(a.created_at, now())
from ads a
where a.creative -> 'upload' ->> 'dataUrl' is not null
  and not exists (select 1 from creative_assets c where c.id = 'ca_' || md5(a.id));

update ads a
set creative_asset_id = 'ca_' || md5(a.id)
where a.creative_asset_id is null
  and a.creative -> 'upload' ->> 'dataUrl' is not null
  and exists (select 1 from creative_assets c where c.id = 'ca_' || md5(a.id));
