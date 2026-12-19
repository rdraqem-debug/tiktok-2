# Deploying a patch to the Raqeem TikTok box

This is the runbook for the person (or agent) who ships a patch to the running
system at `tiktok.rdraqeem.com`. Follow it top to bottom. Every command here was
run on this box and the output shapes are the ones you should expect.

If a step's output does not match what is written, stop and read the trap section
before continuing.

---

## 1. The box at a glance

| Thing | Where |
| --- | --- |
| App tree | `/opt/raqeem-tiktok` (not a git repo; backups are tarballs) |
| Compose file | `/opt/raqeem-tiktok/deploy/docker-compose.prod.yml` |
| Env file | `/opt/raqeem-tiktok/deploy/.env` (holds `POSTGRES_PASSWORD`, `SESSION_SECRET`, `MESSAGING_PUBLIC_URL`, CRM/WhatsApp keys) |
| Database | container `raqeem-tiktok-db-1`, user `raqeem`, db `raqeem_tiktok`, reachable at `172.16.4.2:5432` from other containers |
| Services | `raqeem-tiktok-api-1`, `raqeem-tiktok-web-1`, `raqeem-tiktok-worker-1`, plus db, redis, keycloak, vault |
| Public URL | `https://tiktok.rdraqeem.com`, nginx vhost `/etc/nginx/conf.d/tiktok.rdraqeem.com.conf` (a symlink to `deploy/nginx/tiktok.rdraqeem.com.conf`) |
| Gates | `scripts/migrate-gate.mjs`, `scripts/deploy-gate.mjs` |
| Backups | `/root/backups/` |
| Patch staging | `/root/patch*` (unpacked tarballs) |

There is no `pnpm` on the host. Everything that compiles runs inside the api image
or a container started from it.

### Ground rules

- Do not restart the worker for a normal release. `api` and `web` only, with
  `--no-deps`.
- Do not change `deploy/.env` or the compose file without explicit authorization.
  A config change is not a code change.
- Do not write to TikTok. Phase one is read-only on the platform side.
- Never set a password on `ops@raqeem.sa` and never mint a user.
- Audit rows are never deleted. A real redemption is never deleted either: it is
  released by a new event.
- Every release gets a fresh dump before anything is applied, and a rollback pair
  named in the report.

---

## 2. What a patch must look like

A patch arrives as a tarball of files laid out at their real paths under the tree,
for example:

```
apps/api/src/platforms/connections.service.ts
apps/web/components/connection-actions.tsx
packages/db/drizzle/0025_audience_export_fk_set_null.sql
packages/db/drizzle/_journal.json
packages/db/drizzle/meta/_journal.json
packages/shared/src/ids.ts
README.md
```

Two shapes exist and both are fine: a `patch -p1` diff (`base/...` and
`release/...` paths, applied with `patch -p1`), or plain files copied over the
tree. A README must state the journal index and `when`, whether there is a
migration, and which files it touches.

**Never copy a patch blind.** Every recent tarball was wrong in some way: a stale
file that reverted a newer change, a missing `ids.ts`, only one of the two
journals, an `app.module.ts` that dropped a controller. Always diff first.

```bash
cd /root && mkdir -p patchX && tar xzf /root/patch-X.tar.gz -C patchX
cd patchX && find . -type f | sort

# for every file that already exists on live, read the diff before copying
for f in $(find apps packages -type f | sed 's|^\./||'); do
  if [ -f "/opt/raqeem-tiktok/$f" ]; then
    echo "----- $f -----"; diff -u "/opt/raqeem-tiktok/$f" "$f"
  else
    echo "----- $f (new) -----"
  fi
done
```

A shared file's diff must be additive. If the patch removes or rewrites a line
that is not its own, merge by hand and say so in the report.

---

## 3. Back up before touching anything

Two artifacts, always, named with the tag you are about to deploy:

```bash
TS=$(date +%Y%m%dT%H%M%S)

# 1. the database, custom format
docker exec raqeem-tiktok-db-1 pg_dump -U raqeem -d raqeem_tiktok -Fc -f /tmp/pre.dump
docker cp raqeem-tiktok-db-1:/tmp/pre.dump /root/backups/pre-<tag>-live-$TS.dump
docker exec raqeem-tiktok-db-1 rm -f /tmp/pre.dump
sha256sum /root/backups/pre-<tag>-live-$TS.dump

# 2. the source you are about to overwrite (scoped to the directories in the patch)
cd /opt/raqeem-tiktok
tar czf /root/backups/pre-<tag>-src-$TS.tar.gz apps/api/src apps/web/app apps/web/components apps/web/lib packages/db/drizzle packages/shared/src
```

