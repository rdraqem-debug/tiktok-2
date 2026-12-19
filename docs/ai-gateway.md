# Model gateway, local models, and agent employees

Three pieces, in one repo, on one box with no GPU.

```
apps / worker ──► packages/agents (employees, tools, runs, audit)
                        │
                        ▼
                  packages/ai  (one OpenAI-compatible gateway)
                        │
   ┌────────────────────┼─────────────────────────────┐
   ▼                    ▼                             ▼
llama.cpp           Hugging Face                  OpenRouter
(3B + 1.5B,         DashScope (Qwen)               Groq
 this box)          NVIDIA NIM                    Together
```

## 1. The gateway

`packages/ai`. One interface, `ModelGateway.chat()`.

- A caller asks for a **capability** (`fast`, `balanced`, `reasoning`, `local`),
  never a vendor or a model name. The answer it gets back has no provider field,
  so a caller cannot start depending on one vendor by accident. Which provider
  answered is written to `ai_calls`.
- Providers are tried in the order in `AI_ROUTING`. A provider with no key, or
  no model for the requested capability, is skipped and the next one is tried. A
  5xx or a timeout is retried (`AI_MAX_ATTEMPTS`), then the next provider is
  tried. If nothing answers, the call throws with the full attempt list. It never
  returns invented text.
- **Spend is capped in code**: `AI_BUDGET_USD_PER_DAY` is checked against the sum
  of `ai_calls.cost_usd` for the day before a paid provider is used. It defaults
  to `0`, which means paid inference is off until someone raises it deliberately.
  The local provider is always allowed.
- Every attempt, success or failure, writes one `ai_calls` row: provider, model,
  tokens, latency, estimated cost, outcome, error.

Keys live in Vault at `secret/raqeem` (the same path the API already reads at
boot through `applyVaultSecrets()`), never in the repo or the compose file.

### Adapters

| Provider | Base URL | Key variable | Status |
| --- | --- | --- | --- |
| llama.cpp (local) | `http://llama:8080/v1` | none | live, measured below |
| Hugging Face Inference | `https://router.huggingface.co/v1` | `HF_TOKEN` | written, not tested (no key) |
| Alibaba DashScope (Qwen) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY` | written, not tested (no key) |
| NVIDIA NIM | `https://integrate.api.nvidia.com/v1` | `NVIDIA_API_KEY` | written, not tested (no key) |
| OpenRouter | `https://openrouter.ai/api/v1` | `OPENROUTER_API_KEY` | written, not tested (no key) |
| Groq | `https://api.groq.com/openai/v1` | `GROQ_API_KEY` | written, not tested (no key) |
| Together | `https://api.together.xyz/v1` | `TOGETHER_API_KEY` | written, not tested (no key) |

All seven speak the same `/chat/completions` shape, so there is one adapter
(`packages/ai/src/providers/openai-compatible.ts`) and a per-provider table of
base URL, key variable, headers and models. The adapter is exercised in the unit
tests against a stub server that implements that contract; the hosted rows above
have not been called with a real key yet.

## 2. Local models

Two `llama.cpp` servers on the box (`deploy/docker-compose.ai.yml`), CPU only,
4 cores and 16 GB shared with everything else:

| Model | File | Size on disk | Served as | Good for |
| --- | --- | --- | --- | --- |
| Qwen2.5-3B-Instruct Q4_K_M | `qwen2.5-3b-instruct-q4_k_m.gguf` | 1.9 GB | `raqeem-local-3b` | short answers, tool calls, Arabic summaries |
| Qwen2.5-1.5B-Instruct Q4_K_M | `qwen2.5-1.5b-instruct-q4_k_m.gguf` | 1.0 GB | `raqeem-local-1.5b` | classification, extraction, routing |

### Measured on this box (18 Dec 2026, 4 vCPU, no GPU, other stacks running)

| Model | Prompt eval | Generation | What it is actually good for |
| --- | --- | --- | --- |
| Qwen2.5-3B-Instruct Q4_K_M | 56.5 tok/s | **13.96 tok/s** | short Arabic summaries, tool calls with correct JSON arguments |
| Qwen2.5-1.5B-Instruct Q4_K_M | 67.1 tok/s | **23.8 tok/s** | classification, extraction, routing |

