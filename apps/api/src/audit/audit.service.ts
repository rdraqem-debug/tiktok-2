import { Inject, Injectable } from '@nestjs/common';
import { newId, type Logger } from '@raqeem/shared';
import { auditEvents, type Database } from '@raqeem/db';
import { and, desc, eq, gte } from 'drizzle-orm';
import { DB, LOGGER } from '../common/tokens';

export interface AuditInput {
  actorType: 'user' | 'rule' | 'agent' | 'system';
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  adAccountId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  requestId?: string;
}

export interface AuditQuery {
  entityType?: string;
  entityId?: string;
  adAccountId?: string;
  since?: Date;
  limit?: number;
}

/** Append-only. There is no update or delete method on purpose. */
@Injectable()
export class AuditService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  async record(input: AuditInput): Promise<string> {
    const id = newId('aud');
    await this.database.insert(auditEvents).values({
      id,
      actorType: input.actorType,
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      adAccountId: input.adAccountId ?? null,
      before: input.before ?? null,
      after: input.after ?? null,
      metadata: input.metadata ?? {},
      requestId: input.requestId ?? null,
    });
    this.logger.info(
      { auditId: id, action: input.action, entityType: input.entityType, entityId: input.entityId },
      'audit',
    );
    return id;
  }

  async list(query: AuditQuery = {}): Promise<Array<typeof auditEvents.$inferSelect>> {
    const filters = [];
    if (query.entityType) filters.push(eq(auditEvents.entityType, query.entityType));
    if (query.entityId) filters.push(eq(auditEvents.entityId, query.entityId));
    if (query.adAccountId) filters.push(eq(auditEvents.adAccountId, query.adAccountId));
    if (query.since) filters.push(gte(auditEvents.at, query.since));

    const where = filters.length > 0 ? and(...filters) : undefined;
    return this.database
      .select()
      .from(auditEvents)
      .where(where)
      .orderBy(desc(auditEvents.at))
      .limit(Math.min(query.limit ?? 100, 500));
  }
}
