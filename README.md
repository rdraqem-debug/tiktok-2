# رقيم — Raqeem

منصة تشغيل إعلانات تيك توك. المرحلة الأولى **قراءة فقط**: النظام يقرأ الحملات والتقارير، وأي تعديل يُسجَّل كطلب تغيير يحتاج موافقة إنسان قبل التنفيذ.

Raqeem is a TikTok ads operations platform. Phase one is **read-only**: the system reads campaigns and reports, and every intended change becomes a change request that a human approves before anything is written to an ad account.

## Run the stack locally

Requirements: Node 22, pnpm 12, Docker.

```bash
pnpm stack
```

One command does the whole first run: it installs the dependencies, starts Postgres with TimescaleDB, Redis, Keycloak and Vault, builds the TypeScript packages, applies the migrations, then runs the API (`http://localhost:3000`), the worker and the web app (`http://localhost:3001`).

The `dev` scripts run from source, but the workspace packages are consumed from `dist/`, so `pnpm stack` builds once before starting. After you change a shared package, run `pnpm build:server` again (or restart the stack).

Other useful commands:

```bash
pnpm install            # dependencies only
pnpm services:up        # only the containers
pnpm build:server       # tsc -b: the four packages, the API and the worker
pnpm services:down      # stop them and delete the volumes
pnpm db:migrate         # apply migrations
pnpm db:generate        # generate a migration after a schema change
pnpm db:check           # verify the migration folder is consistent
pnpm lint               # eslint
pnpm typecheck          # tsc -b across the monorepo
pnpm test               # unit tests
pnpm test:integration   # integration tests (Testcontainers, needs Docker)
pnpm secret-scan        # the same scan CI runs
```

Copy `.env.example` to `.env` if you want to change a value. Every default in it works without editing.

## Layout

```
apps/api        NestJS on Fastify: the only HTTP surface
apps/web        Next.js, Tailwind, shadcn-style components, Arabic RTL
apps/worker     BullMQ consumers: read-only sync and the approval executor
packages/db     Drizzle schema, migrations, grant loader
packages/tiktok Read-only TikTok Business API client and webhook verification
packages/rules  Rule table + TypeScript evaluator (no external rules engine)
packages/shared Config, logging, telemetry, errors, the permission engine
infra/compose   Local Postgres/TimescaleDB, Redis, Keycloak, Vault
docs            Architecture, permissions, approval queue, vault, ADRs
```

## The three guarantees

1. **No single point of failure.** Every component has a documented fallback; see `docs/architecture.md`.
2. **No write without approval.** A write is a `change_requests` row that reached `approved`, and the executor re-reads that status before it acts.
3. **Phase one is read-only.** `PHASE_ONE_READ_ONLY=true` makes the executor refuse, and the API exposes no write endpoint at all.

## What is not here yet

- No TikTok write client. The executor has a writer interface and no implementation.
- No production deployment, no Helm chart, no cloud resources.
- The web app is a working skeleton (overview + approval queue), not the finished product.
- Rules are stored and evaluated, but nothing schedules them yet; the worker only has the read-only sync job wired to a queue.
