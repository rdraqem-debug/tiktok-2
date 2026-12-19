# Phase one: read-only

The guarantee is not a convention. Three independent things enforce it.

1. **The client has no write method.** `@raqeem/tiktok` exposes `listCampaigns`, `listAdGroups`, `listAds`, `getReport`, `getAdvertiserInfo`, `listAdvertisers`. Every one of them is a GET. A test asserts that no method on the prototype matches `create|update|delete|pause|enable|write|post`.
2. **The API has no write route.** The only POST routes are the approval-queue transitions. There is no endpoint that reaches TikTok with a body.
3. **The executor refuses.** `PHASE_ONE_READ_ONLY=true` makes `ApprovalExecutor.run()` mark the request `failed` with reason `phase_one_read_only` and throw before the writer is touched. A unit test covers that path.

## Turning it off later

Removing the guard is a reviewed change that must include: a writer implementation, an integration test against a TikTok sandbox app, and a grant row for `service:worker` with `change_request.execute` limited to the accounts in scope. Until all three exist, `PHASE_ONE_READ_ONLY` stays `true` in every environment.
