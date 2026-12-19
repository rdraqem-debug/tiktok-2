import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createDb, runMigrations, type DbHandle } from '@raqeem/db';
import { ReportingService } from '../src/reporting/reporting.service';
import { startTestDatabase, type TestDatabase } from './helpers/db';

/**
 * Acknowledgement is a real write: it flips alerts.acknowledged and records who
 * did it in audit_events. These run against a real Postgres so the transaction,
 * the conditional update and the audit row are the ones production would use.
 */

let database: TestDatabase;
let handle: DbHandle;
let service: ReportingService;
let accountId: string;
let otherAccountId: string;

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  handle = createDb(database.url, { max: 4 });
  service = new ReportingService(handle.db);
  accountId = `acct_${randomUUID().slice(0, 8)}`;
  otherAccountId = `acct_${randomUUID().slice(0, 8)}`;
  for (const id of [accountId, otherAccountId]) {
    const advertiser = `7${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    await handle.sql`
      insert into ad_accounts (id, tiktok_advertiser_id, name)
      values (${id}, ${advertiser}, 'Alert integration account')
    `;
  }
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

async function openAlert(account: string, title = 'low balance'): Promise<string> {
  const id = `alr_${randomUUID().slice(0, 8)}`;
  await handle.sql`
    insert into alerts (id, ad_account_id, kind, severity, title, body)
    values (${id}, ${account}, 'low_balance', 'warning', ${title}, 'balance under threshold')
  `;
  return id;
}

async function auditRows(alertId: string) {
  return handle.sql`
    select actor_id, action, before, after from audit_events
    where entity_type = 'alert' and entity_id = ${alertId}
    order by at
  `;
}

async function isOpen(alertId: string): Promise<boolean> {
  const rows = await handle.sql`select acknowledged from alerts where id = ${alertId}`;
  return rows[0].acknowledged === false;
}

describe('alert acknowledgement', () => {
  it('closes the alert and writes one audit row naming the actor', async () => {
    const id = await openAlert(accountId);
    expect(await isOpen(id)).toBe(true);

    const result = await service.acknowledgeAlert(accountId, id, 'user:demo@raqeem.sa', 'req-1');
    expect(result.acknowledged).toBe(true);
    expect(await isOpen(id)).toBe(false);

    const audit = await auditRows(id);
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBe('user:demo@raqeem.sa');
    expect(audit[0].action).toBe('alert.acknowledged');
    expect(audit[0].before).toEqual({ acknowledged: false });
    expect(audit[0].after.acknowledged).toBe(true);
  });

  it('is idempotent: a second acknowledgement writes nothing and still returns the alert', async () => {
    const id = await openAlert(accountId, 'spend anomaly');
    await service.acknowledgeAlert(accountId, id, 'user:demo@raqeem.sa');
    const again = await service.acknowledgeAlert(accountId, id, 'user:demo@raqeem.sa');

    expect(again.id).toBe(id);
    expect(again.acknowledged).toBe(true);
    expect(await auditRows(id)).toHaveLength(1);
  });

  it('lets exactly one of two simultaneous acknowledgements write the audit row', async () => {
    const id = await openAlert(accountId, 'sync failure');

    const [first, second] = await Promise.all([
      service.acknowledgeAlert(accountId, id, 'user:first'),
      service.acknowledgeAlert(accountId, id, 'user:second'),
    ]);

    expect(first.acknowledged).toBe(true);
    expect(second.acknowledged).toBe(true);
    expect(await auditRows(id)).toHaveLength(1);
  });

  it('refuses an alert that belongs to another account and leaves it open', async () => {
    const id = await openAlert(otherAccountId);
    await expect(service.acknowledgeAlert(accountId, id, 'user:demo@raqeem.sa')).rejects.toThrow();
    expect(await isOpen(id)).toBe(true);
    expect(await auditRows(id)).toHaveLength(0);
  });

  it('refuses an unknown alert', async () => {
    await expect(service.acknowledgeAlert(accountId, 'alr_missing', 'user:demo@raqeem.sa')).rejects.toThrow();
  });
});