Do not tar the whole tree: it carries built output and takes minutes and gigabytes.
Record the dump path and sha256 in the release report.

---

## 4. The two journal files

`packages/db/drizzle/_journal.json` and `packages/db/drizzle/meta/_journal.json`
must be **byte-identical**. Drizzle reads one; the gate compares both.

```bash
md5sum packages/db/drizzle/_journal.json packages/db/drizzle/meta/_journal.json
# two identical hashes
node -e 'const d=require("/opt/raqeem-tiktok/packages/db/drizzle/_journal.json");
console.log(d.entries.length, JSON.stringify(d.entries.slice(-1)[0]))'
```

Rules:

- The new entry's `idx` is the previous `idx + 1`, and its `when` must be
  **strictly greater** than the newest applied row's `created_at` (see trap 1).
- If the tarball carries only `meta/_journal.json`, append the same entry to the
  main journal by hand and normalise formatting so the two files match byte for
  byte (including a trailing newline):

```bash
node -e '
const fs=require("fs");
const p="/opt/raqeem-tiktok/packages/db/drizzle/_journal.json";
const d=JSON.parse(fs.readFileSync(p,"utf8"));
if (!d.entries.some(e=>e.tag==="<tag>")) {
  d.entries.push({idx:<N>,version:"7",when:<WHEN>,tag:"<tag>",breakpoints:true});
  fs.writeFileSync(p, JSON.stringify(d,null,2)+"\n");
}'
```

- If the tarball carries both files, check that the entries it carries for the
  existing indexes match live exactly before copying either:

```bash
node -e '
const a=require("/opt/raqeem-tiktok/packages/db/drizzle/_journal.json");
const b=require("/root/patchX/packages/db/drizzle/_journal.json");
console.log("live",a.entries.length,"patch",b.entries.length,
  "prefix preserved:", JSON.stringify(a.entries)===JSON.stringify(b.entries.slice(0,a.entries.length)));'
```

Never renumber an existing index. Index 27 is `0024_platforms_and_dashboard`
whatever the file is called.

---

## 5. The `ids.ts` rule

`packages/shared/src/ids.ts` holds a `Set` and a union type of every id prefix
(`cr`, `aud`, `ecf`, `pcn`, `chk`, `aex`, …). `newId()` throws
`Unknown id prefix: <x>` at runtime for anything missing.

```bash
grep -rho "newId('[a-z]*')" apps packages --include=*.ts | sort -u
```

Check every prefix the patch calls against live's file. A patch that uses a new
prefix and does not carry `ids.ts` will build fine and fail on the first write.
Add it in **both** places (the `Set` array and the union), then rebuild.

---

## 6. Rehearse on a clone

Never apply a migration to live before running it twice on a clone of tonight's
dump.

```bash
PW=$(grep -E '^POSTGRES_PASSWORD=' /opt/raqeem-tiktok/deploy/.env | cut -d= -f2- | tr -d '"')
DB=raqeem-tiktok-db-1
CLONE="postgres://raqeem:$PW@172.16.4.2:5432/raqeem_r<tag>"
DUMP=/root/backups/pre-<tag>-live-<ts>.dump

docker exec -e PGPASSWORD="$PW" $DB psql -U raqeem -d postgres -c "drop database if exists raqeem_r<tag>"
docker exec -e PGPASSWORD="$PW" $DB psql -U raqeem -d postgres -c "create database raqeem_r<tag>"
docker exec -e PGPASSWORD="$PW" $DB psql -U raqeem -d raqeem_r<tag> -c "create extension if not exists timescaledb"
docker cp "$DUMP" $DB:/tmp/pre.dump
docker exec -e PGPASSWORD="$PW" $DB pg_restore -U raqeem -d raqeem_r<tag> --no-owner --no-privileges /tmp/pre.dump

node /opt/raqeem-tiktok/scripts/migrate-gate.mjs pre --database-url "$CLONE"

cd /opt/raqeem-tiktok/deploy
docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e DATABASE_URL="$CLONE" api node packages/db/dist/migrate.js
docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e DATABASE_URL="$CLONE" api node packages/db/dist/migrate.js   # second run: no change

node /opt/raqeem-tiktok/scripts/migrate-gate.mjs post --database-url "$CLONE" \
  --applied-before <rows-before> --expect <pending-count>

docker exec -e PGPASSWORD="$PW" $DB psql -U raqeem -d postgres -c "drop database raqeem_r<tag>"
```

