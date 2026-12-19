import {
  agentMemories,
  auditEvents,
  changeRequestEvents,
  changeRequests,
  type Database,
} from '@raqeem/db';
import { newId } from '@raqeem/shared';
import { createHash } from 'node:crypto';
import { and, desc, eq, ilike } from 'drizzle-orm';
import type { AuditPort, MemoryPort, ProposalInput, ProposalPort } from './types';

/** Notes an employee keeps between runs. Scoped to the employee, never global. */
export function createDbMemory(db: Database): MemoryPort {
  return {
    async recall(employeeId, query, limit) {
      const base = and(eq(agentMemories.employeeId, employeeId));
      const where = query.trim().length > 0 ? and(base, ilike(agentMemories.content, `%${query.trim()}%`)) : base;
      const rows = await db
        .select()
        .from(agentMemories)
        .where(where)
        .orderBy(desc(agentMemories.createdAt))
        .limit(limit);
      return rows.map((row) => ({ key: row.key, content: row.content, createdAt: row.createdAt }));
    },
    async remember(employeeId, key, content, adAccountId) {
      await db.insert(agentMemories).values({
        id: newId('mem'),
        employeeId,
        key,
        content: content.slice(0, 4000),
        adAccountId: adAccountId ?? null,
      });
    },
  };
}

/**
 * The proposal port: the only way an employee's intent becomes a row that could
 * one day change an ad account. It writes the request, its first event and an
 * audit row, all as `pending`. It has no method that approves or executes.
 */
export function createDbProposer(db: Database): ProposalPort {
  return {
    async propose(input: ProposalInput, requestedBy: string) {
      const day = new Date().toISOString().slice(0, 10);
      const idempotencyKey = createHash('sha256')
        .update(JSON.stringify({ input, requestedBy, day }))
        .digest('hex');
      const existing = await db
        .select({ id: changeRequests.id })
        .from(changeRequests)
        .where(eq(changeRequests.idempotencyKey, idempotencyKey))
        .limit(1);
      const existingRow = existing[0];
      if (existingRow) return { changeRequestId: existingRow.id };

      const id = newId('cr');
      await db.insert(changeRequests).values({
        id,
        adAccountId: input.adAccountId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId ?? null,
        payload: input.payload,
        expectedImpact: input.expectedImpact,
        reason: input.reason,
        source: 'agent',
        sourceRef: requestedBy,
        status: 'pending',
        requestedBy,
        idempotencyKey,
      });
      await db.insert(changeRequestEvents).values({
        id: newId('cr'),
        changeRequestId: id,
        actor: requestedBy,
        event: 'created',
        toStatus: 'pending',
        note: `raised by ${requestedBy}`,
      });
      await db.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'agent',
        actorId: requestedBy,
        action: 'change_request.created',
        entityType: input.targetType,
        entityId: input.targetId ?? id,
        adAccountId: input.adAccountId,
        before: null,
        after: { status: 'pending', action: input.action, payload: input.payload },
        metadata: { changeRequestId: id, via: 'agent-tool' },
      });
      return { changeRequestId: id };
    },
  };
}

export function createDbAudit(db: Database): AuditPort {
  return {
    async record(input) {
      const id = newId('aud');
      await db.insert(auditEvents).values({
        id,
        actorType: 'agent',
        actorId: input.actorId,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId,
        adAccountId: input.adAccountId ?? null,
        before: null,
        after: input.after ?? null,
        metadata: input.metadata ?? {},
      });
      return id;
    },
  };
}
