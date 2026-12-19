# CI gates

`.github/workflows/ci.yml` runs on every push to `main` and every pull request.

| Job | Gate | Fails when |
| --- | --- | --- |
| quality | `pnpm lint` | eslint reports an error |
| quality | `pnpm typecheck` (`tsc -b`) | any package does not compile |
| quality | `pnpm secret-scan` | a credential-shaped string or a committed `.env` is found |
| quality | `pnpm test` | a unit test fails |
| quality | `pnpm build` | the TypeScript build or `next build` fails |
| integration | `pnpm db:check` | the migration folder is inconsistent with the schema |
| integration | `pnpm db:migrate` | a migration fails on a real TimescaleDB |
| integration | `pnpm test:integration` | a database or API integration test fails |
| dependency-scan | `pnpm dependency-gate` | a high or critical advisory affects a production dependency and is not in `scripts/audit-allowlist.json` |

The integration job uses service containers for Postgres (TimescaleDB image) and Redis and passes `TEST_DATABASE_URL`, so the tests do not start their own containers there. Locally the same tests start a throwaway Testcontainers database instead.

## Why the dependency gate has an allowlist

A gate that fails on every transitive advisory gets switched off within a month. Ours fails on high and critical advisories unless the advisory id is listed in `scripts/audit-allowlist.json` with a reason. An exception is then a reviewed decision in the repository, not a silenced warning.
