import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { auditEvents, audiences, type Database } from '@raqeem/db';
import { and, eq } from 'drizzle-orm';
import { newId } from '@raqeem/shared';
import { DB } from '../common/tokens';

export interface AudienceDefinition {
  countries?: string[];
  languages?: string[];
  ageMin?: number;
  ageMax?: number;
  gender?: 'all' | 'male' | 'female';
  interests?: string[];
  customerFileCount?: number;
}

export interface CreateAudienceInput {
  name: string;
  kind: 'custom' | 'lookalike' | 'exclusion';
  excluded?: boolean;
  definition?: AudienceDefinition;
}

export interface UpdateAudienceInput {
  name?: string;
  kind?: 'custom' | 'lookalike' | 'exclusion';
  excluded?: boolean;
  definition?: AudienceDefinition;
}

export interface MeasuredSizeInput {
  size: number;
  day?: string;
}

/**
 * Two kinds of audience row share this table, and the code keeps them apart.
 *
 * origin 'local' is a definition we wrote here. It is a draft, it has no size
 * until somebody measures one, and nothing uploads it anywhere. Every other
 * origin - demo seed, unknown legacy, or a future verified sync - is read-only
 * here, because editing it would claim a change nobody made.
 *
 * A size is always an observation with a provenance: who recorded it, on what
 * day, and whether it was a manual count or a platform measurement. Nothing in
 * this service invents a number, and an unmeasured audience stays null.
 */
@Injectable()
export class AudiencesService {
  constructor(@Inject(DB) private readonly database: Database) {}

  async create(adAccountId: string, input: CreateAudienceInput, actor: string, requestId?: string) {
    const id = `audience_${randomUUID()}`;
    return this.database.transaction(async (tx) => {
      const [row] = await tx
        .insert(audiences)
        .values({
          id,
          adAccountId,
          name: input.name,
          kind: input.kind,
          origin: 'local',
          status: 'draft',
          excluded: input.excluded ?? input.kind === 'exclusion',
          definition: (input.definition ?? {}) as Record<string, unknown>,
          source: null,
          size: null,
          sizeHistory: [],
        })
        .returning();

      if (!row) throw new Error('the write returned no row');
      await tx.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'user',
        actorId: actor,
        action: 'audience.created',
        entityType: 'audience',
        entityId: id,
        adAccountId,
        before: null,
        after: { name: row.name, kind: row.kind, excluded: row.excluded, origin: row.origin, status: row.status },
        metadata: {},
        requestId: requestId ?? null,
      });
      return row;
    });
  }

  async update(adAccountId: string, audienceId: string, input: UpdateAudienceInput, actor: string, requestId?: string) {
    return this.database.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(audiences)
        .where(and(eq(audiences.id, audienceId), eq(audiences.adAccountId, adAccountId)))
        .limit(1);
      if (!existing) throw new NotFoundException('That audience is not on this account');
      if (existing.origin !== 'local') {
        throw new ConflictException('This audience is not ours to edit; it is read-only here');
      }

      const [row] = await tx
        .update(audiences)
        .set({
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.kind === undefined ? {} : { kind: input.kind }),
          ...(input.excluded === undefined ? {} : { excluded: input.excluded }),
          ...(input.definition === undefined ? {} : { definition: input.definition as Record<string, unknown> }),
          updatedAt: new Date(),
        })
        .where(and(eq(audiences.id, audienceId), eq(audiences.adAccountId, adAccountId)))
        .returning();

      if (!row) throw new Error('the write returned no row');
      await tx.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'user',
        actorId: actor,
        action: 'audience.updated',
        entityType: 'audience',
        entityId: audienceId,
        adAccountId,
        before: { name: existing.name, kind: existing.kind, excluded: existing.excluded, definition: existing.definition },
        after: { name: row.name, kind: row.kind, excluded: row.excluded, definition: row.definition },
        metadata: {},
        requestId: requestId ?? null,
      });
      return row;
    });
  }

  /**
   * Records a size a person actually observed. The entry keeps its own
   * provenance - manual observation, who recorded it, which day - so the history
   * can never be read as a platform measurement. A second observation on the
   * same day replaces that day's point instead of stacking a duplicate, and a
   * day nobody looked at simply has no point.
   */
  /**
   * Archive or restore. Archive is the only removal this table has: a row that
   * carries measurements and audit history is hidden, never deleted.
   */
  async setArchived(adAccountId: string, audienceId: string, archived: boolean, actor: string, requestId?: string) {
    return this.database.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(audiences)
        .where(and(eq(audiences.id, audienceId), eq(audiences.adAccountId, adAccountId)))
        .limit(1);
      if (!existing) throw new NotFoundException('That audience is not on this account');

      const [row] = await tx
        .update(audiences)
        .set({ archivedAt: archived ? new Date() : null, updatedAt: new Date() })
        .where(and(eq(audiences.id, audienceId), eq(audiences.adAccountId, adAccountId)))
        .returning();
      if (!row) throw new Error('the write returned no row');

      await tx.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'user',
        actorId: actor,
        action: archived ? 'audience.archived' : 'audience.restored',
        entityType: 'audience',
        entityId: audienceId,
        adAccountId,
        before: { archivedAt: existing.archivedAt ?? null },
        after: { archivedAt: archived ? new Date().toISOString() : null },
        metadata: {},
        requestId: requestId ?? null,
      });
      return row;
    });
  }

  async recordSize(adAccountId: string, audienceId: string, input: MeasuredSizeInput, actor: string, requestId?: string) {
    const day = input.day ?? new Date().toISOString().slice(0, 10);
    return this.database.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(audiences)
        .where(and(eq(audiences.id, audienceId), eq(audiences.adAccountId, adAccountId)))
        .limit(1);
      if (!existing) throw new NotFoundException('That audience is not on this account');

      const history = (existing.sizeHistory ?? []).filter((entry) => entry.day !== day);
      history.push({ day, size: input.size, source: 'manual_observation', actor, recordedAt: new Date().toISOString() });
      history.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));

      const [row] = await tx
        .update(audiences)
        .set({ size: input.size, sizeHistory: history, refreshedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(audiences.id, audienceId), eq(audiences.adAccountId, adAccountId)))
        .returning();

      if (!row) throw new Error('the write returned no row');
      await tx.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'user',
        actorId: actor,
        action: 'audience.size_recorded',
        entityType: 'audience',
        entityId: audienceId,
        adAccountId,
        before: { size: existing.size, day, previous: existing.sizeHistory?.find((entry) => entry.day === day)?.size ?? null },
        after: { size: input.size, day, source: 'manual_observation', points: history.length },
        metadata: {},
        requestId: requestId ?? null,
      });
      return row;
    });
  }
}
