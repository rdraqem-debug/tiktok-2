-- Coupons v2: ticketing, cancellation and the append-only event log.
--
-- The owner's rule, which this file encodes: a use returns to the coupon only
-- when the booking is cancelled BEFORE it is ticketed. After ticketing the use
-- stays spent. The redemption ledger cannot be edited (its trigger refuses any
-- update or delete), so a release is a new event, never an edit: usage is the
-- redemptions that no 'released' event names.
--
-- Safe to run twice: every statement is guarded.

-- 1. A booking's life: confirmed, ticketed, maybe cancelled ------------------
alter table bookings add column if not exists ticketed_at timestamptz;
alter table bookings add column if not exists cancelled_at timestamptz;
alter table bookings add column if not exists cancellation_reason text;

-- 2. The event log: one row per thing that happened to a coupon -------------
create table if not exists coupon_events (
  id text primary key,
  ad_account_id text not null references ad_accounts(id) on delete cascade,
  coupon_id text not null references coupons(id) on delete cascade,
  redemption_id text references coupon_redemptions(id) on delete restrict,
  booking_id text references bookings(id) on delete restrict,
  type text not null check (type in ('redeemed', 'released', 'kept_spent', 'reconciled')),
  reason text not null,
  actor text not null,
  request_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists coupon_events_coupon_time_idx on coupon_events (coupon_id, created_at desc);
create index if not exists coupon_events_redemption_idx on coupon_events (redemption_id);
create index if not exists coupon_events_account_time_idx on coupon_events (ad_account_id, created_at desc);

-- A log that can be rewritten is not a log.
create or replace function coupon_events_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'coupon_events is append-only: % is refused', tg_op;
end;
$$;

drop trigger if exists coupon_events_no_change on coupon_events;
create trigger coupon_events_no_change
  before update or delete on coupon_events
  for each row execute function coupon_events_append_only();

-- 3. Give the redemptions that predate this file their opening event, so the
--    log is complete from the first redemption and not from today.
insert into coupon_events (
  id, ad_account_id, coupon_id, redemption_id, booking_id, type, reason, actor, metadata, created_at
)
select
  'cev_backfill_' || r.id, r.ad_account_id, r.coupon_id, r.id, r.booking_id,
  'redeemed', 'استُخدم قبل وجود سجل الأحداث', r.redeemed_by,
  jsonb_build_object('backfilled', true), r.redeemed_at
from coupon_redemptions r
where not exists (
  select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'redeemed'
);

-- 4. The counter on the coupon is a cache of the ledger. Bring it in line with
--    what is actually spent (released redemptions are not spent).
update coupons c
set redemptions = (
      select count(*)::int
      from coupon_redemptions r
      where r.coupon_id = c.id
        and not exists (
          select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'released'
        )
    ),
    updated_at = now();

-- 5. Seeded demo coupons have no place on a screen that is supposed to show
--    real coupons. Only the four rows the seed created are removed, only while
--    nothing points at them: no redemption, no event.
delete from coupons c
where c.id in ('cpn_1', 'cpn_2', 'cpn_3', 'cpn_4')
  and c.created_by is null
  and not exists (select 1 from coupon_redemptions r where r.coupon_id = c.id)
  and not exists (select 1 from coupon_events e where e.coupon_id = c.id);
