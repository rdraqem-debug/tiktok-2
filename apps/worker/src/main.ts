import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { applyVaultSecrets, createLogger, loadConfig, PermissionEngine, ReadOnlyViolationError } from '@raqeem/shared';
import { createDb, DrizzleGrantSource } from '@raqeem/db';
import { createDbUsageSink, loadAiSettings, ModelGateway } from '@raqeem/ai';
import {
  AgentRuntime,
  allTools,
  createDbAudit,
  createDbMemory,
  createDbProposer,
  employees,
  schedulesOf,
  ToolRegistry,
} from '@raqeem/agents';
import { TikTokClient } from '@raqeem/tiktok';
import { ApprovalExecutor } from './processors/approval-executor';
import { RulesEvaluator } from './processors/rules-evaluator';
import { TikTokSync } from './processors/tiktok-sync';

import {
  QUEUE_NAMES,
  type AgentRunJob,
  type EvaluateRulesJob,
  type ExecuteChangeRequestJob,
  type SyncAccountJob,
} from './queues';

async function main(): Promise<void> {
  // Same secret source as the API: the database password and session secret are
  // read from Vault, not from the container environment.
  const vault = await applyVaultSecrets();
  const config = loadConfig();
  const logger = createLogger({
    service: 'raqeem-worker',
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });

  if (vault.source === 'vault') logger.info({ keys: vault.keys }, 'secrets loaded from vault');
  const handle = createDb(config.DATABASE_URL);
  const permissions = new PermissionEngine(new DrizzleGrantSource(handle.db));
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });

  const client = new TikTokClient({
    accessToken: () => {
      if (!config.TIKTOK_ACCESS_TOKEN) {
        throw new ReadOnlyViolationError('TIKTOK_ACCESS_TOKEN is not configured for the worker');
      }
      return Promise.resolve(config.TIKTOK_ACCESS_TOKEN);
    },
    baseUrl: config.TIKTOK_API_BASE_URL,
    timeoutMs: config.TIKTOK_REQUEST_TIMEOUT_MS,
    logger,
  });

  const sync = new TikTokSync({ db: handle.db, client, logger });
  const rulesEvaluator = new RulesEvaluator({ db: handle.db, logger });
  const executor = new ApprovalExecutor({
    db: handle.db,
    config,
    permissions,
    logger,
    writer: {
      async execute() {
        // Phase two plugs the write client in here. It does not exist in phase one.
        throw new ReadOnlyViolationError('No TikTok write client is enabled in this build');
      },
    },
  });

  const syncWorker = new Worker<SyncAccountJob>(
    QUEUE_NAMES.tiktokSync,
    async (job) => {
      if (job.data.resource === 'campaigns') {
        return sync.syncCampaigns(job.data.adAccountId);
      }
      throw new Error(`unsupported resource ${job.data.resource}`);
    },
    { connection, concurrency: 2 },
  );

  const approvalWorker = new Worker<ExecuteChangeRequestJob>(
    QUEUE_NAMES.approvalExecutor,
    async (job) => executor.run(job.data.changeRequestId),
    { connection, concurrency: 1 },
  );

  const rulesWorker = new Worker<EvaluateRulesJob>(
    QUEUE_NAMES.rulesEvaluator,
    async (job) => rulesEvaluator.evaluate(job.data.adAccountId),
    { connection, concurrency: 1 },
  );

  // The model gateway and the staff that use it. One gateway for the process:
  // every employee's call goes through the same routing, budget and usage row.
  const aiSettings = loadAiSettings();
  const gateway = new ModelGateway({
    settings: aiSettings,
    sink: createDbUsageSink(handle.db),
    logger,
  });
  const agents = new AgentRuntime({
    gateway,
    registry: new ToolRegistry(allTools()),
    memory: createDbMemory(handle.db),
    proposals: createDbProposer(handle.db),
    audit: createDbAudit(handle.db),
    db: handle.db,
    logger,
  });

  const agentWorker = new Worker<AgentRunJob>(
    QUEUE_NAMES.agentRun,
    async (job) =>
      agents.run(job.data.employeeId, {
        kind: job.data.trigger,
        ...(job.id ? { ref: `job:${job.id}` } : {}),
        ...(job.data.task ? { task: job.data.task } : {}),
        ...(job.data.adAccountId ? { adAccountId: job.data.adAccountId } : {}),
      }),
    { connection, concurrency: 1 },
  );

  // The 24/7 part: every employee that declares a schedule becomes a repeatable
  // job. Re-registering on boot is idempotent because the jobId is derived from
  // the employee, so a restart does not stack a second copy of the same shift.
  const agentQueue = new Queue<AgentRunJob>(QUEUE_NAMES.agentRun, { connection });
  for (const schedule of schedulesOf(employees)) {
    await agentQueue.upsertJobScheduler(
      `agent-schedule:${schedule.employeeId}`,
      { pattern: schedule.pattern, tz: schedule.timezone },
      {
        name: 'scheduled-run',
        data: { employeeId: schedule.employeeId, trigger: 'schedule' },
        opts: { removeOnComplete: 100, removeOnFail: 100 },
      },
    );
  }
  logger.info(
    { employees: employees.map((employee) => employee.id), scheduled: schedulesOf(employees).length },
    'agent employees registered',
  );

  for (const worker of [syncWorker, approvalWorker, rulesWorker, agentWorker]) {
    worker.on('failed', (job, error) => {
      logger.error({ queue: worker.name, jobId: job?.id, err: error.message }, 'job failed');
    });
  }

  logger.info(
    { queues: Object.values(QUEUE_NAMES), readOnly: config.PHASE_ONE_READ_ONLY },
    'raqeem worker started',
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'worker shutting down');
    await Promise.all([syncWorker.close(), approvalWorker.close(), rulesWorker.close(), agentWorker.close()]);
    await agentQueue.close();
    await connection.quit();
    await handle.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  // Keep a queue handle so producers can enqueue from the same process when needed.
  void new Queue(QUEUE_NAMES.tiktokSync, { connection });
  void new Queue(QUEUE_NAMES.rulesEvaluator, { connection });
}

void main();
