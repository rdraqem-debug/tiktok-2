# Permissions: four dimensions

Every decision is a tuple: **user × ad account × action × client**. A row in `permission_grants` is one cell of that matrix, and `*` is a wildcard.

```sql
-- this analyst may read reports on every account, from the API
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by)
values ('g1', 'user:analyst', '*', 'report.read', 'api', 'allow', 'setup');
```

## Deny wins

A single deny row removes access even when a wildcard allow covers the same cell:

```sql
insert into permission_grants (id, subject, ad_account, action, client, effect, created_by)
values ('g2', 'user:analyst', 'acct_restricted', 'campaign.read', 'api', 'deny', 'setup');
```

## Where it is enforced

- `packages/shared/src/authz/engine.ts` holds the only matcher (Casbin model, `keyMatch` on all four dimensions, deny-override effect).
- The API enforces it in `PermissionGuard`, driven by `@RequirePermission({ action, adAccountFrom, adAccountField })` on each route.
- The worker calls the same engine directly before it executes anything, with `client: 'worker'`.

There is no second implementation and no route that skips the guard except `@Public()` health probes.

## Client dimension

The client is not decorative. A grant that allows `change_request.create` for `worker` does not allow it from `api`, which is how a compromised API surface cannot drive the executor.

## Revocation

Revocation is `revoked_at = now()` on the row. The engine caches the policy set for 30 seconds, so revocation takes effect within that window; `reload()` forces it immediately.
