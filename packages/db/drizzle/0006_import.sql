-- CSV imports: one row per uploaded file, and the rows we refused with the
-- reason. The imported numbers themselves land in campaigns and
-- metric_snapshots, the same tables the pages already read.

create table if not exists import_batches (
  id text primary key,
  ad_account_id text not null references ad_accounts(id) on delete cascade,
  filename text not null,
  source text not null default 'tiktok-ads-csv',
  rows_total integer not null default 0,
  rows_imported integer not null default 0,
  rows_rejected integer not null default 0,
  campaigns_touched integer not null default 0,
  currency text,
  columns jsonb not null default '{}'::jsonb,
  status text not null default 'applied' check (status in ('applied', 'failed')),
  created_by text,
  created_at timestamptz not null default now()
);

create index if not exists import_batches_account_time_idx on import_batches (ad_account_id, created_at desc);

create table if not exists import_row_errors (
  id text primary key,
  batch_id text not null references import_batches(id) on delete cascade,
  line_number integer not null,
  reason text not null,
  raw jsonb not null default '{}'::jsonb
);

create index if not exists import_row_errors_batch_idx on import_row_errors (batch_id, line_number);
