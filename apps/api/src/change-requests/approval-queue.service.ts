import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { Queue } from 'bullmq';
import Redis from 'ioredis';
import type { Env, Logger } from '@raqeem/shared';
import { APP_CONFIG, LOGGER } from '../common/tokens';

export const APPROVAL_QUEUE = 'approval-executor';
export const RULES_QUEUE = 'rules-evaluator';

/**
 * The API never executes a change itself: it enqueues the job and the worker
 * decides. In phase one the worker refuses, which is the guarantee we want to
 * be able to show in the audit log.
 */
@Injectable()
export class ApprovalQueueService implements OnApplicationShutdown {
  private readonly connection: Redis;
  private readonly queue: Queue;
  private readonly rulesQueue: Queue;

  constructor(
    @Inject(APP_CONFIG) config: Env,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {
    this.connection = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue(APPROVAL_QUEUE, { connection: this.connection });
    this.rulesQueue = new Queue(RULES_QUEUE, { connection: this.connection });
  }

  async enqueue(changeRequestId: string): Promise<string | undefined> {
    const job = await this.queue.add(
      'execute',
      { changeRequestId },
      // One job per attempt: BullMQ ignores a job id that already exists, which made a
      // second execute silently do nothing after a failed first attempt.
      { jobId: `execute-${changeRequestId}-${Date.now()}`, removeOnComplete: 200, removeOnFail: 200, attempts: 1 },
    );
    this.logger.info({ changeRequestId, jobId: job.id }, 'approval job enqueued');
    return job.id;
  }

  async enqueueRuleEvaluation(adAccountId: string): Promise<string | undefined> {
    const job = await this.rulesQueue.add(
      'evaluate',
      { adAccountId },
      { jobId: `rules-${adAccountId}-${Date.now()}`, removeOnComplete: 50, removeOnFail: 50 },
    );
    this.logger.info({ adAccountId, jobId: job.id }, 'rule evaluation enqueued');
    return job.id;
  }

  async onApplicationShutdown(): Promise<void> {
    await this.queue.close();
    await this.rulesQueue.close();
    await this.connection.quit();
  }
}
