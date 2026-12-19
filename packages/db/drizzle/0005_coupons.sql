-- Coupons: rules on the coupon, an append-only redemption ledger, and the
-- bookings a coupon is redeemed against.
--
-- The shape follows two projects we studied and copies neither: pretix vouchers
-- give the redemption budget (max_usages, redeemed, valid_until, price_mode) and
-- Vendure promotions split conditions from the action they unlock. The tables,
-- the locking and the ledger are ours.
--
-- Safe to run twice: every statement is guarded.

-- 1. The conditions a coupon carries, on the coupon row itself ----------------
alter table coupons add column if not exists market text;
alter table coupons add column if not exists per_customer_limit integer;
alter table coupons add column if not exists free_item_name text;
alter table coupons add column if not exists customer_ref text;
alter table coupons add column if not exists created_by text;
alter table coupons add column if not exists updated_at timestamptz not null default now();

alter table coupons drop constraint if exists coupons_kind_check;
alter table coupons add constraint coupons_kind_check check (kind in ('percent', 'fixed', 'free_item'));

alter table coupons drop constraint if exists coupons_value_check;
alter table coupons add constraint coupons_value_check check (value > 0);

alter table coupons drop constraint if exists coupons_max_uses_check;
alter table coupons add constraint coupons_max_uses_check check (max_redemptions is null or max_redemptions > 0);

alter table coupons drop constraint if exists coupons_per_customer_check;
alter table coupons add constraint coupons_per_customer_check
  check (per_customer_limit is null or per_customer_limit > 0);

alter table coupons drop constraint if exists coupons_window_check;
alter table coupons add constraint coupons_window_check
  check (starts_at is null or ends_at is null or starts_at < ends_at);

-- 2. What a coupon is applied to ---------------------------------------------
create table if not exists bookings (
  id text primary key,
  ad_account_id text not null references ad_accounts(id) on delete cascade,
  reference text not null,
  customer_ref text not null,
  market text not null,
  currency text not null default 'SAR',
  subtotal numeric(12, 2) not null check (subtotal > 0),
  discount_total numeric(12, 2) not null default 0 check (discount_total >= 0),
  total numeric(12, 2) not null check (total >= 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  created_by text,
  created_at timestamptz not null default now()
);

create unique index if not exists bookings_account_reference_key on bookings (ad_account_id, reference);
create index if not exists bookings_account_created_idx on bookings (ad_account_id, created_at desc);

-- 3. The ledger: one row per redemption, written once ------------------------
create table if not exists coupon_redemptions (
  id text primary key,
  coupon_id text not null references coupons(id) on delete cascade,
  ad_account_id text not null references ad_accounts(id) on delete cascade,
  booking_id text not null references bookings(id) on delete restrict,
  customer_ref text not null,
  currency text not null,
  subtotal numeric(12, 2) not null check (subtotal > 0),
  discount numeric(12, 2) not null check (discount >= 0),
  total_after numeric(12, 2) not null check (total_after >= 0),
  redeemed_by text not null,
  redeemed_at timestamptz not null default now(),
  request_id text,
  constraint coupon_redemptions_discount_cap check (discount <= subtotal)
);

-- One booking can carry a given coupon once. This is the database's own guard
-- behind the row locks in the redeem transaction.
create unique index if not exists coupon_redemptions_coupon_booking_key
  on coupon_redemptions (coupon_id, booking_id);
create index if not exists coupon_redemptions_coupon_time_idx
  on coupon_redemptions (coupon_id, redeemed_at desc);
create index if not exists coupon_redemptions_account_time_idx
  on coupon_redemptions (ad_account_id, redeemed_at desc);
create index if not exists coupon_redemptions_customer_idx
  on coupon_redemptions (coupon_id, customer_ref);

-- A ledger that can be edited is not a ledger.
create or replace function coupon_redemptions_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'coupon_redemptions is append-only: % is refused', tg_op;
end;
$$;

drop trigger if exists coupon_redemptions_no_change on coupon_redemptions;
create trigger coupon_redemptions_no_change
  before update or delete on coupon_redemptions
  for each row execute function coupon_redemptions_append_only();

-- 4. The counter on the coupon is a cache of the ledger, so bring it in line
--    with the truth. A coupon that claims 214 redemptions with an empty ledger
--    is exactly the kind of number this system exists to stop.
update coupons c
set redemptions = (
      select count(*)::int from coupon_redemptions r where r.coupon_id = c.id
    ),
    updated_at = now();
