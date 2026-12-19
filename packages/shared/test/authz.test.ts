import { describe, expect, it } from 'vitest';
import { InMemoryGrantSource, PermissionEngine, type Grant } from '../src/authz';

const grants: Grant[] = [
  {
    id: 'g1',
    subject: 'user:analyst',
    adAccount: '*',
    action: 'report.read',
    client: 'api',
    effect: 'allow',
  },
  {
    id: 'g2',
    subject: 'user:analyst',
    adAccount: '*',
    action: 'campaign.read',
    client: 'api',
    effect: 'allow',
  },
  {
    id: 'g3',
    subject: 'user:analyst',
    adAccount: 'acct_blocked',
    action: 'campaign.read',
    client: 'api',
    effect: 'deny',
  },
  {
    id: 'g4',
    subject: 'user:operator',
    adAccount: 'acct_1',
    action: 'change_request.create',
    client: 'worker',
    effect: 'allow',
  },
];

function engine(): PermissionEngine {
  return new PermissionEngine(new InMemoryGrantSource(grants));
}

describe('four-dimension permission engine', () => {
  it('allows a wildcard account grant on the matching action and client', async () => {
    const decision = await engine().can({
      user: 'user:analyst',
      adAccount: 'acct_1',
      action: 'report.read',
      client: 'api',
    });
    expect(decision.allowed).toBe(true);
  });

  it('denies an action that was never granted', async () => {
    const decision = await engine().can({
      user: 'user:analyst',
      adAccount: 'acct_1',
      action: 'change_request.approve',
      client: 'api',
    });
    expect(decision.allowed).toBe(false);
  });

  it('deny overrides a wildcard allow for one account', async () => {
    const e = engine();
    const blocked = await e.can({
      user: 'user:analyst',
      adAccount: 'acct_blocked',
      action: 'campaign.read',
      client: 'api',
    });
    const allowed = await e.can({
      user: 'user:analyst',
      adAccount: 'acct_1',
      action: 'campaign.read',
      client: 'api',
    });
    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });

  it('the client dimension is enforced, not decorative', async () => {
    const decision = await engine().can({
      user: 'user:operator',
      adAccount: 'acct_1',
      action: 'change_request.create',
      client: 'api',
    });
    expect(decision.allowed).toBe(false);
  });

  it('the account dimension is enforced, not decorative', async () => {
    const decision = await engine().can({
      user: 'user:operator',
      adAccount: 'acct_2',
      action: 'change_request.create',
      client: 'worker',
    });
    expect(decision.allowed).toBe(false);
  });

  it('reloads the policy set when the cache expires', async () => {
    let current: Grant[] = [];
    let clock = 0;
    const source = { listGrants: async () => current };
    const e = new PermissionEngine(source, { cacheTtlMs: 1000, now: () => clock });

    const before = await e.can({
      user: 'user:analyst',
      adAccount: 'acct_1',
      action: 'report.read',
      client: 'api',
    });
    expect(before.allowed).toBe(false);

    current = grants;
    clock = 500;
    const stillCached = await e.can({
      user: 'user:analyst',
      adAccount: 'acct_1',
      action: 'report.read',
      client: 'api',
    });
    expect(stillCached.allowed).toBe(false);

    clock = 2000;
    const afterReload = await e.can({
      user: 'user:analyst',
      adAccount: 'acct_1',
      action: 'report.read',
      client: 'api',
    });
    expect(afterReload.allowed).toBe(true);
  });

  it('assertCan throws a forbidden error with the request it refused', async () => {
    await expect(
      engine().assertCan({
        user: 'user:analyst',
        adAccount: 'acct_1',
        action: 'grant.write',
        client: 'api',
      }),
    ).rejects.toMatchObject({ code: 'forbidden', status: 403 });
  });
});
