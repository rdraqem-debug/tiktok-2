-- Reporting depth: one index the analytics queries actually use, and a record of
-- every exported file so a downloaded report can be traced back to who made it
-- and over which period.

create index if not exists metric_snapshots_report_idx
  on metric_snapshots (ad_account_id, entity_type, captured_at desc);

create table if not exists report_exports (
  id text primary key,
  ad_account_id text not null references ad_accounts (id) on delete cascade,
  format text not null,
  level text not null,
  range_from date not null,
  range_to date not null,
  sort text not null,
  dir text not null,
  row_count integer not null,
  byte_size integer not null,
  created_by text not null,
  created_at timestamptz not null default now()
);

create index if not exists report_exports_account_idx
  on report_exports (ad_account_id, created_at desc);
