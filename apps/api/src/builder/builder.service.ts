import { Inject, Injectable } from '@nestjs/common';
import {
  adGroups,
  ads,
  audiences,
  campaigns,
  changeRequestEvents,
  changeRequests,
  type Database,
} from '@raqeem/db';
import { NotFoundError, ValidationError, newId } from '@raqeem/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { AuditService } from '../audit/audit.service';
import { ChangeRequestsService } from '../change-requests/change-requests.service';
import { DB } from '../common/tokens';
import { LibraryService } from '../library/library.service';
import type { AdGroupInput, AdInput, CampaignInput, CampaignPatch } from './builder.schemas';

type TargetType = 'campaign' | 'ad_group' | 'ad';

/**
 * The campaign builder: every method writes a row in the tables the sync job
 * already owns, stamps who wrote it and when, and leaves an audit entry.
 *
 * Two rules decide where a write lands:
 *   - a DRAFT is still being assembled, so it is edited in place;
 *   - anything past draft (READY, or a campaign that already lives on TikTok)
 *     is a commitment, so an edit becomes a change request and is applied only
 *     when a second person approves it.
 * Publishing is a change request too: the portal never calls TikTok itself.
 */
@Injectable()
export class BuilderService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(ChangeRequestsService) private readonly changeRequests: ChangeRequestsService,
    @Inject(LibraryService) private readonly library: LibraryService,
  ) {}

  private async campaignOf(adAccountId: string, campaignId: string) {
    const [row] = await this.database
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.adAccountId, adAccountId)))
      .limit(1);
    if (!row) throw new NotFoundError('الحملة غير موجودة على هذا الحساب');
    return row;
  }

  private async groupOf(adAccountId: string, adGroupId: string) {
    const [row] = await this.database
      .select()
      .from(adGroups)
      .where(and(eq(adGroups.id, adGroupId), eq(adGroups.adAccountId, adAccountId)))
      .limit(1);
    if (!row) throw new NotFoundError('المجموعة الإعلانية غير موجودة على هذا الحساب');
    return row;
  }

  private async adOf(adAccountId: string, adId: string) {
    const [row] = await this.database
      .select()
      .from(ads)
      .where(and(eq(ads.id, adId), eq(ads.adAccountId, adAccountId)))
      .limit(1);
    if (!row) throw new NotFoundError('الإعلان غير موجود على هذا الحساب');
    return row;
  }

  /** The campaign a group or an ad belongs to decides whether an edit is a draft edit. */
  private async campaignStatusOf(adAccountId: string, campaignId: string): Promise<string> {
    const campaign = await this.campaignOf(adAccountId, campaignId);
    return campaign.status;
  }

  private asDate(value: string | null | undefined): Date | null {
    if (!value) return null;
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private copyName(name: string): string {
    const copy = `${name} — نسخة`;
    return copy.length <= 120 ? copy : copy.slice(0, 120);
  }

  /**
   * An edit on something past draft is a request, not a write. The exact change
   * and the values it replaces are frozen in the payload, so the approver sees
   * what will happen and the executor applies that and nothing else.
   */
  private async requestEdit(
    input: {
      adAccountId: string;
      action: 'campaign.edit' | 'adgroup.edit' | 'ad.edit';
      targetType: TargetType;
      targetId: string;
      targetName: string;
      changes: Record<string, unknown>;
      before: Record<string, unknown>;
    },
    actor: string,
    requestId?: string,
  ) {
    if (Object.keys(input.changes).length === 0) {
      throw new ValidationError('لا تغيير في الطلب');
    }
    const created = await this.changeRequests.create(
      {
        adAccountId: input.adAccountId,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        payload: {
          target: { type: input.targetType, id: input.targetId, name: input.targetName },
          changes: input.changes,
          before: input.before,
        },
        expectedImpact: { note: 'تعديل على عنصر قائم؛ لا يُطبَّق قبل موافقة ثانية' },
        reason: `تعديل ${input.targetName}`,
        source: 'human',
      },
      actor,
      requestId,
    );
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: `${input.action}_requested`,
      entityType: input.targetType,
      entityId: input.targetId,
      adAccountId: input.adAccountId,
      before: input.before,
      after: { changes: input.changes },
      metadata: { changeRequestId: created.id },
      requestId,
    });
    return {
      id: input.targetId,
      pending: true,
      changeRequestId: created.id,
      status: created.status,
      message: 'التعديل في قائمة الموافقات، ويُطبَّق بعد موافقة شخص آخر',
    };
  }

  async createCampaign(adAccountId: string, input: CampaignInput, actor: string, requestId?: string) {
    if (input.startsAt && input.endsAt && input.endsAt < input.startsAt) {
      throw new ValidationError('تاريخ النهاية قبل تاريخ البداية');
    }
    const id = newId('camp');
    const now = new Date();
    await this.database.insert(campaigns).values({
      id,
      adAccountId,
      name: input.name,
      objective: input.objective,
      status: 'DRAFT',
      budgetMode: input.budgetMode,
      budget: String(input.budget),
      startsAt: this.asDate(input.startsAt),
      endsAt: this.asDate(input.endsAt),
      destinationUrl: input.destinationUrl,
      source: 'portal',
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
      syncedAt: now,
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.created',
      entityType: 'campaign',
      entityId: id,
      adAccountId,
      before: null,
      after: {
        name: input.name,
        objective: input.objective,
        budget: input.budget,
        budgetMode: input.budgetMode,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        destinationUrl: input.destinationUrl,
        status: 'DRAFT',
      },
      metadata: {},
      requestId,
    });
    return { id };
  }

  async updateCampaign(adAccountId: string, campaignId: string, input: CampaignPatch, actor: string, requestId?: string) {
    const before = await this.campaignOf(adAccountId, campaignId);
    if (input.startsAt && input.endsAt && input.endsAt < input.startsAt) {
      throw new ValidationError('تاريخ النهاية قبل تاريخ البداية');
    }
    if (input.startsAt !== undefined && input.endsAt === undefined && before.endsAt && input.startsAt) {
      if (input.startsAt > before.endsAt.toISOString().slice(0, 10)) {
        throw new ValidationError('تاريخ البداية بعد تاريخ النهاية');
      }
    }

    const changes: Record<string, unknown> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.objective !== undefined) changes.objective = input.objective;
    if (input.budget !== undefined) changes.budget = input.budget;
    if (input.budgetMode !== undefined) changes.budgetMode = input.budgetMode;
    if (input.startsAt !== undefined) changes.startsAt = input.startsAt || null;
    if (input.endsAt !== undefined) changes.endsAt = input.endsAt || null;
    if (input.destinationUrl !== undefined) changes.destinationUrl = input.destinationUrl;

    if (before.status !== 'DRAFT') {
      return this.requestEdit(
        {
          adAccountId,
          action: 'campaign.edit',
          targetType: 'campaign',
          targetId: campaignId,
          targetName: before.name,
          changes,
          before: {
            name: before.name,
            objective: before.objective,
            budget: before.budget,
            budgetMode: before.budgetMode,
            startsAt: before.startsAt ? before.startsAt.toISOString().slice(0, 10) : null,
            endsAt: before.endsAt ? before.endsAt.toISOString().slice(0, 10) : null,
            destinationUrl: before.destinationUrl,
            status: before.status,
          },
        },
        actor,
        requestId,
      );
    }

    const patch: Record<string, unknown> = { updatedBy: actor, updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.objective !== undefined) patch.objective = input.objective;
    if (input.budget !== undefined) patch.budget = String(input.budget);
    if (input.budgetMode !== undefined) patch.budgetMode = input.budgetMode;
    if (input.startsAt !== undefined) patch.startsAt = this.asDate(input.startsAt);
    if (input.endsAt !== undefined) patch.endsAt = this.asDate(input.endsAt);
    if (input.destinationUrl !== undefined) patch.destinationUrl = input.destinationUrl;

    await this.database.update(campaigns).set(patch).where(eq(campaigns.id, campaignId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.updated',
      entityType: 'campaign',
      entityId: campaignId,
      adAccountId,
      before: { name: before.name, objective: before.objective, budget: before.budget, status: before.status },
      after: patch as Record<string, unknown>,
      metadata: {},
      requestId,
    });
    return { id: campaignId, updated: true };
  }

  /**
   * A pending request belongs to the row it names. Deleting a campaign, a group
   * or an ad cancels those requests in the same call, so the approvals queue
   * never carries a request for something that no longer exists.
   */
  private async cancelPendingRequests(
    adAccountId: string,
    targets: Array<{ type: TargetType; id: string }>,
    actor: string,
    reason: string,
    requestId?: string,
  ): Promise<string[]> {
    if (targets.length === 0) return [];
    const pending = await this.database
      .select()
      .from(changeRequests)
      .where(
        and(
          eq(changeRequests.adAccountId, adAccountId),
          eq(changeRequests.status, 'pending'),
          inArray(
            changeRequests.targetId,
            targets.map((target) => target.id),
          ),
        ),
      );
    const wanted = new Set(targets.map((target) => `${target.type}:${target.id}`));
    const matching = pending.filter((request) => wanted.has(`${request.targetType}:${request.targetId ?? ''}`));
    if (matching.length === 0) return [];

    const now = new Date();
    for (const request of matching) {
      await this.database
        .update(changeRequests)
        .set({
          status: 'canceled',
          decidedBy: actor,
          decidedAt: now,
          decisionNote: reason,
          updatedAt: now,
        })
        .where(and(eq(changeRequests.id, request.id), eq(changeRequests.status, 'pending')));
      await this.database.insert(changeRequestEvents).values({
        id: newId('cr'),
        changeRequestId: request.id,
        actor,
        event: 'canceled',
        fromStatus: 'pending',
        toStatus: 'canceled',
        note: reason,
      });
    }
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'change_request.canceled',
      entityType: targets[0]!.type,
      entityId: targets[0]!.id,
      adAccountId,
      before: { pending: matching.map((request) => request.id) },
      after: { canceled: matching.length },
      metadata: { reason, requestId },
      requestId,
    });
    return matching.map((request) => request.id);
  }

  async deleteCampaign(adAccountId: string, campaignId: string, actor: string, requestId?: string) {
    const before = await this.campaignOf(adAccountId, campaignId);
    if (before.status === 'ENABLE' || before.status === 'DISABLE') {
      throw new ValidationError('حملة قائمة على تيك توك لا تُحذف من هنا');
    }
    const groups = await this.database.select().from(adGroups).where(eq(adGroups.campaignId, campaignId));
    const groupIds = groups.map((group) => group.id);
    const adIds =
      groupIds.length > 0
        ? (await this.database.select().from(ads).where(inArray(ads.adGroupId, groupIds))).map((ad) => ad.id)
        : [];
    const canceled = await this.cancelPendingRequests(
      adAccountId,
      [
        { type: 'campaign' as const, id: campaignId },
        ...groupIds.map((id) => ({ type: 'ad_group' as const, id })),
        ...adIds.map((id) => ({ type: 'ad' as const, id })),
      ],
      actor,
      'أُلغيت تلقائيًا لأن الحملة حُذفت',
      requestId,
    );
    await this.database.delete(campaigns).where(eq(campaigns.id, campaignId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.deleted',
      entityType: 'campaign',
      entityId: campaignId,
      adAccountId,
      before: { name: before.name, status: before.status, budget: before.budget },
      after: null,
      metadata: { canceledChangeRequests: canceled },
      requestId,
    });
    return { id: campaignId, deleted: true, canceledChangeRequests: canceled };
  }

  async markReady(adAccountId: string, campaignId: string, actor: string, requestId?: string) {
    const before = await this.campaignOf(adAccountId, campaignId);
    if (before.status === 'READY') return { id: campaignId, status: 'READY', alreadyReady: true };
    if (before.status !== 'DRAFT') throw new ValidationError('هذه الحملة ليست مسودة');

    const groups = await this.database.select().from(adGroups).where(eq(adGroups.campaignId, campaignId));
    if (groups.length === 0) throw new ValidationError('الحملة تحتاج مجموعة إعلانية واحدة على الأقل قبل أن تكون جاهزة');
    let adCount = 0;
    for (const group of groups) {
      const rows = await this.database.select().from(ads).where(eq(ads.adGroupId, group.id));
      adCount += rows.length;
    }
    if (adCount === 0) throw new ValidationError('الحملة تحتاج إعلاناً واحداً على الأقل قبل أن تكون جاهزة');

    await this.database
      .update(campaigns)
      .set({ status: 'READY', updatedBy: actor, updatedAt: new Date() })
      .where(eq(campaigns.id, campaignId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.ready',
      entityType: 'campaign',
      entityId: campaignId,
      adAccountId,
      before: { status: before.status },
      after: { status: 'READY', adGroups: groups.length, ads: adCount },
      metadata: {},
      requestId,
    });
    return { id: campaignId, status: 'READY', adGroups: groups.length, ads: adCount };
  }

  /** Publishing is a request, not an action: it waits for a second human and the TikTok connection. */
  async publish(adAccountId: string, campaignId: string, actor: string, requestId?: string) {
    const campaign = await this.campaignOf(adAccountId, campaignId);
    if (campaign.status !== 'READY') throw new ValidationError('الحملة يجب أن تكون جاهزة للنشر أولاً');

    const groups = await this.database.select().from(adGroups).where(eq(adGroups.campaignId, campaignId));
    const created = await this.changeRequests.create(
      {
        adAccountId,
        action: 'campaign.publish',
        targetType: 'campaign',
        targetId: campaignId,
        payload: {
          name: campaign.name,
          objective: campaign.objective,
          budget: campaign.budget,
          budgetMode: campaign.budgetMode,
          startsAt: campaign.startsAt ? campaign.startsAt.toISOString() : null,
          endsAt: campaign.endsAt ? campaign.endsAt.toISOString() : null,
          destinationUrl: campaign.destinationUrl,
          adGroups: groups.length,
        },
        expectedImpact: { note: 'النشر يحتاج ربط حساب تيك توك قبل أي إنفاق' },
        reason: `نشر حملة ${campaign.name}`,
        source: 'human',
      },
      actor,
      requestId,
    );
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.publish_requested',
      entityType: 'change_request',
      entityId: created.id,
      adAccountId,
      before: { campaignStatus: campaign.status },
      after: { changeRequestStatus: created.status, action: 'campaign.publish' },
      metadata: {},
      requestId,
    });
    return { changeRequestId: created.id, status: created.status };
  }

  /**
   * Duplicate copies settings, targeting and creatives into new DRAFT rows: the
   * copy is something to edit, not a second live campaign. Ads keep pointing at
   * the same library asset, so nothing is uploaded twice.
   */
  async duplicateCampaign(adAccountId: string, campaignId: string, actor: string, requestId?: string) {
    const source = await this.campaignOf(adAccountId, campaignId);
    const now = new Date();
    const id = newId('camp');
    await this.database.insert(campaigns).values({
      id,
      adAccountId,
      name: this.copyName(source.name),
      objective: source.objective,
      status: 'DRAFT',
      budgetMode: source.budgetMode,
      budget: source.budget,
      startsAt: source.startsAt,
      endsAt: source.endsAt,
      destinationUrl: source.destinationUrl,
      source: 'portal',
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
      syncedAt: now,
    });

    const groups = await this.database.select().from(adGroups).where(eq(adGroups.campaignId, campaignId));
    let adsCopied = 0;
    for (const group of groups) {
      const groupId = newId('adg');
      await this.database.insert(adGroups).values({
        id: groupId,
        campaignId: id,
        adAccountId,
        name: group.name,
        status: 'DRAFT',
        budget: group.budget,
        bid: group.bid,
        optimizationGoal: group.optimizationGoal,
        targeting: group.targeting,
        createdBy: actor,
        updatedBy: actor,
        createdAt: now,
        updatedAt: now,
        syncedAt: now,
      });
      const groupAds = await this.database.select().from(ads).where(eq(ads.adGroupId, group.id));
      for (const ad of groupAds) {
        await this.database.insert(ads).values({
          id: newId('ad'),
          adGroupId: groupId,
          adAccountId,
          name: ad.name,
          status: 'DRAFT',
          creative: ad.creative,
          creativeAssetId: ad.creativeAssetId ?? null,
          createdBy: actor,
          updatedBy: actor,
          createdAt: now,
          updatedAt: now,
          syncedAt: now,
        });
        adsCopied += 1;
      }
    }

    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'campaign.duplicated',
      entityType: 'campaign',
      entityId: id,
      adAccountId,
      before: { sourceCampaignId: campaignId, sourceName: source.name, sourceStatus: source.status },
      after: { name: this.copyName(source.name), status: 'DRAFT', adGroups: groups.length, ads: adsCopied },
      metadata: { copiedFrom: campaignId },
      requestId,
    });
    return { id, adGroups: groups.length, ads: adsCopied, copiedFrom: campaignId };
  }

  async duplicateAdGroup(adAccountId: string, adGroupId: string, actor: string, requestId?: string) {
    const source = await this.groupOf(adAccountId, adGroupId);
    const now = new Date();
    const id = newId('adg');
    await this.database.insert(adGroups).values({
      id,
      campaignId: source.campaignId,
      adAccountId,
      name: this.copyName(source.name),
      status: 'DRAFT',
      budget: source.budget,
      bid: source.bid,
      optimizationGoal: source.optimizationGoal,
      targeting: source.targeting,
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
      syncedAt: now,
    });
    const groupAds = await this.database.select().from(ads).where(eq(ads.adGroupId, adGroupId));
    for (const ad of groupAds) {
      await this.database.insert(ads).values({
        id: newId('ad'),
        adGroupId: id,
        adAccountId,
        name: ad.name,
        status: 'DRAFT',
        creative: ad.creative,
        creativeAssetId: ad.creativeAssetId ?? null,
        createdBy: actor,
        updatedBy: actor,
        createdAt: now,
        updatedAt: now,
        syncedAt: now,
      });
    }
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'adgroup.duplicated',
      entityType: 'ad_group',
      entityId: id,
      adAccountId,
      before: { sourceAdGroupId: adGroupId, sourceName: source.name, campaignId: source.campaignId },
      after: { name: this.copyName(source.name), ads: groupAds.length },
      metadata: { copiedFrom: adGroupId },
      requestId,
    });
    return { id, ads: groupAds.length, campaignId: source.campaignId, copiedFrom: adGroupId };
  }

  async duplicateAd(adAccountId: string, adId: string, actor: string, requestId?: string) {
    const source = await this.adOf(adAccountId, adId);
    const now = new Date();
    const id = newId('ad');
    await this.database.insert(ads).values({
      id,
      adGroupId: source.adGroupId,
      adAccountId,
      name: this.copyName(source.name),
      status: 'DRAFT',
      creative: source.creative,
      creativeAssetId: source.creativeAssetId ?? null,
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
      syncedAt: now,
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'ad.duplicated',
      entityType: 'ad',
      entityId: id,
      adAccountId,
      before: { sourceAdId: adId, sourceName: source.name, adGroupId: source.adGroupId },
      after: { name: this.copyName(source.name) },
      metadata: { copiedFrom: adId },
      requestId,
    });
    return { id, adGroupId: source.adGroupId, copiedFrom: adId };
  }

  async createAdGroup(adAccountId: string, campaignId: string, input: AdGroupInput, actor: string, requestId?: string) {
    const campaign = await this.campaignOf(adAccountId, campaignId);
    if (campaign.status === 'ENABLE' || campaign.status === 'DISABLE') {
      throw new ValidationError('حملة قائمة على تيك توك لا تُضاف إليها مجموعات من هنا');
    }
    if (input.ageMax < input.ageMin) throw new ValidationError('حد العمر الأعلى أصغر من الأدنى');
    if (input.audienceId) {
      const [audience] = await this.database
        .select()
        .from(audiences)
        .where(and(eq(audiences.id, input.audienceId), eq(audiences.adAccountId, adAccountId)))
        .limit(1);
      if (!audience) throw new ValidationError('الجمهور المختار غير موجود على هذا الحساب');
    }

    const id = newId('adg');
    const now = new Date();
    const targeting = {
      geo: [input.country.toUpperCase()],
      age: [`${input.ageMin}-${input.ageMax}`],
      ageMin: input.ageMin,
      ageMax: input.ageMax,
      gender: input.gender,
      interests: input.interests,
      placements: input.placements,
      audienceId: input.audienceId || null,
    };
    await this.database.insert(adGroups).values({
      id,
      campaignId,
      adAccountId,
      name: input.name,
      status: 'DRAFT',
      budget: input.budget === undefined ? null : String(input.budget),
      targeting,
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
      syncedAt: now,
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'adgroup.created',
      entityType: 'ad_group',
      entityId: id,
      adAccountId,
      before: null,
      after: { campaignId, name: input.name, targeting },
      metadata: {},
      requestId,
    });
    return { id };
  }

  async updateAdGroup(adAccountId: string, adGroupId: string, input: Partial<AdGroupInput>, actor: string, requestId?: string) {
    const before = await this.groupOf(adAccountId, adGroupId);
    const current = (before.targeting ?? {}) as Record<string, unknown>;
    const targeting = { ...current };
    if (input.country !== undefined) targeting.geo = [input.country.toUpperCase()];
    if (input.ageMin !== undefined || input.ageMax !== undefined) {
      const ageMin = input.ageMin ?? Number(current.ageMin ?? 13);
      const ageMax = input.ageMax ?? Number(current.ageMax ?? 65);
      if (ageMax < ageMin) throw new ValidationError('حد العمر الأعلى أصغر من الأدنى');
      targeting.ageMin = ageMin;
      targeting.ageMax = ageMax;
      targeting.age = [`${ageMin}-${ageMax}`];
    }
    if (input.gender !== undefined) targeting.gender = input.gender;
    if (input.interests !== undefined) targeting.interests = input.interests;
    if (input.placements !== undefined) targeting.placements = input.placements;
    if (input.audienceId !== undefined) targeting.audienceId = input.audienceId || null;
    if (input.audienceId) {
      const [audience] = await this.database
        .select()
        .from(audiences)
        .where(and(eq(audiences.id, input.audienceId), eq(audiences.adAccountId, adAccountId)))
        .limit(1);
      if (!audience) throw new ValidationError('الجمهور المختار غير موجود على هذا الحساب');
    }

    const status = await this.campaignStatusOf(adAccountId, before.campaignId);
    if (status !== 'DRAFT') {
      return this.requestEdit(
        {
          adAccountId,
          action: 'adgroup.edit',
          targetType: 'ad_group',
          targetId: adGroupId,
          targetName: before.name,
          changes: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            ...(input.budget !== undefined ? { budget: input.budget } : {}),
            ...(input.country !== undefined ||
            input.ageMin !== undefined ||
            input.ageMax !== undefined ||
            input.gender !== undefined ||
            input.interests !== undefined ||
            input.placements !== undefined ||
            input.audienceId !== undefined
              ? { targeting }
              : {}),
          },
          before: { name: before.name, budget: before.budget, targeting: current },
        },
        actor,
        requestId,
      );
    }

    const patch: Record<string, unknown> = { targeting, updatedBy: actor, updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (input.budget !== undefined) patch.budget = String(input.budget);

    await this.database.update(adGroups).set(patch).where(eq(adGroups.id, adGroupId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'adgroup.updated',
      entityType: 'ad_group',
      entityId: adGroupId,
      adAccountId,
      before: { name: before.name, targeting: current },
      after: { name: input.name ?? before.name, targeting },
      metadata: {},
      requestId,
    });
    return { id: adGroupId, updated: true };
  }

  async deleteAdGroup(adAccountId: string, adGroupId: string, actor: string, requestId?: string) {
    const before = await this.groupOf(adAccountId, adGroupId);
    const adIds = (await this.database.select().from(ads).where(eq(ads.adGroupId, adGroupId))).map((ad) => ad.id);
    const canceled = await this.cancelPendingRequests(
      adAccountId,
      [
        { type: 'ad_group' as const, id: adGroupId },
        ...adIds.map((id) => ({ type: 'ad' as const, id })),
      ],
      actor,
      'أُلغيت تلقائيًا لأن المجموعة الإعلانية حُذفت',
      requestId,
    );
    await this.database.delete(adGroups).where(eq(adGroups.id, adGroupId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'adgroup.deleted',
      entityType: 'ad_group',
      entityId: adGroupId,
      adAccountId,
      before: { name: before.name, campaignId: before.campaignId },
      after: null,
      metadata: { canceledChangeRequests: canceled },
      requestId,
    });
    return { id: adGroupId, deleted: true, canceledChangeRequests: canceled };
  }

  /**
   * Turn the creative the form sent into the ad's stored creative. A file picked
   * from the library is copied from the asset, and a fresh upload is also saved
   * into the library so it can be reused without uploading it again.
   */
  private async resolveCreative(
    adAccountId: string,
    input: Partial<AdInput>,
    actor: string,
    requestId?: string,
  ): Promise<{ creative: Record<string, unknown>; creativeAssetId: string | null } | null> {
    if (input.creativeAssetId) {
      const asset = await this.library.get(adAccountId, input.creativeAssetId);
      const creative: Record<string, unknown> = {};
      if (asset.dataUrl) creative.upload = { dataUrl: asset.dataUrl, name: asset.name };
      else if (asset.url) creative.creativeUrl = asset.url;
      else creative.assetId = asset.id;
      return { creative, creativeAssetId: asset.id };
    }
    if (input.creativeData) {
      const saved = await this.library.create(
        adAccountId,
        { name: input.creativeName ?? undefined, dataUrl: input.creativeData },
        actor,
        requestId,
      );
      return {
        creative: { upload: { dataUrl: input.creativeData, name: input.creativeName ?? null } },
        creativeAssetId: saved.id,
      };
    }
    if (input.creativeUrl) return { creative: { creativeUrl: input.creativeUrl }, creativeAssetId: null };
    return null;
  }

  async createAd(adAccountId: string, adGroupId: string, input: AdInput, actor: string, requestId?: string) {
    const group = await this.groupOf(adAccountId, adGroupId);
    const resolved = await this.resolveCreative(adAccountId, input, actor, requestId);
    const creative: Record<string, unknown> = {
      hook: input.copy,
      cta: input.cta,
      landingUrl: input.landingUrl,
      ...(resolved?.creative ?? {}),
    };
    const id = newId('ad');
    const now = new Date();
    await this.database.insert(ads).values({
      id,
      adGroupId,
      adAccountId,
      name: input.name,
      status: 'DRAFT',
      creative,
      creativeAssetId: resolved?.creativeAssetId ?? null,
      createdBy: actor,
      updatedBy: actor,
      createdAt: now,
      updatedAt: now,
      syncedAt: now,
    });
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'ad.created',
      entityType: 'ad',
      entityId: id,
      adAccountId,
      before: null,
      after: {
        adGroupId,
        campaignId: group.campaignId,
        name: input.name,
        cta: input.cta,
        landingUrl: input.landingUrl,
        creativeUrl: input.creativeUrl ?? null,
        creativeAssetId: resolved?.creativeAssetId ?? null,
        uploadedCreative: Boolean(input.creativeData),
      },
      metadata: {},
      requestId,
    });
    return { id, creativeAssetId: resolved?.creativeAssetId ?? null };
  }

  async updateAd(adAccountId: string, adId: string, input: Partial<AdInput>, actor: string, requestId?: string) {
    const before = await this.adOf(adAccountId, adId);
    const group = await this.groupOf(adAccountId, before.adGroupId);
    const current = { ...(before.creative ?? {}) } as Record<string, unknown>;
    const resolved = await this.resolveCreative(adAccountId, input, actor, requestId);
    const creative = { ...current, ...(resolved?.creative ?? {}) };
    if (input.copy !== undefined) creative.hook = input.copy;
    if (input.cta !== undefined) creative.cta = input.cta;
    if (input.landingUrl !== undefined) creative.landingUrl = input.landingUrl;

    const status = await this.campaignStatusOf(adAccountId, group.campaignId);
    if (status !== 'DRAFT') {
      return this.requestEdit(
        {
          adAccountId,
          action: 'ad.edit',
          targetType: 'ad',
          targetId: adId,
          targetName: before.name,
          changes: {
            ...(input.name !== undefined ? { name: input.name } : {}),
            creative,
            ...(resolved?.creativeAssetId ? { creativeAssetId: resolved.creativeAssetId } : {}),
          },
          before: { name: before.name, creative: before.creative },
        },
        actor,
        requestId,
      );
    }

    const patch: Record<string, unknown> = { creative, updatedBy: actor, updatedAt: new Date() };
    if (input.name !== undefined) patch.name = input.name;
    if (resolved?.creativeAssetId) patch.creativeAssetId = resolved.creativeAssetId;

    await this.database.update(ads).set(patch).where(eq(ads.id, adId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'ad.updated',
      entityType: 'ad',
      entityId: adId,
      adAccountId,
      before: { name: before.name, creative: before.creative },
      after: { name: input.name ?? before.name, creative, creativeAssetId: resolved?.creativeAssetId ?? null },
      metadata: {},
      requestId,
    });
    return { id: adId, updated: true };
  }

  async deleteAd(adAccountId: string, adId: string, actor: string, requestId?: string) {
    const before = await this.adOf(adAccountId, adId);
    const canceled = await this.cancelPendingRequests(
      adAccountId,
      [{ type: 'ad' as const, id: adId }],
      actor,
      'أُلغيت تلقائيًا لأن الإعلان حُذف',
      requestId,
    );
    await this.database.delete(ads).where(eq(ads.id, adId));
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'ad.deleted',
      entityType: 'ad',
      entityId: adId,
      adAccountId,
      before: { name: before.name, adGroupId: before.adGroupId },
      after: null,
      metadata: { canceledChangeRequests: canceled },
      requestId,
    });
    return { id: adId, deleted: true, canceledChangeRequests: canceled };
  }
}
