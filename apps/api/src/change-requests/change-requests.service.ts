import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  adAccounts,
  changeRequestEvents,
  changeRequests,
  type Database,
} from '@raqeem/db';
import { ConflictError, newId, NotFoundError, ValidationError } from '@raqeem/shared';
import { maySelfApprove } from './decide-policy';
import { and, desc, eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { InternalActionsService, isInternalAction } from '../internal-actions/internal-actions.service';
import { DB } from '../common/tokens';
import { rejectSecrets, type CreateChangeRequestInput } from './schemas';

export type ChangeRequestRow = typeof changeRequests.$inferSelect;

/** The fields the approvals screen renders. failureReason is mapped explicitly so the
 *  UI never has to guess whether the API sends it, and so a schema change cannot
 *  silently drop it. */
export interface ChangeRequestResponse {
  id: string;
  adAccountId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  reason: string;
  source: ChangeRequestRow['source'];
  status: ChangeRequestRow['status'];
  failureReason: string | null;
  requestedBy: string;
  requestedAt: Date;
  decidedBy: string | null;
  decidedAt: Date | null;
  expectedImpact: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export function serializeChangeRequest(row: ChangeRequestRow): ChangeRequestResponse {
  return {
    id: row.id,
    adAccountId: row.adAccountId,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId ?? null,
    reason: row.reason,
    source: row.source,
    status: row.status,
    failureReason: row.failureReason ?? null,
    requestedBy: row.requestedBy,
    requestedAt: row.requestedAt,
    decidedBy: row.decidedBy ?? null,
    decidedAt: row.decidedAt ?? null,
    expectedImpact: row.expectedImpact,
    payload: row.payload,
  };
}

/**
 * The approval queue. Every write to TikTok is a row here first: the source is
 * recorded (human, rule or agent), the exact payload is frozen before approval,
 * and the expected impact is written down while it is still a prediction.
 */
@Injectable()
export class ChangeRequestsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    private readonly audit: AuditService,
    private readonly internalActions: InternalActionsService,
  ) {}

  async create(input: CreateChangeRequestInput, actor: string, requestId?: string): Promise<ChangeRequestRow> {
    try {
      rejectSecrets(input.payload);
    } catch (error) {
      throw new ValidationError(error instanceof Error ? error.message : 'invalid payload');
    }

    const idempotencyKey =
      input.idempotencyKey ??
      createHash('sha256')
        .update(JSON.stringify({ ...input, idempotencyKey: undefined }))
        .digest('hex');

    const existing = await this.database
      .select()
      .from(changeRequests)
      .where(eq(changeRequests.idempotencyKey, idempotencyKey))
      .limit(1);
    if (existing[0]) {
      return existing[0];
    }

    const id = newId('cr');
    const [row] = await this.database
      .insert(changeRequests)
      .values({
        id,
        adAccountId: input.adAccountId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        payload: input.payload,
        expectedImpact: input.expectedImpact,
        reason: input.reason,
        source: input.source,
        sourceRef: input.sourceRef ?? null,
        status: 'pending',
        requestedBy: actor,
        idempotencyKey,
      })
      .returning();
    if (!row) throw new ConflictError('Change request was not created');

    await this.database.insert(changeRequestEvents).values({
      id: newId('cr'),
      changeRequestId: id,
      actor,
      event: 'created',
      toStatus: 'pending',
      note: input.reason,
    });

    await this.audit.record({
      actorType: input.source === 'human' ? 'user' : input.source,
      actorId: actor,
      action: 'change_request.created',
      entityType: input.targetType,
      entityId: input.targetId ?? id,
      adAccountId: input.adAccountId,
      before: null,
      after: { status: 'pending', action: input.action, payload: input.payload },
      metadata: { changeRequestId: id },
      requestId,
    });

    return row;
  }

  async decide(
    id: string,
    decision: 'approved' | 'rejected',
    actor: string,
    note?: string,
    requestId?: string,
  ): Promise<ChangeRequestRow> {
    const [current] = await this.database
      .select()
      .from(changeRequests)
      .where(eq(changeRequests.id, id))
      .limit(1);
    if (!current) throw new NotFoundError('Change request not found');
    if (current.status !== 'pending') {
      throw new ConflictError(`Change request is ${current.status}, not pending`);
    }
    if (current.requestedBy === actor) {
      // The account owner may approve their own request; nobody else may.
      const [account] = await this.database
        .select({ ownerSubject: adAccounts.ownerSubject })
        .from(adAccounts)
        .where(eq(adAccounts.id, current.adAccountId))
        .limit(1);
      if (!maySelfApprove(actor, current.requestedBy, account?.ownerSubject)) {
        throw new ConflictError('A change request must be approved by someone other than its author');
      }
    }

    const [updated] = await this.database
      .update(changeRequests)
      .set({
        status: decision,
        decidedBy: actor,
        decidedAt: new Date(),
        decisionNote: note ?? null,
        updatedAt: new Date(),
      })
      .where(and(eq(changeRequests.id, id), eq(changeRequests.status, 'pending')))
      .returning();
    if (!updated) throw new ConflictError('Change request changed while it was being decided');

    await this.database.insert(changeRequestEvents).values({
      id: newId('cr'),
      changeRequestId: id,
      actor,
      event: decision,
      fromStatus: 'pending',
      toStatus: decision,
      note: note ?? null,
    });

    // Internal actions (wallet, coupon, audience) are ours to apply, so approval
    // is the execution: they are applied here and the row moves to executed.
    if (decision === 'approved' && isInternalAction(updated.action)) {
      let result: Record<string, unknown>;
      try {
        result = await this.internalActions.apply(updated, actor);
      } catch (error) {
        // The target may be gone, or the change no longer valid. Say so on the
        // request instead of leaving it approved with nothing applied.
        return this.markFailed(updated, actor, error, requestId);
      }
      const [executed] = await this.database
        .update(changeRequests)
        .set({ status: 'executed', executedAt: new Date(), updatedAt: new Date() })
        .where(eq(changeRequests.id, id))
        .returning();
      await this.database.insert(changeRequestEvents).values({
        id: newId('cr'),
        changeRequestId: id,
        actor,
        event: 'executed',
        fromStatus: 'approved',
        toStatus: 'executed',
        note: JSON.stringify(result).slice(0, 500),
      });
      await this.audit.record({
        actorType: 'user',
        actorId: actor,
        action: `change_request.${decision}`,
        entityType: current.targetType,
        entityId: current.targetId ?? id,
        adAccountId: current.adAccountId,
        before: { status: current.status },
        after: { status: 'executed' },
        metadata: { changeRequestId: id, note },
        requestId,
      });
      if (executed) return executed;
    }

    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: `change_request.${decision}`,
      entityType: current.targetType,
      entityId: current.targetId ?? id,
      adAccountId: current.adAccountId,
      before: { status: current.status },
      after: { status: decision },
      metadata: { changeRequestId: id, note },
      requestId,
    });

    return updated;
  }

  private async markFailed(
    row: ChangeRequestRow,
    actor: string,
    error: unknown,
    requestId?: string,
  ): Promise<ChangeRequestRow> {
    const reason = error instanceof Error ? error.message : 'تعذّر تطبيق التغيير';
    const now = new Date();
    const [failed] = await this.database
      .update(changeRequests)
      .set({ status: 'failed', failureReason: reason.slice(0, 500), updatedAt: now })
      .where(eq(changeRequests.id, row.id))
      .returning();
    await this.database.insert(changeRequestEvents).values({
      id: newId('cr'),
      changeRequestId: row.id,
      actor,
      event: 'failed',
      fromStatus: 'approved',
      toStatus: 'failed',
      note: reason.slice(0, 500),
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'change_request.failed',
      entityType: row.targetType,
      entityId: row.targetId ?? row.id,
      adAccountId: row.adAccountId,
      before: { status: 'approved' },
      after: { status: 'failed' },
      metadata: { changeRequestId: row.id, reason: reason.slice(0, 300) },
      requestId,
    });
    return failed ?? row;
  }

  async get(id: string): Promise<ChangeRequestRow> {
    const [row] = await this.database
      .select()
      .from(changeRequests)
      .where(eq(changeRequests.id, id))
      .limit(1);
    if (!row) throw new NotFoundError('Change request not found');
    return row;
  }

  async history(id: string): Promise<Array<typeof changeRequestEvents.$inferSelect>> {
    return this.database
      .select()
      .from(changeRequestEvents)
      .where(eq(changeRequestEvents.changeRequestId, id))
      .orderBy(changeRequestEvents.at);
  }

  async list(filters: { adAccountId?: string; status?: ChangeRequestRow['status']; limit: number }): Promise<
    ChangeRequestRow[]
  > {
    const conditions = [];
    if (filters.adAccountId) conditions.push(eq(changeRequests.adAccountId, filters.adAccountId));
    if (filters.status) conditions.push(eq(changeRequests.status, filters.status));
    return this.database
      .select()
      .from(changeRequests)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(changeRequests.requestedAt))
      .limit(filters.limit);
  }
}
