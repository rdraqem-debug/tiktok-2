import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createDbUsageSink, loadAiSettings, ModelGateway } from '@raqeem/ai';
import { employees, schedulesOf } from '@raqeem/agents';
import { agentRuns, agentSteps, type Database } from '@raqeem/db';
import { newId, type Env, type Logger } from '@raqeem/shared';
import { Queue } from 'bullmq';
import { desc, eq, sql } from 'drizzle-orm';
import Redis from 'ioredis';
import { AuditService } from '../audit/audit.service';
import { APP_CONFIG, DB, LOGGER } from '../common/tokens';

export const AGENT_QUEUE = 'agent-run';

export interface AgentView {
  id: string;
  name: string;
  role: string;
  capability: string;
  allowedTools: string[];
  schedule: { pattern: string; timezone: string } | null;
  budget: { maxTokensPerRun: number; maxCostUsdPerDay: number };
  lastRun: {
    id: string;
    status: string;
    startedAt: string;
    output: string | null;
    costUsd: number;
    toolCalls: number;
  } | null;
  spentTodayUsd: number;
}

/**
 * The API side of the staff: it reads who exists and what they did, and it can
 * queue a run. It cannot run one itself, and it cannot approve anything a run
 * proposed.
 */
@Injectable()
export class AgentsService implements OnApplicationShutdown {
  private readonly connection: Redis;
  private readonly queue: Queue;

  constructor(
    @Inject(APP_CONFIG) config: Env,
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    private readonly audit: AuditService,
  ) {
    this.connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue(AGENT_QUEUE, { connection: this.connection });
  }

  async list(adAccountId: string): Promise<AgentView[]> {
    const spend = (await this.database.execute(sql`
      select employee_id, coalesce(sum(cost_usd), 0)::float as cost
      from agent_runs
      where started_at >= date_trunc('day', now())
      group by employee_id
    `)) as unknown as Array<{ employee_id: string; cost: number }>;
    const spentByEmployee = new Map(spend.map((row) => [row.employee_id, Number(row.cost ?? 0)]));

    const views: AgentView[] = [];
    for (const employee of employees) {
      const [last] = await this.database
        .select()
        .from(agentRuns)
        .where(eq(agentRuns.employeeId, employee.id))
        .orderBy(desc(agentRuns.startedAt))
        .limit(1);
      views.push({
        id: employee.id,
        name: employee.name,
        role: employee.role,
        capability: employee.capability,
        allowedTools: employee.allowedTools,
        schedule: employee.schedule ?? null,
        budget: employee.budget,
        lastRun: last
          ? {
              id: last.id,
              status: last.status,
              startedAt: last.startedAt.toISOString(),
              output: last.output,
              costUsd: Number(last.costUsd),
              toolCalls: last.steps,
            }
          : null,
        spentTodayUsd: spentByEmployee.get(employee.id) ?? 0,
      });
    }
    return views;
  }

  async runs(employeeId: string, limit = 20) {
    return this.database
      .select()
      .from(agentRuns)
      .where(eq(agentRuns.employeeId, employeeId))
      .orderBy(desc(agentRuns.startedAt))
      .limit(Math.min(Math.max(limit, 1), 100));
  }

  async runDetail(runId: string) {
    const [run] = await this.database.select().from(agentRuns).where(eq(agentRuns.id, runId)).limit(1);
    if (!run) return null;
    const steps = await this.database
      .select()
      .from(agentSteps)
      .where(eq(agentSteps.runId, runId))
      .orderBy(agentSteps.seq);
    return { run, steps };
  }

  /** Which providers exist, which have a key, and what the budget is. No secrets. */
  models() {
    const settings = loadAiSettings();
    const gateway = new ModelGateway({
      settings,
      sink: createDbUsageSink(this.database),
      logger: this.logger,
    });
    return {
      routing: settings.routing,
      budgetUsdPerDay: settings.budgetUsdPerDay,
      paidInferenceEnabled: settings.budgetUsdPerDay > 0,
      providers: gateway.describe(),
      missingKeys: settings.missingKeys,
      scheduledEmployees: schedulesOf(employees).map((schedule) => schedule.employeeId),
    };
  }

  async enqueue(employeeId: string, adAccountId: string, task: string | undefined, actor: string): Promise<{ jobId: string; runRef: string }> {
    const employee = employees.find((candidate) => candidate.id === employeeId);
    if (!employee) throw new Error(`Unknown employee "${employeeId}"`);
    const runRef = newId('run');
    const job = await this.queue.add(
      'manual-run',
      {
        employeeId,
        trigger: 'manual',
        ...(task ? { task } : {}),
        adAccountId,
      },
      { jobId: `agent-${employeeId}-${Date.now()}`, removeOnComplete: 100, removeOnFail: 100 },
    );
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'agent.run.enqueued',
      entityType: 'agent',
      entityId: employeeId,
      adAccountId,
      metadata: { jobId: job.id, runRef, task: task ?? employee.defaultInput.task },
    });
    this.logger.info({ employeeId, jobId: job.id, actor }, 'agent run enqueued');
    return { jobId: job.id ?? '', runRef };
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
    await this.connection.quit();
  }
}
