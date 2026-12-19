-- The portal builds campaigns itself now, so a campaign row carries the fields a
-- media buyer actually sets, plus who wrote it and when. Every statement is
-- additive and idempotent: running this twice changes nothing the second time.
alter table campaigns add column if not exists starts_at timestamptz;
alter table campaigns add column if not exists ends_at timestamptz;
alter table campaigns add column if not exists destination_url text;
alter table campaigns add column if not exists created_by text;
alter table campaigns add column if not exists updated_by text;
alter table campaigns add column if not exists created_at timestamptz not null default now();
alter table campaigns add column if not exists updated_at timestamptz not null default now();

alter table ad_groups add column if not exists created_by text;
alter table ad_groups add column if not exists updated_by text;
alter table ad_groups add column if not exists created_at timestamptz not null default now();
alter table ad_groups add column if not exists updated_at timestamptz not null default now();

alter table ads add column if not exists created_by text;
alter table ads add column if not exists updated_by text;
alter table ads add column if not exists created_at timestamptz not null default now();
alter table ads add column if not exists updated_at timestamptz not null default now();