Green looks like:

```
PRE OK: 1 pending, all newer than the newest applied entry
migrations applied
POST OK: 27 -> 28 rows, 1 hashes matched, 4 tables, 0 columns, 2 indexes present
```

The second migrator run prints `migrations applied` again and changes nothing;
that is the idempotence check. Then inspect the objects the patch claims:
`to_regclass('…')`, `\d table`, `pg_get_constraintdef`.

The rehearsal uses the **new** image, so build before rehearsing when the
migration ships in the same commit as the code.

---

## 7. Apply to live

```bash
cd /opt/raqeem-tiktok/deploy
PW=$(grep -E '^POSTGRES_PASSWORD=' .env | cut -d= -f2- | tr -d '"')
LIVE="postgres://raqeem:$PW@172.16.4.2:5432/raqeem_tiktok"

BEFORE=$(docker exec -e PGPASSWORD="$PW" raqeem-tiktok-db-1 psql -U raqeem -d raqeem_tiktok \
  -tAc "select count(*) from drizzle.__drizzle_migrations")
node /opt/raqeem-tiktok/scripts/migrate-gate.mjs pre --database-url "$LIVE"

docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e DATABASE_URL="$LIVE" api node packages/db/dist/migrate.js

node /opt/raqeem-tiktok/scripts/migrate-gate.mjs post --database-url "$LIVE" \
  --applied-before "$BEFORE" --expect 1
```

What the gate lines mean:

- `PRE OK: <n> pending, all newer than the newest applied entry` — the journal is
  valid and every pending entry will actually be applied. `nothing pending; the
  journal and the database agree` is also green.
- `POST OK: <a> -> <b> rows, <n> hashes matched, <t> tables, <c> columns, <i> indexes
  present` — the row count rose by exactly the pending count, each new row's hash
  is the sha256 of its own file, and every table/column/index the new files claim
  exists. A migration that only alters a constraint legitimately reports
  `0 tables, 0 columns, 0 indexes`.
- Any other output exits non-zero: the patch goes back to its builder.

A zero exit code from the migrator itself proves nothing (trap 1).

---

## 8. Build, tag, deploy

```bash
cd /opt/raqeem-tiktok/deploy
nohup docker compose -f docker-compose.prod.yml build api web > /root/build-<tag>.log 2>&1 &
# wait, then:
grep -E "Built|error TS|failed|ERROR" /root/build-<tag>.log | tail -4
```

Tag the images you are about to run, so the rollback target exists **before** the
deploy:

```bash
APIID=$(docker images --format '{{.ID}}' raqeem-tiktok-api:latest | cut -c1-12)
WEBID=$(docker images --format '{{.ID}}' raqeem-tiktok-web:latest | cut -c1-12)
docker tag raqeem-tiktok-api:latest "raqeem-tiktok-api:prerelease-<tag>-$APIID"
docker tag raqeem-tiktok-web:latest "raqeem-tiktok-web:prerelease-<tag>-$WEBID"
```

Record the **previous** live pair as the rollback pair in the report, e.g.
"api <old-id> / web <old-id> (prerelease-<previous-tag>-)". The image ids from
the previous release's report are that pair; keep the chain in each report.

```bash
docker compose -f docker-compose.prod.yml up -d --no-deps api web
sleep 18
docker inspect raqeem-tiktok-api-1 --format '{{.Image}}' | cut -c8-19
docker inspect raqeem-tiktok-web-1 --format '{{.Image}}' | cut -c8-19
docker inspect raqeem-tiktok-worker-1 --format '{{.Image}}' | cut -c8-19   # must not change
node /opt/raqeem-tiktok/scripts/deploy-gate.mjs
docker logs --tail 3 raqeem-tiktok-api-1
```

`DEPLOY GATE OK: … identical to the repo copy, 4 required directives present,
nginx -t passed` is the expected line. The api log ends with
`raqeem api listening`.

---

## 9. Rollback

Migrations are forward-only; a code rollback does not undo them. If the schema
change is additive (the norm here) the old image still runs against the new
schema. Otherwise restore the dump.

