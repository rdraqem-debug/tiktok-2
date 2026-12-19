import type { Capability } from '@raqeem/ai';
import type { Database } from '@raqeem/db';
import type { Logger } from '@raqeem/shared';

/**
 * What a tool is allowed to do.
 *
 * There is deliberately no "execute" effect. A tool either reads, or it writes
 * a change request for a human to approve, or it records a note in the agent's
 * own memory. An employee that wants to move a budget or pause a campaign can
 * only ever produce a row in the approval queue; the code path that talks to an
 * ad account lives behind the approval executor and no agent tool reaches it.
 */
export type ToolEffect = 'read' | 'propose-write' | 'internal-note';

export interface ToolResult {
  summary: string;
  data?: Record<string, unknown>;
}

export interface ProposalInput {
  adAccountId: string;
  action: string;
  targetType: 'campaign' | 'ad_group' | 'ad' | 'creative' | 'audience' | 'account';
  targetId?: string;
  payload: Record<string, unknown>;
  expectedImpact: Record<string, unknown>;
  reason: string;
}

export interface ProposalPort {
  propose(input: ProposalInput, requestedBy: string): Promise<{ changeRequestId: string }>;
}

export interface MemoryEntry {
  key: string;
  content: string;
  createdAt: Date;
}

export interface MemoryPort {
  recall(employeeId: string, query: string, limit: number): Promise<MemoryEntry[]>;
  remember(employeeId: string, key: string, content: string, adAccountId?: string): Promise<void>;
}

export interface AuditPort {
  record(input: {
    actorId: string;
    action: string;
    entityType: string;
    entityId: string;
    adAccountId?: string | null;
    after?: Record<string, unknown> | null;
    metadata?: Record<string, unknown>;
  }): Promise<string>;
}

export interface ToolContext {
  db: Database;
  employee: EmployeeDefinition;
  runId: string;
  adAccountId: string | undefined;
  memory: MemoryPort;
  proposals: ProposalPort;
  logger: Logger;
}

export interface ToolDefinition {
  name: string;
  description: string;
  /** JSON Schema for the arguments, passed to the model verbatim. */
  parameters: Record<string, unknown>;
  effect: ToolEffect;
  run(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

export interface EmployeeDefinition {
  id: string;
  name: string;
  role: string;
  instructions: string;
  capability: Capability;
  allowedTools: string[];
  maxSteps: number;
  budget: {
    maxTokensPerRun: number;
    maxCostUsdPerDay: number;
  };
  schedule?: {
    /** A cron pattern, five fields, evaluated in the timezone below. */
    pattern: string;
    timezone: string;
  };
  defaultInput: {
    adAccountId?: string;
    task: string;
  };
}

export interface Trigger {
  kind: 'schedule' | 'manual' | 'queue';
  ref?: string;
  task?: string;
  adAccountId?: string;
}

export interface RunSummary {
  runId: string;
  employeeId: string;
  status: 'succeeded' | 'failed' | 'blocked';
  output: string;
  steps: number;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
  toolCalls: string[];
  error?: string;
}

export class ToolDeniedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolDeniedError';
  }
}
