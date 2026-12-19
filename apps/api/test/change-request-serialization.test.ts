import { describe, expect, it } from 'vitest';
import { serializeChangeRequest, type ChangeRequestRow } from '../src/change-requests/change-requests.service';

function row(overrides: Partial<ChangeRequestRow> = {}): ChangeRequestRow {
  return {
    id: 'cr_1',
    adAccountId: 'acct1',
    action: 'campaign.pause',
    targetType: 'campaign',
    targetId: 'cmp_1',
    payload: { status: 'PAUSED' },
    expectedImpact: { spendSaved: 120 },
    reason: 'stop a losing campaign',
    source: 'human',
    sourceRef: null,
    status: 'failed',
    requestedBy: 'user-1',
    requestedAt: new Date('2026-12-18T20:00:00Z'),
    decidedBy: 'user-2',
    decidedAt: new Date('2026-12-18T20:05:00Z'),
    decisionNote: 'approved',
    executedAt: null,
    failureReason: 'phase_one_read_only',
    idempotencyKey: 'key-1',
    updatedAt: new Date('2026-12-18T20:06:00Z'),
    ...overrides,
  } as ChangeRequestRow;
}

describe('change request serialization', () => {
  it('maps failureReason explicitly instead of relying on the row shape', () => {
    const payload = serializeChangeRequest(row());
    expect(payload).toHaveProperty('failureReason', 'phase_one_read_only');
    expect(JSON.parse(JSON.stringify(payload)).failureReason).toBe('phase_one_read_only');
  });

  it('sends null when the request did not fail', () => {
    const payload = serializeChangeRequest(row({ status: 'executed', failureReason: null }));
    expect(payload.failureReason).toBeNull();
  });

  it('keeps a reason code intact so the UI decides what to show', () => {
    const payload = serializeChangeRequest(row({ failureReason: 'worker_permission_denied' }));
    expect(payload.failureReason).toBe('worker_permission_denied');
  });

  it('does not leak columns the screen does not need', () => {
    const payload = serializeChangeRequest(row());
    expect(payload).not.toHaveProperty('idempotencyKey');
    expect(payload).not.toHaveProperty('decisionNote');
  });
});
