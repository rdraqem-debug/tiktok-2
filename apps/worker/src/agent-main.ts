import { Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { applyVaultSecrets, createLogger, loadConfig } from '@raqeem/shared';
import { createDb } from '@raqeem/db';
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
import { QUEUE_NAMES, type AgentRunJob } from './queues';

/**
 * A worker that runs only the agent employees.
 *
 * It exists so the staff can be brought up without restarting the API, the
 * TikTok sync or the approval executor. It consumes one queue, `agent-run`,
 * registers the same repeatable schedules, and writes to the same Postgres and
 * Redis as the main stack. Once the main worker image carries this code the
 * process is redundant and should be stopped.
 */
async function main(): Promise<void> {
  const vault = await applyVaultSecrets();
  const config = loadConfig();
  const logger = createLogger({
    service: 'raqeem-agents',
    level: config.LOG_LEVEL,
    pretty: config.NODE_ENV === 'development',
  });
  if (vault.source === 'vault') logger.info({ keys: vault.keys }, 'secrets loaded from vault');

  const handle = createDb(config.DATABASE_URL);
  const connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const settings = loadAiSettings();
  const gateway = new ModelGateway({ settings, sink: createDbUsageSink(handle.db), logger });

  const runtime = new AgentRuntime({
    gateway,
    registry: new ToolRegistry(allTools()),
    memory: createDbMemory(handle.db),
    proposals: createDbProposer(handle.db),
    audit: createDbAudit(handle.db),
    db: handle.db,
    logger,
  });

  const queue = new Queue<AgentRunJob>(QUEUE_NAMES.agentRun, { connection });
  const worker = new Worker<AgentRunJob>(
    QUEUE_NAMES.agentRun,
    async (job) =>
      runtime.run(job.data.employeeId, {
        kind: job.data.trigger,
        ...(job.id ? { ref: `job:${job.id}` } : {}),
        ...(job.data.task ? { task: job.data.task } : {}),
        ...(job.data.adAccountId ? { adAccountId: job.data.adAccountId } : {}),
      }),
    { connection, concurrency: 1 },
  );
  worker.on('failed', (job, error) => {
    logger.error({ jobId: job?.id, err: error.message }, 'agent job failed');
  });

  for (const schedule of schedulesOf(employees)) {
    await queue.upsertJobScheduler(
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
    {
      employees: employees.map((employee) => employee.id),
      scheduled: schedulesOf(employees).map((schedule) => `${schedule.employeeId} ${schedule.pattern} ${schedule.timezone}`),
      routing: settings.routing,
      budgetUsdPerDay: settings.budgetUsdPerDay,
      missingKeys: settings.missingKeys.map((entry) => entry.variable),
    },
    'agent worker started',
  );

  const shutdown = async (signal: string): Promise<void> => {
    logger.info({ signal }, 'agent worker shutting down');
    await worker.close();
    await queue.close();
    await connection.quit();
    await handle.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

void main();
