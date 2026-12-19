import { Inject, Injectable } from '@nestjs/common';
import {
  adGroups,
  ads,
  audiences,
  campaigns,
  changeRequests,
  coupons,
  wallets,
  walletTransactions,
  type Database,
} from '@raqeem/db';
import { newId, ValidationError } from '@raqeem/shared';
import { and, eq } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { DB } from '../common/tokens';

const INTERNAL_ACTIONS = [
  'wallet.deposit',
  'coupon.create',
  'audience.create',
  // Edits on something past draft are ours to apply too: the row lives here and
  // publishing it to TikTok is a separate step that still waits for the connection.
  'campaign.edit',
  'adgroup.edit',
  'ad.edit',
];

export function isInternalAction(action: string): boolean {
  return INTERNAL_ACTIONS.includes(action);
}

/**
 * Some approved changes are ours to apply, not TikTok's: a wallet deposit, a
 * coupon or an audience lives in our database. They still go through the same
 * queue and the same audit trail, and they are applied here on approval.
 */
@Injectable()
export class InternalActionsService {
  constructor(
    @Inject(DB) private readonly database: Database,
    private readonly audit: AuditService,
  ) {}

  async apply(changeRequest: typeof changeRequests.$inferSelect, actor: string): Promise<Record<string, unknown>> {
    switch (changeRequest.action) {
      case 'wallet.deposit':
        return this.applyDeposit(changeRequest, actor);
      case 'coupon.create':
        return this.applyCoupon(changeRequest, actor);
      case 'audience.create':
        return this.applyAudience(changeRequest, actor);
      case 'campaign.edit':
        return this.applyCampaignEdit(changeRequest, actor);
      case 'adgroup.edit':
        return this.applyAdGroupEdit(changeRequest, actor);
      case 'ad.edit':
        return this.applyAdEdit(changeRequest, actor);
      default:
        throw new ValidationError(`No internal handler for ${changeRequest.action}`);
    }
  }

  private async applyDeposit(changeRequest: typeof changeRequests.$inferSelect, actor: string) {
    const amount = Number((changeRequest.payload as { amount?: number }).amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ValidationError('A deposit needs a positive amount');
    }
    const [wallet] = await this.database
      .select()
      .from(wallets)
      .where(eq(wallets.adAccountId, changeRequest.adAccountId))
      .limit(1);
    if (!wallet) throw new ValidationError('This account has no wallet');

    const before = Number(wallet.balance);
    const after = Number((before + amount).toFixed(2));
    await this.database
      .update(wallets)
      .set({ balance: String(after), updatedAt: new Date() })
      .where(eq(wallets.id, wallet.id));
    await this.database.insert(walletTransactions).values({
      id: newId('acct'),
      walletId: wallet.id,
      kind: 'deposit',
      amount: String(amount),
      balanceAfter: String(after),
      reference: String((changeRequest.payload as { reference?: string }).reference ?? changeRequest.id),
      note: changeRequest.reason,
      changeRequestId: changeRequest.id,
      createdBy: actor,
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'wallet.credited',
      entityType: 'account',
      entityId: changeRequest.adAccountId,
      adAccountId: changeRequest.adAccountId,
      before: { balance: String(before) },
      after: { balance: String(after) },
      metadata: { changeRequestId: changeRequest.id, amount },
    });
    return { balance: after };
  }

  private async applyCoupon(changeRequest: typeof changeRequests.$inferSelect, actor: string) {
    const payload = changeRequest.payload as {
      code?: string;
      name?: string;
      kind?: string;
      value?: number;
      maxRedemptions?: number;
    };
    if (!payload.code || !payload.value) throw new ValidationError('A coupon needs a code and a value');
    const id = newId('acct');
    await this.database.insert(coupons).values({
      id,
      adAccountId: changeRequest.adAccountId,
      code: payload.code,
      name: payload.name ?? payload.code,
      kind: payload.kind ?? 'percent',
      value: String(payload.value),
      maxRedemptions: payload.maxRedemptions ?? null,
      status: 'active',
      startsAt: new Date(),
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'coupon.created',
      entityType: 'account',
      entityId: id,
      adAccountId: changeRequest.adAccountId,
      after: { code: payload.code, value: payload.value },
      metadata: { changeRequestId: changeRequest.id },
    });
    return { couponId: id };
  }

  private async applyAudience(changeRequest: typeof changeRequests.$inferSelect, actor: string) {
    const payload = changeRequest.payload as { name?: string; kind?: string; source?: string; size?: number };
    if (!payload.name) throw new ValidationError('An audience needs a name');
    const id = newId('acct');
    await this.database.insert(audiences).values({
      id,
      adAccountId: changeRequest.adAccountId,
      name: payload.name,
      kind: payload.kind ?? 'custom',
      source: payload.source ?? 'manual',
      size: payload.size ?? 0,
      status: 'building',
      sizeHistory: [],
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'audience.created',
      entityType: 'account',
      entityId: id,
      adAccountId: changeRequest.adAccountId,
      after: { name: payload.name, kind: payload.kind },
      metadata: { changeRequestId: changeRequest.id },
    });
    return { audienceId: id };
  }

