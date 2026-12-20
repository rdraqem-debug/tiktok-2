# ARCHITECTURE

Read this before you change anything. It is written for the next agent: it tells you where the pieces are, where the seams are, and which rules a patch must not break. Nothing here is history; if the code disagrees with this file, the code wins and you fix this file in the same commit.

---

## 1. The shape of the system

Four runtimes, one database, one rule that ties them together: **the API is the only thing that talks to a platform, and the only place a permission is checked.**

| piece | path | runs as |
| --- | --- | --- |
| web | `apps/web` | Next.js (app router), server components read through `lib/api.ts` |
| api | `apps/api` | NestJS, one process, `apps/api/src/main.ts` |
| worker | `apps/worker` | Node process with three processors, `apps/worker/src/main.ts` |
| db | PostgreSQL (+Timescale) | migrations in `packages/db/drizzle` |

The web app never calls the API host directly from the browser: the browser calls `/api/...` on its own origin, nginx proxies that to the API, and server components call the API over the compose network (`API_INTERNAL_URL`) forwarding the session cookie. Both paths end at the same NestJS routes.

---

## 2. Module map, as it actually is

### `apps/api/src`

| module | owns |
| --- | --- |
| `accounts/` | `GET /accounts/active` — the one resolver for which ad account the screens read |
| `authz/` | identity, `PermissionGuard`, `@RequirePermission`, grants controller |
| `auth/` | session login/logout (demo mode in the clone) |
| `platforms/` | connections, adapters, audience exports, dashboard — the TikTok surface |
| `tiktok/` | the API-side TikTok routes that are not connection-shaped |
| `reporting/` | provenance, report, analytics, coverage banner |
| `audit/` | append-only audit log (read + write API) |
| `change-requests/` | approvals: create, decide, policy on self-approval |
| `internal-actions/` | the executor side of approved actions |
| `vault/` | token encryption and the vault path/ciphertext hash a connection stores |
| `agents/` | agent registry, models, budgets |
| `journeys/`, `messages/`, `templates/`, `segments/`, `audiences/`, `forms/`, `pages/`, `tracking/`, `inbox/`, `email`+`sms` (channel campaigns), `import/`, `coupons/`, `creatives/`, `crm/`, `scoring/`, `library/`, `builder/`, `wallet/`, `whatsapp/` | one product area each: controller (routes + permission decorators) → service (SQL + audit) |
| `common/` | tokens, filters, error envelope (`{error:{code,message,details,requestId}}`) |

### `apps/worker/src/processors`

- `tiktok-sync.ts` — the read loop: `TikTokClient` → `metric_snapshots`, advances `sync_cursors`. Read-only by construction.
- `approval-executor.ts` — applies a change request once it is approved.
- `rules-evaluator.ts` — evaluates rules/alerts.

### `packages`

| package | what it is |
| --- | --- |
| `shared` | errors (`ValidationError`, `ConflictError`, `NotFoundError`, `ReadOnlyViolationError`), `PermissionEngine`, ids, logger, config, `vault-secrets` |
| `db` | Drizzle schema, `createDb`, `packages/db/src/migrate.ts`, the SQL migrations and their journal |
| `tiktok` | the Business API client: `TikTokClient` (`listAdvertisers`, `getAdvertiserInfo`, `listCampaigns`, `listAdGroups`, `listAds`, `getReport`, `listAllCampaigns`), rate limiter, typed errors, webhooks |
| `whatsapp`, `crm`, `rules`, `ai`, `agents`, `coupons`, `reporting` | one bounded capability each |

---

## 3. The adapter seam: adding the first real TikTok adapter

Everything platform-shaped goes through one interface. Learn it before you write code.

`apps/api/src/platforms/adapters.ts`

```ts
export type Platform = 'tiktok' | 'meta' | 'google' | 'snap' | 'mock';

export interface PlatformAdapter {
  platform: Platform;
  verify(): Promise<VerifyResult>;                     // probe + capabilities
  pullMetrics(from, to): Promise<{ ok; rows: MetricRow[]; code?; messageAr? }>;
  prepareAudience(segmentId): Promise<{ ok; prepared?; code?; messageAr? }>;
  pushAudience(exportId): Promise<PushResult>;
}

export function adapterFor(platform: Platform, logger: Logger): PlatformAdapter
```

Today `adapterFor` returns `MockAdapter` for `mock` and `UnsupportedAdapter` for everything else. `UnsupportedAdapter` is not a stub that lies: every method answers `platform_not_supported_yet` with an Arabic sentence, and the screens print that sentence where the number would be.

**To add TikTok:**

