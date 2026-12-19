import {
  ApprovalRequiredError,
  ForbiddenError,
  NotFoundError,
  ReadOnlyViolationError,
  type Env,
  type Logger,
  type PermissionEngine,
} from '@raqeem/shared';
import { auditEvents, changeRequestEvents, changeRequests, type Database } from '@raqeem/db';
import { eq } from 'drizzle-orm';
import { newId } from '@raqeem/shared';

export interface ApprovalExecutorDeps {
  db: Database;
  config: Env;
  permissions: PermissionEngine;
  logger: Logger;
  /** The only object in the system allowed to send a write to TikTok. */
  writer: { execute(changeRequest: typeof changeRequests.$inferSelect): Promise<Record<string, unknown>> };
}

/**
 * Executes an approved change request. Three gates stand between the queue and
 * TikTok, in this order:
 *  1. phase-one guard: if the deployment is read-only, nothing is written;
 *  2. status gate: only an `approved` row can execute, re-read from the database;
 *  3. permission gate: the worker's own identity must hold the execute grant.
 */
export class ApprovalExecutor {
  constructor(private readonly deps: ApprovalExecutorDeps) {}

  async run(changeRequestId: string): Promise<{ executed: boolean; reason?: string }> {
    const { db, config, permissions, logger, writer } = this.deps;

    const [row] = await db
      .select()
      .from(changeRequests)
      .where(eq(changeRequests.id, changeRequestId))
      .limit(1);
    if (!row) throw new NotFoundError(`Change request ${changeRequestId} not found`);

    if (config.PHASE_ONE_READ_ONLY) {
      await this.markFailed(changeRequestId, 'phase_one_read_only', row.adAccountId);
      logger.warn({ changeRequestId }, 'refused to execute: phase one is read-only');
      throw new ReadOnlyViolationError('Phase one is read-only: the executor will not call TikTok');
    }

    if (row.status !== 'approved') {
      throw new ApprovalRequiredError(`Change request is ${row.status}; only approved rows execute`);
    }

    const decision = await permissions.can({
      user: 'service:worker',
      adAccount: row.adAccountId,
      action: 'change_request.execute',
      client: 'worker',
    });
    if (!decision.allowed) {
      await this.markFailed(changeRequestId, 'worker_permission_denied', row.adAccountId);
      throw new ForbiddenError('The worker does not hold an execute grant for this account');
    }

    await db
      .update(changeRequests)
      .set({ status: 'executing', updatedAt: new Date() })
      .where(eq(changeRequests.id, changeRequestId));
    await db.insert(changeRequestEvents).values({
      id: newId('cr'),
      changeRequestId,
      actor: 'service:worker',
      event: 'executing',
      fromStatus: 'approved',
      toStatus: 'executing',
    });

    try {
      await writer.execute(row);
      await db
        .update(changeRequests)
        .set({ status: 'executed', executedAt: new Date(), updatedAt: new Date() })
        .where(eq(changeRequests.id, changeRequestId));
      await db.insert(changeRequestEvents).values({
        id: newId('cr'),
        changeRequestId,
        actor: 'service:worker',
        event: 'executed',
        fromStatus: 'executing',
        toStatus: 'executed',
      });
      await db.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'system',
        actorId: 'service:worker',
        action: 'change_request.executed',
        entityType: 'change_request',
        entityId: changeRequestId,
        adAccountId: row.adAccountId,
        before: { status: 'approved' },
        after: { status: 'executed' },
        metadata: { action: row.action, targetId: row.targetId },
      });
      return { executed: true };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown error';
      await this.markFailed(changeRequestId, reason, row.adAccountId);
      throw error;
    }
  }

  private async markFailed(changeRequestId: string, reason: string, adAccountId?: string): Promise<void> {
    const { db } = this.deps;
    await db
      .update(changeRequests)
      .set({ status: 'failed', failureReason: reason, updatedAt: new Date() })
      .where(eq(changeRequests.id, changeRequestId));
    await db.insert(changeRequestEvents).values({
      id: newId('cr'),
      changeRequestId,
      actor: 'service:worker',
      event: 'failed',
      toStatus: 'failed',
      note: reason,
    });
    // The audit trail is the guarantee: every attempt that reached the worker
    // leaves a row, whether it was refused or it failed on the way.
    await db.insert(auditEvents).values({
      id: newId('aud'),
      actorType: 'system',
      actorId: 'service:worker',
      action: reason === 'phase_one_read_only' ? 'change_request.refused' : 'change_request.failed',
      entityType: 'change_request',
      entityId: changeRequestId,
      adAccountId: adAccountId ?? null,
      before: { status: 'approved' },
      after: { status: 'failed' },
      metadata: { reason, phaseOneReadOnly: reason === 'phase_one_read_only' },
    });
  }
}
