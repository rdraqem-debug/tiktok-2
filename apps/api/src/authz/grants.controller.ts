import { Body, Controller, Inject, Param, Post, Req } from '@nestjs/common';
import { permissionGrants, type Database } from '@raqeem/db';
import { PermissionEngine, ValidationError, newId } from '@raqeem/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Principal } from './identity.service';
import { RequirePermission } from './permissions.decorator';
import { AuditService } from '../audit/audit.service';
import { DB, PERMISSIONS } from '../common/tokens';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

const ACTIONS = [
  'report.read',
  'metric.read',
  'campaign.read',
  'campaign.write',
  'ad.read',
  'adgroup.read',
  'account.read',
  'audience.read',
  'audience.write',
  'coupon.read',
  'coupon.write',
  'wallet.read',
  'wallet.deposit',
  'email.read',
  'change_request.read',
  'change_request.create',
  'change_request.approve',
  'grant.read',
  'grant.write',
  'audit.read',
  'alert.write',
  'import.write',
  'integration.manage',
  'creative.write',
  'crm.pii.read',
  'message.send',
  'journey.read',
  'journey.write',
  'template.read',
  'template.write',
];

const CLIENTS = ['api', 'worker', 'mcp', 'cli'];

/**
 * The permission matrix is data, so the settings page can add and revoke a cell
 * instead of being a read-only picture of it. Every write lands in the audit log
 * with the actor, the cell, and the effect.
 */
@Controller('accounts/:adAccountId/grants')
export class GrantsController {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(PERMISSIONS) private readonly permissions: PermissionEngine,
  ) {}

  @Post()
  @RequirePermission({ action: 'grant.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async create(
    @Param('adAccountId') adAccountId: string,
    @Body() body: { subject?: string; action?: string; client?: string; effect?: string },
    @Req() request: AuthedRequest,
  ) {
    const subject = (body.subject ?? '').trim();
    if (!subject) throw new ValidationError('A grant needs a subject, such as user:someone@example.com');
    const action = String(body.action ?? '');
    if (!ACTIONS.includes(action)) throw new ValidationError('Unknown action');
    const client = String(body.client ?? 'api');
    if (!CLIENTS.includes(client)) throw new ValidationError('Unknown client surface');
    const effect = body.effect === 'deny' ? 'deny' : 'allow';

    const existing = await this.database
      .select()
      .from(permissionGrants)
      .where(
        and(
          eq(permissionGrants.subject, subject),
          eq(permissionGrants.adAccount, adAccountId),
          eq(permissionGrants.action, action),
          eq(permissionGrants.client, client),
          eq(permissionGrants.effect, effect as 'allow' | 'deny'),
        ),
      )
      .limit(1);
    if (existing.length > 0) {
      throw new ValidationError('That exact cell already exists on this account');
    }

    const id = newId('acct');
    await this.database.insert(permissionGrants).values({
      id,
      subject,
      adAccount: adAccountId,
      action,
      client,
      effect: effect as 'allow' | 'deny',
      createdBy: request.principal.id,
    });

    await this.audit.record({
      actorType: 'user',
      actorId: request.principal.id,
      action: 'grant.created',
      entityType: 'permission_grant',
      entityId: id,
      adAccountId,
      before: null,
      after: { subject, action, client, effect },
      metadata: {},
      requestId: request.id,
    });

    // A new grant has to be effective for the next request, not 30 seconds later.
    await this.permissions.reload();

    return { id, subject, action, client, effect };
  }

  @Post(':grantId/revoke')
  @RequirePermission({ action: 'grant.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async revoke(
    @Param('adAccountId') adAccountId: string,
    @Param('grantId') grantId: string,
    @Req() request: AuthedRequest,
  ) {
    const [grant] = await this.database
      .select()
      .from(permissionGrants)
      .where(and(eq(permissionGrants.id, grantId), eq(permissionGrants.adAccount, adAccountId)))
      .limit(1);
    if (!grant) throw new ValidationError('That grant is not on this account');
    if (grant.revokedAt) return { id: grantId, revoked: true, alreadyRevoked: true };

    const at = new Date();
    await this.database
      .update(permissionGrants)
      .set({ revokedAt: at })
      .where(and(eq(permissionGrants.id, grantId), isNull(permissionGrants.revokedAt)));

    await this.audit.record({
      actorType: 'user',
      actorId: request.principal.id,
      action: 'grant.revoked',
      entityType: 'permission_grant',
      entityId: grantId,
      adAccountId,
      before: { subject: grant.subject, action: grant.action, client: grant.client, effect: grant.effect },
      after: { revokedAt: at.toISOString() },
      metadata: {},
      requestId: request.id,
    });

    await this.permissions.reload();

    return { id: grantId, revoked: true, alreadyRevoked: false };
  }
}