1. Write `TikTokAdapter implements PlatformAdapter` in the same file (or `apps/api/src/platforms/tiktok-adapter.ts` and import it). It must use `@raqeem/tiktok`'s `TikTokClient` — the same client the worker already uses — and it must read its token from the vault, never from a request body, a log line, or a returned object.
2. `verify()` → `client.getAdvertiserInfo([...])`; return `capabilityRead`/`capabilityWrite` from the scopes actually granted, `externalAccountId` from the response, and an Arabic `messageAr` when it fails. The caller stores a `connection_checks` row for every verify: a connection is never "connected" without a check that says so.
3. `pullMetrics()` → `client.getReport(...)`, mapped to `MetricRow`. The caller writes `metric_snapshots`; **every row it writes must carry `dimensions.platform = 'tiktok'`**, because every TikTok-labelled number on the dashboard filters on that key. A row without it is invisible to the dashboard on purpose.
4. `prepareAudience()` → hash the identifiers, keep only the hash and `payloadSha256`; the export row keeps the count, never the list.
5. `pushAudience()` → create the custom audience, return `audienceId`. A refusal returns `{ ok: false, code, messageAr }`; the controller turns that into HTTP **409** with `details.code` (see §8).
6. Wire `adapterFor` to return it for `'tiktok'`. Nothing else changes: the connection card, the sync button, the dashboard tile and the export push already call through the interface.
7. The worker path stays separate and read-only: `TikTokSync` pulls campaigns into `metric_snapshots`. If you need scheduled metrics, add it there, not in a request handler.

**What the seam guarantees, and what you must keep:** the API never calls a platform while rendering a screen; a platform that is down changes the sentence on a tile, not the numbers; a platform with no key says so in words; and a mock connection can exercise the whole flow (adapter → `metric_snapshots` → dashboard) without a real key.

---

## 4. How a screen resolves its account

There is no account id anywhere in the web app. Do not add one.

1. `apps/api/src/accounts/active-account.service.ts` — `GET /accounts/active` returns `{ id, name, source, platform, connectionStatus, message }`. `source` is `connection` when a platform connection is `connected` (a `mock` connection counts, so the flow is testable), `fallback` when none is (the oldest account), `none` when there is no account at all.
2. `apps/web/lib/api.ts` — `activeAccount()` resolves once per request (React `cache`). Every `api.*` helper takes `account = ACTIVE_ACCOUNT` and `getJson` swaps the marker for the resolved id in one place.
3. A page does:
   ```ts
   const account = await activeAccount();
   const rows = await api.campaigns(account.id);
   ```
4. A client component never fetches the id itself: the app layout wraps the tree in `<AccountProvider accountId={account.id}>` (`components/account-provider.tsx`) and the component calls `useAccountId()` to build `/api/accounts/<id>/...` paths.
5. The header in `app/(app)/layout.tsx` prints the resolved name and where it came from («من اتصال «mock»» / «مفيش اتصال — الحساب الافتراضي»). If you add a screen that shows account-scoped state, it gets the same treatment: the real account, and its source.

---

## 5. How grants and approvals gate a write

Two different questions, two different mechanisms. A write needs both answered.

**May this principal do this here?** — `apps/api/src/authz/`

- Grants live in `permission_grants` (`subject`, `ad_account`, `action`, `client`, `effect`, `revoked_at`).
- `PermissionEngine` (`packages/shared/src/authz/engine.ts`) loads them into a Casbin model and answers `assertCan({ user, adAccount, action, client })`. It reloads on grant changes and caches for 30s.
- `PermissionGuard` is a global `APP_GUARD`. It resolves the principal from the session, then enforces the `@RequirePermission({ action, adAccountFrom: 'params' | 'body', adAccountField })` metadata on the handler. **Every account-scoped route carries the decorator.** A route without it is authenticated but ungated — only add one for something that is not account data (like `GET /accounts/active`).
- Actions are strings such as `connection.read`, `connection.write`, `campaign.edit`, `audience.export`, `dashboard.read`, `audit.read` (`grep -rho "action: '[a-z.]*'" apps/api/src | sort -u` lists them all). The `client` is `api` or `worker`, so a grant can be scoped to one path.

**Should this specific change go out?** — `apps/api/src/change-requests/`

- A live change is not applied by the request that asks for it. It becomes a `change_requests` row (`action`, `targetType`, `targetId`, `payload`, `reason`, `status = pending`, `source`), with a `change_request_events` row for every transition.
- A human decides: `POST /accounts/:id/change-requests/:id/approve` or `/reject`. `decide-policy.ts` (`maySelfApprove`) decides whether the requester may approve their own request; respect it rather than adding a bypass.
- The worker's `approval-executor.ts` applies an approved request. The API does not.
- A refusal is a row with a reason (`failure_reason`), never a silent skip.

---

## 6. Where an audit row is written

`apps/api/src/audit/audit.service.ts` — `AuditService.record({ actorType, actorId, action, entityType, entityId, adAccountId, before, after, metadata })`.

