# ADR 0001: one monorepo, TypeScript project references

## Decision

Keep the API, the worker, the web app and four shared packages in one repository, connected with `pnpm` workspaces and TypeScript project references. `tsc -b` is both the typecheck and the build for the server packages; Next.js builds itself.

## Why

- The permission model, the change-request rules and the TikTok client must be identical in the API and the worker. A single package is the cheapest way to guarantee that.
- Project references make the build order the dependency order, so there is no bundler, no path aliasing and no second toolchain.
- One lockfile, one CI file, one version of each dependency.

## Cost

`tsc -b` emits into `dist/`, so a package must be built before another package can import it in a non-test context. Tests avoid that by aliasing to source in `vitest.config.ts`.

## Rejected

- **Polyrepo.** Two repositories would let the API and the worker drift on the exact rule that decides whether a write is allowed. That is the one thing we cannot afford to duplicate.
- **Turborepo/Nx.** Useful at a larger size; at this size the pnpm runner plus `tsc -b` is enough, and a task graph is another thing to keep working.
