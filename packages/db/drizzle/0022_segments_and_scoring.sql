-- 0022: segments (materialised), and lead scoring as events plus a recomputed score.
--
-- Additive and idempotent. A segment is a definition with a hash and a member
-- list stamped with when it was computed; the send path reads members, never the
-- query. The score is a sum of named events with decay, each event a row with a
-- unique key so a replayed webhook cannot double count.

create table if not exists segments (
  id              text primary key,
  ad_account_id   text not null,
  name            text not null,
  description     text,
  definition      jsonb not null default '{"all":[]}'::jsonb,
  definition_hash text not null,
  member_count    int,
  computed_at     timestamptz,
  computed_by     text,
  last_error      text,
  archived_at     timestamptz,
  created_by      text not null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index if not exists segments_account_idx on segments (ad_account_id, archived_at);
-- definition_hash is the definition as it stands; computed_hash is the definition
-- the current members were computed from. They differ after an edit, which is
-- exactly when a campaign must refuse.
alter table segments add column if not exists computed_hash text;
-- membership_hash is a stamp over the member keys themselves. The definition hash
-- binds the filter; this binds the people. A recompute that lets a new contact in
-- moves this hash and leaves the definition hash alone.
alter table segments add column if not exists membership_hash text;

create table if not exists segment_members (
  segment_id  text not null references segments(id) on delete cascade,
  contact_key text not null,
  matched     jsonb not null default '[]'::jsonb,
  score       int,
  computed_at timestamptz not null default now(),
  primary key (segment_id, contact_key)
);
create index if not exists segment_members_contact_idx on segment_members (contact_key);

create table if not exists lead_score_rules (
  id             text primary key,
  ad_account_id  text not null,
  code           text not null,
  label_ar       text not null,
  points         int not null,
  window_days    int not null default 90,
  cap_per_window int,
  active         boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (ad_account_id, code)
);

create table if not exists lead_score_events (
  id           text primary key,
  ad_account_id text not null,
  contact_key  text not null,
  rule_code    text not null,
  points       int not null,
  source_kind  text not null,
  source_id    text,
  occurred_at  timestamptz not null,
  counted      boolean not null default true,
  reason       text,
  created_at   timestamptz not null default now(),
  unique (ad_account_id, contact_key, rule_code, source_kind, source_id)
);
-- an event that did not count keeps its row and its reason: "not scored yet" and
-- "scored nothing" must not look the same to an operator
alter table lead_score_events add column if not exists counted boolean not null default true;
alter table lead_score_events add column if not exists reason text;
create index if not exists lead_score_events_contact_idx on lead_score_events (ad_account_id, contact_key, occurred_at desc);

create table if not exists lead_scores (
  ad_account_id text not null,
  contact_key   text not null,
  score         int not null,
  band          text not null,
  contributors  jsonb not null default '[]'::jsonb,
  computed_at   timestamptz not null default now(),
  primary key (ad_account_id, contact_key)
);

-- the seeded rules, one row each, so an operator can see and tune every point
insert into lead_score_rules (id, ad_account_id, code, label_ar, points, window_days, cap_per_window)
values
  ('lsr_inbound_reply','acct_ksa_demo','inbound_reply','ردّ على الرسائل',10,90,1),
  ('lsr_inbound_repeat','acct_ksa_demo','inbound_repeat','متابعة بعد الرد',5,30,3),
  ('lsr_quote_requested','acct_ksa_demo','quote_requested','طلب عرض سعر',20,90,1),
  ('lsr_form_submitted','acct_ksa_demo','form_submitted','نموذج أو صفحة هبوط',15,90,1),
  ('lsr_booking_created','acct_ksa_demo','booking_created','حجز',30,365,1),
  ('lsr_booking_repeat','acct_ksa_demo','booking_repeat','حجز ثانٍ',15,365,3),
  ('lsr_ad_click','acct_ksa_demo','ad_click','ضغطة إعلان مطابقة',5,30,1),
  ('lsr_email_click','acct_ksa_demo','email_click','نقر في بريد',3,30,1),
  ('lsr_email_open','acct_ksa_demo','email_open','فتح بريد',1,30,1),
  ('lsr_stage_lost','acct_ksa_demo','stage_lost','مرحلة مفقود في الـCRM',-25,3650,1),
  ('lsr_opted_out','acct_ksa_demo','opted_out','طلب إيقاف',-40,3650,1)
on conflict (ad_account_id, code) do nothing;

-- the four actions this phase needs, in the allowlist and granted the way 0019
-- and 0021 granted theirs
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_segment_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'segment.read', g.client, 'allow', 'migration:0022', now()
  from permission_grants g
 where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_segment_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'segment.write', g.client, 'allow', 'migration:0022', now()
  from permission_grants g
 where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_score_read_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'score.read', g.client, 'allow', 'migration:0022', now()
  from permission_grants g
 where g.action = 'campaign.read' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

insert into permission_grants (id, subject, ad_account, action, client, effect, created_by, created_at)
select 'grant_score_write_' || md5(g.subject || g.ad_account || g.client), g.subject, g.ad_account, 'score.write', g.client, 'allow', 'migration:0022', now()
  from permission_grants g
 where g.action = 'campaign.write' and g.effect = 'allow' and g.revoked_at is null
on conflict do nothing;

-- the campaign audience can now be a segment; nothing to alter, the audience
-- jsonb already carries {kind:'segment', segmentId, definitionHash}.