- The table is append-only. There is no update or delete method, on purpose. Do not add one.
- **Every write calls it**, in the service, in the same flow as the mutation: connection saved/verified/disconnected, campaign created/paused/published, coupon created/redeemed, export prepared/pushed, change request created/decided, grant added/revoked, form published, message sent, note added.
- `actorType` is `user`, `rule`, `agent` or `system`; `actorId` is the principal (`user:<email>` in demo mode). `action` is a stable dotted code (`connection.disconnected`, `campaign.resume`) — **these stay English**: they are identifiers an operator greps against the API, not labels. Screens print them verbatim and that is correct.
- `before`/`after` carry the fields that changed, not the whole row, and never a token.

---

## 7. Adding a screen

1. `apps/web/app/(app)/<route>/page.tsx` — server component, `export const dynamic = 'force-dynamic'`, `const account = await activeAccount();`, then read through `api.*`.
2. A read helper goes in `apps/web/lib/api.ts` (`getJson<T>`), its row type in `apps/web/lib/types.ts`. Reads go through the API, never straight to a table.
3. Add the nav entry to the `NAV` array in `apps/web/app/(app)/layout.tsx` (one line, `{ href, label }`), otherwise nobody finds the screen.
4. Writes: a form component posts to `/api/accounts/<id>/...` (client, via `useAccountId()`) or calls a server action. The API route behind it carries `@RequirePermission` and writes an audit row.
5. **Statuses and kinds never reach the screen as slugs.** Import `statusLabel` / `kindLabel` from `apps/web/lib/status-labels.ts`; an unknown value shows «حالة غير معروفة» / «غير معروف». If you add a new status, add its Arabic label there in the same patch.
6. Refusals are shown in words: the API answers **409** with `details.code` and an Arabic sentence; the screen prints the sentence. A page must be able to say "no key", "not connected", "expired" — not a zero and not a blank.
7. Empty and refused are different states from zero. If a number is unknown, print `—` and the reason.

---

## 8. Conventions a patch must not break

1. **A refusal is not a success.** A refused operation answers **4xx** (`ConflictError` → 409) with `details.code` and an Arabic sentence. Never `201 { ok: false }`. A send with nothing to do keeps its state and says why.
2. **Zero work never reads as success.** A no-op, a skip, a refusal: each is a row or a state with a reason.
3. **Honest numbers.** `null` + reason instead of `0`; «غير معروف» instead of a guessed source; a metric row carries its `dimensions.platform` and only TikTok rows move a TikTok-labelled number.
4. **One account resolver.** No constant, no env var, no default id in the web app. If you need the account, ask `activeAccount()`.
5. **No status enum on a screen.** The label, or «حالة غير معروفة». Audit action codes are the exception and stay English.
6. **Permissions on every account route**, and an audit row for every write.
7. **Migrations:** a new SQL file in `packages/db/drizzle` plus an entry in **both** `packages/db/drizzle/_journal.json` and `packages/db/drizzle/meta/_journal.json`, `idx` one above the last and `when` strictly greater than the last `when`. A zero exit from `migrate` proves nothing — confirm the `drizzle.__drizzle_migrations` row (`created_at` equals your `when`) and the schema change itself.
8. **Ids:** `packages/shared/src/ids.ts` holds the prefixes. When you add one, rebuild the `PREFIXES` set and the `prefix:` union together, and carry the file in the patch.
9. **Tokens** live in the vault (`vault_path`, `ciphertext_hash`, `key_version` on the connection row). Never log one, never return one, never put one in an audit `before`/`after`.
10. **The API never calls a platform while rendering.** Reads come from our tables; a platform outage changes a sentence.
11. **Patch delivery:** work in a copy of the live tree, cut a tarball of the changed files plus a README that states the install step, the migration check (if any) and how to verify with real rows, and hand it over. Do not edit the live tree to "just fix it" — the only exception is a documentation file like this one.
12. **Build both sides before you hand over:** `./node_modules/.bin/tsc -b apps/api` and `cd apps/web && ./node_modules/.bin/next build`. A patch that does not compile is not a patch.
13. **Prove it by clicking, not by reading code.** Drive the screen, read the rendered text, and check the write actually moved the state. A scan or a proof that cannot name the page it read is not a proof.

---

## 9. Quick reference

| I need to… | go to |
| --- | --- |
| add a platform | `apps/api/src/platforms/adapters.ts` (§3) |
| read a metric | `apps/worker/src/processors/tiktok-sync.ts` → `metric_snapshots` |
| know which account a screen reads | `GET /accounts/active`, `apps/web/lib/api.ts` (§4) |
| gate a write | `@RequirePermission` + `PermissionEngine` (§5) |
| send a live change for approval | `apps/api/src/change-requests` (§5) |
| record what happened | `AuditService.record` (§6) |
| add a screen | `app/(app)/<route>/page.tsx` + `NAV` + `status-labels.ts` (§7) |
| add a table or column | `packages/db/drizzle` + both journal files (§8.7) |
| see what the platform actually answered | `connection_checks` rows on the connection |
