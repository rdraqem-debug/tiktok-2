-- One row per campaign, day and metric, whatever grain the writers used.
--
-- metric_snapshots can now hold a campaign-level row and ad-group-level rows for
-- the same day. Summing the table directly would count that money twice. This
-- view applies the precedence rule once, in the database, so every reader -
-- the legacy report pages, the agent tools, the rules evaluator and the
-- analytics service - sees the same numbers:
--
--   * for each (account, campaign, day, metric) a campaign row wins;
--   * otherwise the campaign's ad-group rows are summed;
--   * `source` says which of the two answered;
--   * `partial` is true when ad-group rows answered but do not cover every ad
--     group the campaign has, so a ratio built on them is not like-for-like.
--
-- Days are UTC calendar days, which is how the seed, the importer and the
-- existing readers already bucket them.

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
         m.value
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
         when a.has_campaign then false
         else coalesce(a.groups_seen < e.groups_expected, false)
       end as partial
from agg a
left join expected e on e.campaign_id = a.campaign_id;
