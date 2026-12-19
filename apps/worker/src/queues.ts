export const QUEUE_NAMES = {
  approvalExecutor: 'approval-executor',
  tiktokSync: 'tiktok-sync',
  webhookProcessor: 'webhook-processor',
  rulesEvaluator: 'rules-evaluator',
  agentRun: 'agent-run',
} as const;

export interface ExecuteChangeRequestJob {
  changeRequestId: string;
}

export interface SyncAccountJob {
  adAccountId: string;
  resource: 'campaigns' | 'report';
}

export interface EvaluateRulesJob {
  adAccountId: string;
}

export interface ProcessWebhookJob {
  webhookEventId: string;
}

/** One job per employee run. The scheduler adds the repeatable ones at boot. */
export interface AgentRunJob {
  employeeId: string;
  trigger: 'schedule' | 'manual' | 'queue';
  task?: string;
  adAccountId?: string;
}
