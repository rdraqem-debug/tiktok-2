-- Which grain an import file landed at, and what it added.
--
-- One file is one grain: a campaign export or an ad-group export, never both.
-- The history has to say which, because a re-import of the same file has to
-- replace the same grain, and because the report explains where a number came
-- from. Additive and idempotent: existing rows are campaign files by definition.
alter table import_batches add column if not exists grain text not null default 'campaign';

-- How many ad groups this file brought into existence, so the history can say
-- what a file added beyond its metric rows.
alter table import_batches add column if not exists ad_groups_touched integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'import_batches_grain_check') then
    alter table import_batches
      add constraint import_batches_grain_check check (grain in ('campaign', 'ad_group'));
  end if;
end $$;

-- The shared grain view gains the same rule: a campaign row that an ad-group
-- import summed from part of its groups is partial, so ratios built on it are
-- withheld just as they are when only group rows answer a day.
create or replace view metric_daily_grain as
with base as (
  select m.ad_account_id,
         case
           when m.entity_type = 'ad_group' then coalesce(g.campaign_id, m.entity_id)
           else m.entity_id
         end as campaign_id,
         (m.captured_at at time zone 'UTC')::date as day,
         m.metric,
         m.entity_type,
         m.entity_id,
         m.value,
         (m.entity_type = 'campaign' and coalesce(m.dimensions->>'grain', 'campaign') = 'ad_group') as campaign_from_groups
  from metric_snapshots m
  left join ad_groups g on g.id = m.entity_id
  where m.entity_type in ('campaign', 'ad_group')
),
expected as (
  select campaign_id, count(*)::int as groups_expected
  from ad_groups
  group by 1
),
agg as (
  select b.ad_account_id,
         b.campaign_id,
         b.day,
         b.metric,
         sum(case when b.entity_type = 'campaign' then b.value else 0 end) as campaign_value,
         sum(case when b.entity_type = 'ad_group' then b.value else 0 end) as group_value,
         bool_or(b.entity_type = 'campaign') as has_campaign,
         bool_or(b.campaign_from_groups) as campaign_from_groups,
         count(distinct b.entity_id) filter (where b.entity_type = 'ad_group') as groups_seen
  from base b
  group by 1, 2, 3, 4
)
select a.ad_account_id,
       a.campaign_id,
       a.day,
       a.metric,
       case when a.has_campaign then a.campaign_value else a.group_value end as value,
       case when a.has_campaign then 'campaign' else 'ad_group' end as source,
       case
         when a.has_campaign then
           a.campaign_from_groups and coalesce(a.groups_seen < e.groups_expected, false)
         else coalesce(a.groups_seen < e.groups_expected, false)
       end as partial
from agg a
left join expected e on e.campaign_id = a.campaign_id;
