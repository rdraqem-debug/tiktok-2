import { newEnforcer, newModelFromString, type Enforcer } from 'casbin';
import { ForbiddenError } from '../errors';
import type { Grant, GrantSource, PermissionDecision, PermissionRequest } from './types';

/**
 * Four dimensions in one matcher. `keyMatch` gives us `*` wildcards, so a grant
 * on (user, *, campaign.read, api) means "this user may read campaigns on every
 * account from the API" without enumerating accounts.
 *
 * Deny wins: the policy effect below is `allow && !deny`, which is Casbin's
 * deny-override, so revoking one account is a single row.
 */
const MODEL = `
[request_definition]
r = sub, obj, act, client

[policy_definition]
p = sub, obj, act, client, eft

[policy_effect]
e = some(where (p.eft == allow)) && !some(where (p.eft == deny))

[matchers]
m = keyMatch(r.sub, p.sub) && keyMatch(r.obj, p.obj) && keyMatch(r.act, p.act) && keyMatch(r.client, p.client)
`;

export interface PermissionEngineOptions {
  /** How long a loaded grant set is reused before it is read again. */
  cacheTtlMs?: number;
  now?: () => number;
}

export class PermissionEngine {
  private enforcer?: Enforcer;
  private loadedAt = 0;
  private readonly cacheTtlMs: number;
  private readonly now: () => number;

  constructor(
    private readonly source: GrantSource,
    options: PermissionEngineOptions = {},
  ) {
    this.cacheTtlMs = options.cacheTtlMs ?? 30_000;
    this.now = options.now ?? Date.now;
  }

  /** Replace the in-memory policy set. Called on load and whenever grants change. */
  async reload(): Promise<void> {
    const grants = await this.source.listGrants();
    const enforcer = await newEnforcer(newModelFromString(MODEL));
    const rows = grants.map((grant) => [
      grant.subject,
      grant.adAccount,
      grant.action,
      grant.client,
      grant.effect,
    ]);
    if (rows.length > 0) {
      await enforcer.addNamedPolicies('p', rows);
    }
    this.enforcer = enforcer;
    this.loadedAt = this.now();
  }

  async can(request: PermissionRequest): Promise<PermissionDecision> {
    if (!this.enforcer || this.now() - this.loadedAt > this.cacheTtlMs) {
      await this.reload();
    }
    const enforcer = this.enforcer;
    if (!enforcer) {
      return { allowed: false, reason: 'no policy loaded', matchedGrants: [] };
    }
    // Casbin returns a boolean, or a one-element array when the model has one
    // effect column; accept both without pretending to know which.
    const raw = (await enforcer.enforce(
      request.user,
      request.adAccount,
      request.action,
      request.client,
    )) as unknown as boolean | boolean[];
    const allowed = Array.isArray(raw) ? Boolean(raw[0]) : Boolean(raw);
    return {
      allowed: Boolean(allowed),
      reason: allowed ? 'matched allow grant' : 'no matching allow grant, or a deny overrides it',
      matchedGrants: [],
    };
  }

  async assertCan(request: PermissionRequest): Promise<void> {
    const decision = await this.can(request);
    if (!decision.allowed) {
      throw new ForbiddenError('Permission denied', {
        user: request.user,
        adAccount: request.adAccount,
        action: request.action,
        client: request.client,
      });
    }
  }
}

/** Static grant source, used by tests and by the CLI. */
export class InMemoryGrantSource implements GrantSource {
  constructor(private readonly grants: Grant[]) {}

  async listGrants(): Promise<Grant[]> {
    return this.grants;
  }
}
