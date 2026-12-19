# The approval queue

Every write is a row in `change_requests` before it is anything else.

## Fields that make it reviewable

| Field | Why |
| --- | --- |
| `source` | `human`, `rule` or `agent`. The reviewer always knows what proposed it. |
| `payload` | The exact body that will be sent upstream, frozen at creation time. |
| `expected_impact` | The prediction, written before the outcome is known. |
| `reason` | A human sentence. It is required, not optional. |
| `idempotency_key` | A retried request returns the same row instead of creating a second one. |

## Lifecycle

```
pending -> approved -> executing -> executed
pending -> rejected
pending -> canceled
approved|executing -> failed
```

`change_request_events` records every transition with actor, time and note. `audit_events` records the before and after snapshot of the entity, which is what an auditor reads.

## Rules the service enforces

- The author of a request cannot approve it. `decide()` throws `conflict` when `requestedBy === actor`.
- A row can only be decided once; a second decision fails on the status check.
- Payloads that contain a key matching `token|secret|password|credential|cookie|authorization` are rejected before insert, so the queue never becomes a place where a secret is stored.

## Execution gates (worker)

1. `PHASE_ONE_READ_ONLY=true` → mark `failed` with reason `phase_one_read_only`, throw, write nothing.
2. Status must be `approved`, re-read from the database, not from the job payload.
3. The worker identity must hold `change_request.execute` on that account with `client: 'worker'`.
4. Only then is the writer called. In this build the writer throws: phase two plugs in the TikTok write client.
