import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { createDb, DrizzleGrantSource, runMigrations, type DbHandle } from '../src';
import { permissionGrants } from '../src/schema';
import { startTestDatabase, type TestDatabase } from './helpers/db';

let database: TestDatabase;
let handle: DbHandle;

beforeAll(async () => {
  database = await startTestDatabase();
  await runMigrations(database.url);
  handle = createDb(database.url, { max: 2 });
}, 180_000);

afterAll(async () => {
  await handle?.close();
  await database?.stop();
});

describe('database schema', () => {
  it('creates every table the foundation needs', async () => {
    const result = await handle.sql<Array<{ table_name: string }>>`
      select table_name from information_schema.tables
      where table_schema = 'public' order by table_name
    `;
    const tables = result.map((row) => row.table_name);
    for (const expected of [
      'ad_account_credentials',
      'ad_accounts',
      'audit_events',
      'change_request_events',
      'change_requests',
      'clients',
      'metric_snapshots',
      'permission_grants',
      'rule_versions',
      'rules',
      'sync_cursors',
      'users',
      'webhook_events',
    ]) {
      expect(tables).toContain(expected);
    }
  });

  it('turns metric_snapshots into a TimescaleDB hypertable', async () => {
    const rows = await handle.sql<Array<{ hypertable_name: string }>>`
      select hypertable_name from timescaledb_information.hypertables
    `;
    expect(rows.map((row) => row.hypertable_name)).toContain('metric_snapshots');
  });

  it('enforces the unique idempotency key on change requests', async () => {
    await handle.sql`
      insert into ad_accounts (id, tiktok_advertiser_id, name)
      values ('acct_test', '7000000000000000001', 'Test account')
      on conflict (id) do nothing
    `;
    const insert = (id: string) => handle.sql`
      insert into change_requests
        (id, ad_account_id, action, target_type, payload, expected_impact, reason, source, requested_by, idempotency_key)
      values
        (${id}, 'acct_test', 'campaign.pause', 'campaign', '{}'::jsonb, '{}'::jsonb, 'test reason', 'human', 'user:a', 'same-key')
    `;
    await insert('cr_first');
    await expect(insert('cr_second')).rejects.toThrow();
  });

  it('loads only active grants for the permission engine', async () => {
    await handle.db.insert(permissionGrants).values([
      {
        id: 'grant_active',
        subject: 'user:analyst',
        adAccount: '*',
        action: 'report.read',
        client: 'api',
        effect: 'allow',
        createdBy: 'test',
      },
      {
        id: 'grant_revoked',
        subject: 'user:analyst',
        adAccount: '*',
        action: 'campaign.read',
        client: 'api',
        effect: 'allow',
        createdBy: 'test',
        revokedAt: new Date(),
      },
    ]);

    const grants = await new DrizzleGrantSource(handle.db).listGrants();
    const ids = grants.map((grant) => grant.id);
    expect(ids).toContain('grant_active');
    expect(ids).not.toContain('grant_revoked');
  });

  it('reports the TimescaleDB extension version', async () => {
    const rows = await handle.db.execute(sql`select extversion from pg_extension where extname = 'timescaledb'`);
    expect(rows.length).toBeGreaterThan(0);
  });
});
