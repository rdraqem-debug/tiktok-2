-- Audiences now carry their own definition and say where each row came from.
--
-- Two corrections matter here:
--
--   * No row is marked as synced unless a sync actually produced it. Nothing on
--     this system has ever pulled audiences from TikTok, so the rows that exist
--     are seeded demo data or, at worst, of unknown lineage. They are labelled
--     that way and stay read-only; a later, verified sync is what will create
--     'synced' rows.
--   * A size is a measurement, not a default. `size` becomes nullable so a
--     definition that nobody measured has no number at all, instead of showing
--     a zero that looks like a measured zero.
--
-- Every statement is ordered and re-runnable: the four columns use
-- `if not exists`, the two alters are idempotent, the two updates are
-- idempotent, and the check constraint is added inside a guard.

alter table audiences
  add column if not exists origin text not null default 'local';

alter table audiences
  add column if not exists definition jsonb not null default '{}'::jsonb;

alter table audiences
  add column if not exists excluded boolean not null default false;

alter table audiences
  add column if not exists updated_at timestamptz not null default now();

alter table audiences alter column size drop default;
alter table audiences alter column size drop not null;

-- Verified provenance only, row by row: these six ids are the ones seed.ts writes
-- for the demo account. Everything else predates this migration and has no
-- verifiable source, so it is recorded as unknown legacy rather than guessed
-- into a sync that never ran.
update audiences
   set origin = 'demo_seed'
 where ad_account_id = 'acct_ksa_demo'
   and id in ('aud_1', 'aud_2', 'aud_3', 'aud_4', 'aud_5', 'aud_6');

update audiences set origin = 'unknown_legacy' where origin = 'local';

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'audiences_origin_check'
  ) then
    alter table audiences
      add constraint audiences_origin_check
      check (origin in ('local', 'demo_seed', 'unknown_legacy', 'synced'));
  end if;
end $$;
