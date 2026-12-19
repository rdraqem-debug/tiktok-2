# Architecture

## Shape

One monorepo, TypeScript end to end, CommonJS output for the server packages so NestJS decorators and metadata work without a loader.

| Piece | Role |
| --- | --- |
| `apps/api` | The only HTTP surface. Authenticates with Keycloak, enforces permissions, exposes reads and the approval queue. |
| `apps/worker` | BullMQ consumers. Owns the read-only TikTok sync and the approval executor. |
| `apps/web` | Next.js App Router, Arabic RTL, talks to the API over HTTP only. |
| `packages/db` | Drizzle schema, migrations (including the TimescaleDB one), and the grant loader. |
| `packages/tiktok` | The TikTok Business API client. Read-only by construction: every method is a GET. |
| `packages/rules` | Rule condition/action types, the evaluator, and the rule store. |
| `packages/shared` | Config schema, logger with redaction, telemetry, error taxonomy, permission engine. |

## Request flow for a read

```
web -> api (bearer token) -> PermissionGuard -> TikTokController -> TikTokService
   -> @raqeem/tiktok client (GET only, token bucket, retries) -> TikTok
```

The API never stores the TikTok token in memory longer than a request and never returns it.

## Request flow for an intended write

```
human / rule / agent
   -> POST /change-requests           (pending, payload frozen, impact recorded)
   -> approver POST .../approve       (status approved, audit before/after)
   -> worker job: approval-executor   (re-checks approved, checks worker grant, executes)
```

Phase one stops at the second step: the executor refuses to run while `PHASE_ONE_READ_ONLY=true`, and there is no writer implementation to call.

## Component fallbacks

Each choice below has a written answer for the day it fails.

| Component | Fallback |
| --- | --- |
| Vault (token encryption) | OpenBao, same transit API and same client code |
| Windmill (operations automation) | code plus Temporal; Windmill is not wired in this repository yet |
| Drizzle | pinned minor version; read the changelog before any upgrade, migrations are reviewed |
| TimescaleDB | plain Postgres partitioning; only the hypertable migration is Timescale-specific |
| Keycloak | its own database with a documented restore; the API verifies JWTs against JWKS, so a replacement IdP only needs to publish one |
| TikTok API | a degraded mode: the system shows the last stored data and refuses to write rather than guessing |

## Deliberate omissions

- **No rules engine service.** Rules are rows plus a TypeScript evaluator. See `docs/adr/0002-rules-as-data.md`.
- **No MCP layer in v1.** The REST client covers the same reads; an MCP server would add a second surface to secure.
- **No cross-package `paths` aliases.** Packages build with TypeScript project references, so `tsc -b` is the single typecheck and the build order is the dependency order.
