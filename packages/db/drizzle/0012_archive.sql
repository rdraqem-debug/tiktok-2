-- Archive, not delete: a row leaves the working lists but stays in the table.
-- The redemption ledger is append-only, so the rows it points at can only ever
-- be archived; this keeps one mechanism for all three instead of two.
alter table audiences add column if not exists archived_at timestamptz;
alter table coupons add column if not exists archived_at timestamptz;
alter table bookings add column if not exists archived_at timestamptz;

create index if not exists audiences_archived_idx on audiences (ad_account_id, archived_at);
create index if not exists coupons_archived_idx on coupons (ad_account_id, archived_at);
create index if not exists bookings_archived_idx on bookings (ad_account_id, archived_at);
