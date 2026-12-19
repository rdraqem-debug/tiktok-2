# Bookkeeping repair: reviewed runbook

Status: EXECUTED ON LIVE 2026-12-18 22:00-22:05 UTC. Rehearsed on a clone first, then applied in the authorised window.

Outcome: 7 rows inserted (ids 5..11), total 11, originals ids 1..4 byte-identical, migrator no-op on a repaired clone, then 0010 applied through the migrator (row 12, hash cc8e10e4). Fresh pre-window dump: /root/backups/pre-0010-live-20261218T220043.dump (sha256 f39b67813557d371ef7c9e5794c81c1095af0f14d65c96db6fe9f8052f4f3729). Repair output: /root/repair-run-20261218T220054.out. Rollback target: ids 5..11.

## What this fixes, and what it does not

Live `drizzle.__drizzle_migrations` holds 4 rows while the reviewed chain has 11. The repair adds the 7 missing rows so `pnpm migrate` stops at the right place. It does not alter the schema, does not re-run any migration, and does not touch `policy_rules`, `coupons` or `metric_snapshots`.

The chain contains exactly two data effects: the `policy_rules` seed in `0004_creatives_policy` (`on conflict (code) do nothing`; live content identical to a fresh migration) and the coupon cache reconcile in `0005_coupons` (`update coupons set redemptions = ..., updated_at = now()`), which must never run again on live. The bookkeeping rows are what prevent that; after the repair the migrator is a no-op (rehearsed).

## Preflight (all must pass, in this order)

1. Freeze writes to the migration path: no `docker compose build`, no `pnpm migrate`, no other repair. The repair also takes `lock table drizzle.__drizzle_migrations in share row exclusive mode`, so a second operator or a migrator cannot interleave.
2. Journal and migration bytes match the reviewed manifest: `cd packages/db/drizzle && sha256sum -c /root/chain.sha256`, and compare both journals with `/root/backups/migration-chain-manifest-*.md`. Any mismatch stops the run.
3. Schema shape: `drizzle.__drizzle_migrations` has `id`, `hash`, `created_at`. Any drift stops the run (assertion inside the repair).
4. Every existing bookkeeping row must match a reviewed `(hash, created_at)` pair. An unknown row, a same-timestamp/different-hash row, or more rows than the chain stops the run before anything is written.
5. Fresh verified backup: `pg_dump -Fc` into `/root/backups/`, record its sha256, restore it into a scratch database, confirm row counts for `metric_snapshots`, `coupons`, `policy_rules`, `drizzle.__drizzle_migrations`, then drop the scratch database.

## Execute

```
docker exec -i raqeem-tiktok-db-1 psql -U raqeem -d raqeem_tiktok -f - < /root/repair-insert-v3.sql \
  | tee /root/repair-run-$(date +%Y%m%dT%H%M%S).out
```

One transaction. It prints the inserted ids with `RETURNING id, hash, created_at`, then the total. Keep that output file: those ids are the rollback target.

Expected on a 4-row table: 7 rows inserted (ids 5..11), total 11, `COMMIT`.

## Verify

1. The four original rows are unchanged: ids 1..4, hashes `048503da...`, `de0981d5...`, `2197710188...`, `1394cd68...`, timestamps `1797607331552`, `1797607333047`, `1797607948156`, `1797611400000`.
2. `pnpm migrate` reports nothing to apply; `coupons` count and `max(updated_at)` unchanged; `policy_rules` content md5 stays `251a7607ab8dc4f5c16f8d318b6341ef`.
3. App smoke: `/analytics` and `/report` load; 30-day spend still 113,036.77 SAR for `acct_ksa_demo`.

## Rollback

```
docker exec -i raqeem-tiktok-db-1 psql -U raqeem -d raqeem_tiktok -v ids="5,6,7,8,9,10,11" -f - < /root/repair-rollback-v3.sql
```

Deletes only those ids and refuses, writing nothing, if any of them is missing. Afterwards the table is back to the four original rows.

## Rehearsal evidence (clone of live, 2026-12-18)

- insert: `INSERT 0 7`, ids 5..11 returned, total 11, originals byte-identical
- rerun: 0 rows inserted, still 11
- rollback by captured ids: 4 rows, diff against the pre-run snapshot clean; a rollback naming an absent id refuses and removes nothing
- aborts, each leaving 4 rows: tampered existing hash, an unexpected extra row, a renamed `hash` column, a changed migration file
- after the repair the real migrator is a no-op: coupon `updated_at` and policy content unchanged

## Interim importer guard

The populated-ad-group rejection lives in `apps/api/src/import/import.service.ts` and is present in `apps/api/dist/import/import.service.js`, so a normal rebuild keeps it. It must stay until the full ad-group importer ships.