  /** The edit an approver said yes to, applied to the row it names and nothing else. */
  private async applyCampaignEdit(changeRequest: typeof changeRequests.$inferSelect, actor: string) {
    const payload = changeRequest.payload as { changes?: Record<string, unknown> };
    const changes = payload.changes ?? {};
    const targetId = changeRequest.targetId;
    if (!targetId) throw new ValidationError('A campaign edit needs a target');

    const [before] = await this.database
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, targetId), eq(campaigns.adAccountId, changeRequest.adAccountId)))
      .limit(1);
    if (!before) throw new ValidationError('الحملة لم تعد موجودة، فأُلغي التعديل');

    const patch: Record<string, unknown> = { updatedBy: changeRequest.requestedBy, updatedAt: new Date() };
    if (typeof changes.name === 'string') patch.name = changes.name;
    if (typeof changes.objective === 'string') patch.objective = changes.objective;
    if (changes.budget !== undefined && changes.budget !== null) patch.budget = String(changes.budget);
    if (typeof changes.budgetMode === 'string') patch.budgetMode = changes.budgetMode;
    if (changes.startsAt !== undefined) patch.startsAt = this.toDate(changes.startsAt);
    if (changes.endsAt !== undefined) patch.endsAt = this.toDate(changes.endsAt);
    if (typeof changes.destinationUrl === 'string') patch.destinationUrl = changes.destinationUrl;

    await this.database.update(campaigns).set(patch).where(eq(campaigns.id, targetId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.updated',
      entityType: 'campaign',
      entityId: targetId,
      adAccountId: changeRequest.adAccountId,
      before: { name: before.name, budget: before.budget, budgetMode: before.budgetMode },
      after: changes,
      metadata: { changeRequestId: changeRequest.id, requestedBy: changeRequest.requestedBy },
    });
    return { campaignId: targetId, changes };
  }

  private async applyAdGroupEdit(changeRequest: typeof changeRequests.$inferSelect, actor: string) {
    const payload = changeRequest.payload as { changes?: Record<string, unknown> };
    const changes = payload.changes ?? {};
    const targetId = changeRequest.targetId;
    if (!targetId) throw new ValidationError('An ad group edit needs a target');

    const [before] = await this.database
      .select()
      .from(adGroups)
      .where(and(eq(adGroups.id, targetId), eq(adGroups.adAccountId, changeRequest.adAccountId)))
      .limit(1);
    if (!before) throw new ValidationError('المجموعة الإعلانية لم تعد موجودة، فأُلغي التعديل');

    const patch: Record<string, unknown> = { updatedBy: changeRequest.requestedBy, updatedAt: new Date() };
    if (typeof changes.name === 'string') patch.name = changes.name;
    if (changes.budget !== undefined && changes.budget !== null) patch.budget = String(changes.budget);
    if (changes.targeting && typeof changes.targeting === 'object') patch.targeting = changes.targeting;

    await this.database.update(adGroups).set(patch).where(eq(adGroups.id, targetId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'adgroup.updated',
      entityType: 'ad_group',
      entityId: targetId,
      adAccountId: changeRequest.adAccountId,
      before: { name: before.name, targeting: before.targeting },
      after: changes,
      metadata: { changeRequestId: changeRequest.id, requestedBy: changeRequest.requestedBy },
    });
    return { adGroupId: targetId, changes };
  }

  private async applyAdEdit(changeRequest: typeof changeRequests.$inferSelect, actor: string) {
    const payload = changeRequest.payload as { changes?: Record<string, unknown> };
    const changes = payload.changes ?? {};
    const targetId = changeRequest.targetId;
    if (!targetId) throw new ValidationError('An ad edit needs a target');

    const [before] = await this.database
      .select()
      .from(ads)
      .where(and(eq(ads.id, targetId), eq(ads.adAccountId, changeRequest.adAccountId)))
      .limit(1);
    if (!before) throw new ValidationError('الإعلان لم يعد موجوداً، فأُلغي التعديل');

    const patch: Record<string, unknown> = { updatedBy: changeRequest.requestedBy, updatedAt: new Date() };
    if (typeof changes.name === 'string') patch.name = changes.name;
    if (changes.creative && typeof changes.creative === 'object') patch.creative = changes.creative;
    if (typeof changes.creativeAssetId === 'string') patch.creativeAssetId = changes.creativeAssetId;

    await this.database.update(ads).set(patch).where(eq(ads.id, targetId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'ad.updated',
      entityType: 'ad',
      entityId: targetId,
      adAccountId: changeRequest.adAccountId,
      before: { name: before.name, creative: before.creative },
      after: changes,
      metadata: { changeRequestId: changeRequest.id, requestedBy: changeRequest.requestedBy },
    });
    return { adId: targetId };
  }

  private toDate(value: unknown): Date | null {
    if (typeof value !== 'string' || value.length === 0) return null;
    const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
}
