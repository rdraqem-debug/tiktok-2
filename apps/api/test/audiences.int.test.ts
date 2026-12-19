import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { AudiencesService } from '../src/audiences/audiences.service';
import { startTestDatabase, type TestDatabase } from './helpers/db';

/**
 * Audiences are two kinds of row in one table: our own drafts and the ones that
 * came from somewhere else. These run against a real Postgres so the
 * transaction, the read-only rule, the provenance of a size and the audit rows
 * are the ones production would use.
 */

let database: TestDatabase;
let handle: DbHandle;
let service: AudiencesService;
let accountId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  handle = createDb(database.url, { max: 4 });
  service = new AudiencesService(handle.db);
  accountId = `acct_${randomUUID().slice(0, 8)}`;
  const advertiser = `7${randomUUID().replace(/-/g, '').slice(0, 12)}`;
  await handle.sql`
    insert into ad_accounts (id, tiktok_advertiser_id, name)
    values (${accountId}, ${advertiser}, 'Audience integration account')
  `;
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

async function foreignAudience(origin: 'demo_seed' | 'unknown_legacy' | 'synced'): Promise<string> {
  const id = `aud_${randomUUID().slice(0, 8)}`;
  await handle.sql`
    insert into audiences (id, ad_account_id, name, kind, source, size, status, origin, size_history)
    values (${id}, ${accountId}, 'foreign row', 'custom', 'customer_file', 1200, 'ready', ${origin}, '[]'::jsonb)
  `;
  return id;
}

async function auditActions(entityId: string): Promise<string[]> {
  const rows = await handle.sql`
    select action from audit_events where entity_type = 'audience' and entity_id = ${entityId} order by at
  `;
  return rows.map((row: { action: string }) => row.action);
}

describe('audience definitions', () => {
  it('creates a local draft with no size at all, not a zero', async () => {
    const row = await service.create(
      accountId,
      { name: 'website visitors 30d', kind: 'custom', definition: { countries: ['SA'], ageMin: 18, ageMax: 44 } },
      'user:demo@raqeem.sa',
      'req-aud-1',
    );

    expect(row.origin).toBe('local');
    expect(row.status).toBe('draft');
    expect(row.size).toBeNull();
    expect(row.sizeHistory).toEqual([]);
    expect(row.refreshedAt).toBeNull();
    expect(row.excluded).toBe(false);
    expect(row.definition).toEqual({ countries: ['SA'], ageMin: 18, ageMax: 44 });
    expect(await auditActions(row.id)).toEqual(['audience.created']);
  });

  it('marks an exclusion audience as excluded when the caller does not say', async () => {
    const row = await service.create(accountId, { name: 'past buyers', kind: 'exclusion' }, 'user:demo@raqeem.sa');
    expect(row.excluded).toBe(true);
    expect(row.size).toBeNull();
  });

  it('edits a local draft and records what changed', async () => {
    const row = await service.create(accountId, { name: 'draft', kind: 'custom' }, 'user:demo@raqeem.sa');
    const updated = await service.update(
      accountId,
      row.id,
      { name: 'draft renamed', excluded: true, definition: { languages: ['ar'] } },
      'user:demo@raqeem.sa',
    );

    expect(updated.name).toBe('draft renamed');
    expect(updated.excluded).toBe(true);
    expect(updated.definition).toEqual({ languages: ['ar'] });
    expect(await auditActions(row.id)).toEqual(['audience.created', 'audience.updated']);
  });

  it.each(['demo_seed', 'unknown_legacy', 'synced'] as const)('refuses to edit a %s audience', async (origin) => {
    const id = await foreignAudience(origin);
    await expect(service.update(accountId, id, { name: 'hijacked' }, 'user:demo@raqeem.sa')).rejects.toThrow();

    const [row] = await handle.sql`select name, size, origin from audiences where id = ${id}`;
    expect(row.name).toBe('foreign row');
    expect(row.size).toBe(1200);
    expect(row.origin).toBe(origin);
    expect(await auditActions(id)).toEqual([]);
  });

  it('records a size as a manual observation with actor and day, one point per day', async () => {
    const row = await service.create(accountId, { name: 'measured', kind: 'custom' }, 'user:demo@raqeem.sa');

    const first = await service.recordSize(accountId, row.id, { size: 5000, day: '2026-12-17' }, 'user:demo@raqeem.sa');
    expect(first.size).toBe(5000);
    expect(first.sizeHistory).toHaveLength(1);
    expect(first.sizeHistory[0]).toMatchObject({
      day: '2026-12-17',
      size: 5000,
      source: 'manual_observation',
      actor: 'user:demo@raqeem.sa',
    });
    expect(first.refreshedAt).not.toBeNull();

    const second = await service.recordSize(accountId, row.id, { size: 6200, day: '2026-12-18' }, 'user:ops@raqeem.sa');
    expect(second.sizeHistory).toHaveLength(2);

    // A second observation on the same day replaces that day, it does not stack.
    const corrected = await service.recordSize(accountId, row.id, { size: 5800, day: '2026-12-18' }, 'user:ops@raqeem.sa');
    expect(corrected.sizeHistory).toHaveLength(2);
    expect(corrected.sizeHistory[1]).toMatchObject({ day: '2026-12-18', size: 5800, actor: 'user:ops@raqeem.sa' });
    expect(await auditActions(row.id)).toEqual([
      'audience.created',
      'audience.size_recorded',
      'audience.size_recorded',
      'audience.size_recorded',
    ]);
  });

  it('refuses an unknown audience', async () => {
    await expect(service.update(accountId, 'audience_missing', { name: 'x' }, 'user:demo@raqeem.sa')).rejects.toThrow();
  });
});