Honest verdict: the 3B is usable for a five-line brief and for choosing a tool.
It produced a correct tool call (`read.account_overview` with the right
arguments) on the first try. The 1.5B is fast and unreliable for Arabic prose: in
the measurement run it wrote a sentence that had nothing to do with the prompt.
Neither model reasons over a long report; that is what the gateway is for.

## 3. Agent employees

`packages/agents`.

An employee is data (`packages/agents/src/employees.ts`): role, instructions,
capability, the tools it may call, a schedule, a per-run token budget and a
per-day cost budget. Three ship:

| id | Role | Schedule (Africa/Cairo) | Can propose |
| --- | --- | --- | --- |
| `analyst` | performance summary | `0 6 * * *` | nothing |
| `guard` | budget and delivery watch | `0 8 * * *` | budget change, pause |
| `assistant` | on-demand answers | manual only | budget change, pause |

**The hard rule, in code.** Tools have three effects: `read`, `propose-write`,
`internal-note`. There is no `execute` effect to register, `ToolRegistry` throws
at construction if a tool declares one or is named `write.*`, and an employee can
only call a tool its own definition lists. A `propose-write` tool receives the
approval queue and nothing else: its only possible effect is a `pending` row in
`change_requests` (source `agent`) plus an audit row. The approval executor is
the only code that acts on an approved request, and it lives in the app stack.
So an employee cannot move money or change delivery even if its prompt is
poisoned by text inside an ad name.

**Tool arguments are checked before a tool runs.** `packages/agents/src/tools/guard.ts`
runs inside the registry, so no tool ever receives raw model output: an account
argument must be the run's own account, an entity id (`campaignId`, `adGroupId`,
`adId`, `audienceId`) must exist inside that account (checked in the database),
a money amount must be a finite positive number under a ceiling, and a client
surface must be one of the known ones. This was added after the 3B model
invented `adAccountId: "your_ad_account_id"` on its first real run and the tool
happily returned zeros.

**Runs.** Each run is a row in `agent_runs`; each model turn and each tool call is
a row in `agent_steps` with its input, output and latency. The run's completion
is an `audit_events` row (`agent.run.completed`) carrying the task, the tools
used, tokens and cost. A run that cannot start because the daily budget is spent
is recorded as `blocked`, not skipped.

**Scheduling.** Repeatable BullMQ jobs (`agent-run` queue) registered at worker
boot from the employee definitions, idempotent by job id, so a restart does not
stack a second shift. No human has to press anything.

## Deployment shape

| What | Where | Notes |
| --- | --- | --- |
| llama.cpp 3B + 1.5B | compose project `raqeem-ai`, `deploy/docker-compose.ai.yml` | no host port, joined to `raqeem-tiktok_default` |
| gateway + staff | inside the app's `worker` container (`apps/worker/src/main.ts`) | the `agent-run` queue, registered at boot |
| agent API | `/accounts/:adAccountId/agents`, `/agents/models`, `/agents/:id/runs`, `/agents/runs/:runId`, `POST /agents/:id/run` | permissions `agent.read` / `agent.run` |
| models on disk | `/opt/raqeem-tiktok/models/*.gguf` | mounted read-only into both llama containers |

`apps/worker/src/agent-main.ts` is a standalone agent-only worker
(`raqeem-ai-agent-worker`) that was used to bring the staff up before the app
image was rebuilt. With the app worker carrying the same code it is redundant
and should stay stopped.

## What is proven, and what is not

Proven on 18 Dec 2026, from the live stack:

- a manual run enqueued through `POST /api/accounts/acct_ksa_demo/agents/analyst/run`
  completed and wrote `agent_runs` (3 steps, 1749 prompt + 102 completion
  tokens), `agent_steps` (each tool call with arguments and output) and
  `audit_events` (`agent.run.completed`, actor `agent:analyst`);
- a **scheduled** run fired from the repeatable job and completed the same way,
  with the real numbers from the database (balance 46,415.23 SAR, 7-day spend
  22,687.48, 6 active campaigns, 7 pending approvals);
- the gateway wrote one `ai_calls` row per attempt: provider `llamacpp`, model
  `raqeem-local-3b`, tokens, latency, cost 0.

Not proven yet: every hosted adapter. There is no key for any of them, so they
are written against the documented OpenAI-compatible contract and unit-tested
against a stub server, and that is all that can be said about them today.