```bash
docker tag raqeem-tiktok-api:prerelease-<previous-tag>-<old-api-id> raqeem-tiktok-api:latest
docker tag raqeem-tiktok-web:prerelease-<previous-tag>-<old-web-id> raqeem-tiktok-web:latest
cd /opt/raqeem-tiktok/deploy
docker compose -f docker-compose.prod.yml up -d --no-deps api web
node /opt/raqeem-tiktok/scripts/deploy-gate.mjs
```

Never roll back by deleting audit rows or by removing a migration row.

---

## 10. Smoke: URLs, codes, and what a pass looks like

Signed out, from the host:

```bash
for p in /login /api/health/live /dashboard /connections /coupons /forms /templates /audiences/exports; do
  printf "%-22s %s\n" "$p" "$(curl -s -o /dev/null -w '%{http_code}' https://tiktok.rdraqeem.com$p)"
done
```

Expected: `/login` 200, `/api/health/live` 200, every `(app)` page 307 (redirect
to login). A 200 on an app page while signed out means auth broke. A 404 on
`/p/<missing-slug>` is correct; a 200 there means the public pages route fell
through.

Signed-in pass (cloud browser, vault login "Raqeem TikTok Demo" on rdraqeem.com,
email prefilled `demo@raqeem.sa`): open the pages the patch touches, read the
sentence the user would read, and take a screenshot. A page that renders the
login form means the session was lost, not that the page is empty.

Prove writes at the database, not from a 200:

```bash
q() { docker exec -e PGPASSWORD="$PW" raqeem-tiktok-db-1 psql -U raqeem -d raqeem_tiktok -c "$1"; }
q "select count(*) from <table> where <the row you just wrote>"
```

Report the exact user-visible sentence for each refusal code, and the exact object
counts.

---

## 11. Cleanup of QA data

Anything the smoke created is deleted before the report, and the counts are in the
report. Delete only what you created; never a real row.

- Rows guarded by an append-only trigger (`coupon_events`, `coupon_redemptions`):
  disabling the trigger inside a single transaction is allowed for QA rows created
  in the same window. Re-enable in the same transaction and verify afterwards:

```sql
begin;
alter table coupon_events disable trigger coupon_events_no_change;
alter table coupon_redemptions disable trigger coupon_redemptions_no_change;
delete from coupon_events where …;
delete from coupon_redemptions where …;
alter table coupon_events enable trigger coupon_events_no_change;
alter table coupon_redemptions enable trigger coupon_redemptions_no_change;
commit;
```

- A real redemption is never deleted. It is released with a new event.
- Check the foreign keys first. `audience_exports.connection_id` is
  `on delete set null`; if an export points at a connection you are about to
  delete, say so in the report before deleting anything.
- Audit rows stay. The trail is the product.

---

## 12. Three traps

**Trap 1 — a journal entry whose `when` is not greater than the newest applied row
is skipped in silence, and the migrator still exits 0.**
Symptom: `migrations applied`, no error, and the table the patch promised does not
exist. Cause: drizzle only applies an entry whose `when` is strictly greater than
`max(created_at)` in `drizzle.__drizzle_migrations`. Fix: check the numbers before
you migrate (`select max(created_at) from drizzle.__drizzle_migrations`) and run
`migrate-gate.mjs pre`, which fails loudly on it. Never trust the migrator's exit
code; run `migrate-gate.mjs post` and read the row count and the objects.

**Trap 2 — the tarball arrives without the main journal or without `ids.ts`.**
Symptom: either the migration never lands (only `meta/_journal.json` was carried,
and drizzle read the other file), or the build is clean and the first write dies
with `Unknown id prefix: <x>`. Fix: always diff the file list against what the
README claims, always check both journals by md5, and always grep the patch for
`newId('…')` prefixes before building. Both have happened more than once; assume
they will again.

**Trap 3 — `DELETE` with `content-type: application/json` and an empty body
answers 400 `validation_failed` ("Body cannot be empty when content-type is set to
'application/json'").**
Symptom: a disconnect or delete endpoint that works from the screen fails from
curl, or the reverse. Cause: the global body check runs before the route. Fix:
send no body and no content-type for a `DELETE` (`curl -X DELETE -H "Cookie: …" URL`),
or send `{}` if you must set the header. The web buttons already send neither.

---

## 13. Report template

Every release report carries: the migration numbers (rows before → after, newest
`created_at`, the gate's pre and post lines), the rehearsal result on the clone,
the image ids with their `prerelease-` tags, the rollback pair, the gate output,
the exact sentences the smoke produced, the screenshots, the cleanup counts, and
any mismatch with the patch's own README stated plainly.
