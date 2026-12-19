import { index, integer, jsonb, numeric, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

/**
 * Model calls, agents and their runs.
 *
 * `ai_calls` is the spend ledger the gateway reads before it spends: one row per
 * attempt, success or failure. `agent_runs` and `agent_steps` are the audit of
 * what an employee did, in order, with the prompt and the tool arguments kept.
 * All three are append-only in practice; nothing updates a step.
 */
export const aiCalls = pgTable(
  'ai_calls',
  {
    id: text('id').primaryKey(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    /** "agent:analyst", "api:summary", ... */
    caller: text('caller').notNull(),
    capability: text('capability').notNull(),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    latencyMs: integer('latency_ms').notNull().default(0),
    outcome: text('outcome').notNull(),
    error: text('error'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
  },
  (table) => [
    index('ai_calls_at_idx').on(table.at),
    index('ai_calls_provider_idx').on(table.provider, table.at),
    index('ai_calls_caller_idx').on(table.caller, table.at),
  ],
);

export const agentRuns = pgTable(
  'agent_runs',
  {
    id: text('id').primaryKey(),
    employeeId: text('employee_id').notNull(),
    trigger: text('trigger').notNull(),
    triggerRef: text('trigger_ref'),
    status: text('status').notNull().default('running'),
    capability: text('capability').notNull(),
    adAccountId: text('ad_account_id'),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    output: text('output'),
    error: text('error'),
    steps: integer('steps').notNull().default(0),
    promptTokens: integer('prompt_tokens').notNull().default(0),
    completionTokens: integer('completion_tokens').notNull().default(0),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (table) => [
    index('agent_runs_employee_idx').on(table.employeeId, table.startedAt),
    index('agent_runs_status_idx').on(table.status, table.startedAt),
  ],
);

export const agentSteps = pgTable(
  'agent_steps',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => agentRuns.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    kind: text('kind').notNull(),
    toolName: text('tool_name'),
    input: jsonb('input').$type<Record<string, unknown>>(),
    output: jsonb('output').$type<Record<string, unknown>>(),
    text: text('text'),
    latencyMs: integer('latency_ms'),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('agent_steps_run_idx').on(table.runId, table.seq)],
);

export const agentMemories = pgTable(
  'agent_memories',
  {
    id: text('id').primaryKey(),
    employeeId: text('employee_id').notNull(),
    adAccountId: text('ad_account_id'),
    key: text('key').notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('agent_memories_employee_idx').on(table.employeeId, table.createdAt),
    index('agent_memories_key_idx').on(table.employeeId, table.key),
  ],
);

export type AiCallRow = typeof aiCalls.$inferSelect;
export type AgentRunRow = typeof agentRuns.$inferSelect;
export type AgentStepRow = typeof agentSteps.$inferSelect;
export type AgentMemoryRow = typeof agentMemories.$inferSelect;
