-- ATT + TRK: a booking carries the campaign that produced it, and our own pages
-- and servers can report events into a first-party store.
--
-- bookings is deliberately outside the drizzle schema (created by migration and
-- read with raw SQL by the coupon engine). These four columns are added the same
-- way, nullable, so an unresolvable booking stays null instead of being guessed.
-- Additive and idempotent.

alter table bookings add column if not exists attribution_id text;
alter table bookings add column if not exists campaign_id text;
alter table bookings add column if not exists ad_group_id text;
alter table bookings add column if not exists ad_id text;

create index if not exists bookings_campaign_idx on bookings (campaign_id);
create index if not exists bookings_attribution_idx on bookings (attribution_id);

create table if not exists tracking_sites (
  id text primary key,
  ad_account_id text not null,
  name text not null,
  public_key text not null,
  allowed_origins jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  disabled_at timestamptz
);

create unique index if not exists tracking_sites_key_key on tracking_sites (public_key);
create index if not exists tracking_sites_account_idx on tracking_sites (ad_account_id);

create table if not exists tracking_events (
  id text primary key,
  ad_account_id text not null,
  site_id text,
  event_name text not null,
  event_id text,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  source text not null default 'browser',
  identifiers jsonb not null default '{}'::jsonb,
  url text,
  referrer text,
  user_agent text,
  ip_hash text,
  matched_contact_key text,
  matched_customer_id text,
  matched_campaign_id text,
  matched_ad_group_id text,
  matched_ad_id text,
  match_note text,
  forward_status text not null default 'not_connected',
  forward_attempts text not null default '0',
  forward_error text,
  forwarded_at timestamptz
);

create unique index if not exists tracking_events_idempotency_key on tracking_events (ad_account_id, event_id);
create index if not exists tracking_events_account_time_idx on tracking_events (ad_account_id, received_at);
create index if not exists tracking_events_name_idx on tracking_events (ad_account_id, event_name);
create index if not exists tracking_events_forward_idx on tracking_events (forward_status);
create index if not exists tracking_events_contact_idx on tracking_events (matched_contact_key);

-- The one-off backfill. Idempotent: only rows whose attribution_id is still null,
-- resolved through the last-touch attribution of the contact whose phone digits
-- equal customer_ref. Anything unresolved stays null on purpose.
with resolved as (
  select b.id as booking_id,
         a.id as attribution_id,
         a.campaign_id,
         a.ad_group_id,
         a.ad_id
    from bookings b
    join lateral (
      select id, campaign_id, ad_group_id, ad_id
        from inbox_lead_attribution x
       where x.ad_account_id = b.ad_account_id
         and x.contact_key = regexp_replace(b.customer_ref, '[^0-9]', '', 'g')
       order by x.captured_at desc, x.id desc
       limit 1
    ) a on true
   where b.attribution_id is null
)
update bookings b
   set attribution_id = r.attribution_id,
       campaign_id = r.campaign_id,
       ad_group_id = r.ad_group_id,
       ad_id = r.ad_id
  from resolved r
 where b.id = r.booking_id;

-- Tracking is a new pair of actions, granted to whoever already reads the
-- account, so nobody's rights widen. Removable with:
-- delete from permission_grants where action in ('tracking.read','tracking.write');
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_tracking_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'tracking.read', g.client, 'allow', 'migration:0018', now()
from permission_grants g
where g.action = 'account.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_tracking_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'tracking.write', g.client, 'allow', 'migration:0018', now()
from permission_grants g
where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;
