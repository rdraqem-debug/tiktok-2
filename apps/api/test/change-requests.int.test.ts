import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createLogger } from '@raqeem/shared';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { AuditService } from '../src/audit/audit.service';
import { ChangeRequestsService } from '../src/change-requests/change-requests.service';
import { startTestDatabase, type TestDatabase } from './helpers/db';

let database: TestDatabase;
let handle: DbHandle;
let service: ChangeRequestsService;
let audit: AuditService;
let accountId: string;

const logger = createLogger({ service: 'api-test', level: 'silent' });

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  handle = createDb(database.url, { max: 2 });
  audit = new AuditService(handle.db, logger);
  service = new ChangeRequestsService(handle.db, audit);
  accountId = `acct_${randomUUID().slice(0, 8)}`;
  await handle.sql`
    insert into ad_accounts (id, tiktok_advertiser_id, name)
    values (${accountId}, ${`7${Date.now()}`}, 'Integration account')
  `;
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

function input(overrides: Record<string, unknown> = {}) {
  return {
    adAccountId: accountId,
    action: 'campaign.pause',
    targetType: 'campaign' as const,
    targetId: 'c1',
    payload: { operation_status: 'DISABLE' },
    expectedImpact: { spend_saved_per_day: 120 },
    reason: 'Daily spend is above the agreed guard',
    source: 'human' as const,
    ...overrides,
  };
}

describe('approval queue', () => {
  it('stores a change request as pending, with its source and expected impact', async () => {
    const created = await service.create(input({ idempotencyKey: `key-${randomUUID()}` }), 'user:analyst');
    expect(created.status).toBe('pending');
    expect(created.source).toBe('human');
    expect(created.expectedImpact).toEqual({ spend_saved_per_day: 120 });
    expect(created.decidedBy).toBeNull();
  });

  it('returns the same row for a repeated idempotency key', async () => {
    const key = `key-${randomUUID()}`;
    const first = await service.create(input({ idempotencyKey: key }), 'user:analyst');
    const second = await service.create(input({ idempotencyKey: key }), 'user:analyst');
    expect(second.id).toBe(first.id);
  });

  it('refuses a payload that looks like a credential', async () => {
    await expect(
      service.create(input({ payload: { access_token: 'should-not-travel' } }), 'user:analyst'),
    ).rejects.toMatchObject({ code: 'validation_failed' });
  });

  it('requires a different person to approve than the one who asked', async () => {
    const created = await service.create(input({ idempotencyKey: `key-${randomUUID()}` }), 'user:analyst');
    await expect(service.decide(created.id, 'approved', 'user:analyst')).rejects.toMatchObject({
      code: 'conflict',
    });
    const approved = await service.decide(created.id, 'approved', 'user:approver', 'looks right');
    expect(approved.status).toBe('approved');
    expect(approved.decidedBy).toBe('user:approver');
  });

  it('cannot decide the same request twice', async () => {
    const created = await service.create(input({ idempotencyKey: `key-${randomUUID()}` }), 'user:analyst');
    await service.decide(created.id, 'rejected', 'user:approver', 'no');
    await expect(service.decide(created.id, 'approved', 'user:approver')).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('writes an append-only history and an audit row for every transition', async () => {
    const created = await service.create(input({ idempotencyKey: `key-${randomUUID()}` }), 'user:analyst');
    await service.decide(created.id, 'approved', 'user:approver');

    const history = await service.history(created.id);
    expect(history.map((event) => event.event)).toEqual(['created', 'approved']);

    const auditRows = await audit.list({ adAccountId: accountId, limit: 20 });
    expect(auditRows.some((row) => row.action === 'change_request.created')).toBe(true);
    expect(auditRows.some((row) => row.action === 'change_request.approved')).toBe(true);
    const approvedRow = auditRows.find((row) => row.action === 'change_request.approved');
    expect(approvedRow?.before).toEqual({ status: 'pending' });
    expect(approvedRow?.after).toEqual({ status: 'approved' });
  });
});
