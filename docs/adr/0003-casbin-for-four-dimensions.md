# ADR 0003: Casbin for the four-dimension permission model

## Decision

Use Casbin's model language for one matcher over four dimensions (user, ad account, action, client), with grants stored in Postgres and loaded into memory with a short cache.

## Why

- The model file is the specification: anyone can read the matcher and see exactly what a grant means.
- `keyMatch` gives wildcards without inventing our own pattern syntax.
- Deny-override is a documented effect, not a custom precedence rule.
- Replacing it later is contained: `PermissionEngine` is the only class the API and the worker use.

## Cost

- The grants are loaded into memory per process, so revocation takes up to the cache TTL (30s) to apply. `reload()` forces it immediately, and the API can call it after a grant change.
- Casbin adds a dependency to the shared package. It is small, stable and has no native code.
