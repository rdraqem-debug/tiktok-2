import { describe, expect, it, vi } from 'vitest';
import { InMemoryGrantSource, PermissionEngine, loadConfig } from '@raqeem/shared';
import { ApprovalExecutor } from '../src/processors/approval-executor';

function fakeDb(row: Record<string, unknown> | undefined) {
  const updates: Array<Record<string, unknown>> = [];
  const inserts: Array<Record<string, unknown>> = [];
  const db = {
    select: () => ({
      from: () => ({
        where: () => ({
          limit: async () => (row ? [row] : []),
        }),
      }),
    }),
    update: () => ({
      set: (values: Record<string, unknown>) => ({
        where: async () => {
          updates.push(values);
        },
      }),
    }),
    insert: () => ({
      values: async (values: Record<string, unknown>) => {
        inserts.push(values);
      },
    }),
  };
  return { db, updates, inserts };
}

const logger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
} as never;

const approvedRow = {
  id: 'cr_1',
  adAccountId: 'acct_1',
  action: 'campaign.pause',
  targetType: 'campaign',
  targetId: 'c1',
  payload: { operation_status: 'DISABLE' },
  expectedImpact: { spend_saved_per_day: 100 },
  reason: 'overspend',
  source: 'human',
  status: 'approved',
  requestedBy: 'user:a',
  idempotencyKey: 'k1',
};

describe('approval executor', () => {
  it('refuses to write anything while the deployment is read-only', async () => {
    const { db, updates } = fakeDb(approvedRow);
    const executor = new ApprovalExecutor({
      db: db as never,
      config: loadConfig({ PHASE_ONE_READ_ONLY: 'true' }),
      permissions: new PermissionEngine(new InMemoryGrantSource([])),
      logger,
      writer: { execute: vi.fn() },
    });

    await expect(executor.run('cr_1')).rejects.toMatchObject({ code: 'read_only_violation' });
    expect(updates.some((values) => values.status === 'failed')).toBe(true);
  });

  it('refuses a row that was never approved, even with writes enabled', async () => {
    const { db } = fakeDb({ ...approvedRow, status: 'pending' });
    const executor = new ApprovalExecutor({
      db: db as never,
      config: loadConfig({ PHASE_ONE_READ_ONLY: 'false' }),
      permissions: new PermissionEngine(new InMemoryGrantSource([])),
      logger,
      writer: { execute: vi.fn() },
    });

    await expect(executor.run('cr_1')).rejects.toMatchObject({ code: 'approval_required' });
  });

  it('requires the worker itself to hold an execute grant', async () => {
    const { db } = fakeDb(approvedRow);
    const executor = new ApprovalExecutor({
      db: db as never,
      config: loadConfig({ PHASE_ONE_READ_ONLY: 'false' }),
      permissions: new PermissionEngine(new InMemoryGrantSource([])),
      logger,
      writer: { execute: vi.fn() },
    });

    await expect(executor.run('cr_1')).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('executes only when read-only is off, the row is approved and the grant exists', async () => {
    const { db, updates } = fakeDb(approvedRow);
    const writer = { execute: vi.fn(async () => ({ ok: true })) };
    const executor = new ApprovalExecutor({
      db: db as never,
      config: loadConfig({ PHASE_ONE_READ_ONLY: 'false' }),
      permissions: new PermissionEngine(
        new InMemoryGrantSource([
          {
            id: 'g',
            subject: 'service:worker',
            adAccount: 'acct_1',
            action: 'change_request.execute',
            client: 'worker',
            effect: 'allow',
          },
        ]),
      ),
      logger,
      writer,
    });

    const result = await executor.run('cr_1');
    expect(result.executed).toBe(true);
    expect(writer.execute).toHaveBeenCalledOnce();
    expect(updates.at(-1)).toMatchObject({ status: 'executed' });
  });
});
