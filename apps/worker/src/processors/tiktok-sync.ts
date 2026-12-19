import { metricSnapshots, syncCursors, type Database } from '@raqeem/db';
import type { Logger } from '@raqeem/shared';
import { TikTokClient } from '@raqeem/tiktok';
import { and, eq } from 'drizzle-orm';
import { newId } from '@raqeem/shared';

export interface SyncDeps {
  db: Database;
  client: TikTokClient;
  logger: Logger;
}

/**
 * The phase-one read loop: pull campaigns and store them, then advance the
 * cursor. It only ever calls the read client, so it cannot change an account.
 */
export class TikTokSync {
  constructor(private readonly deps: SyncDeps) {}

  async syncCampaigns(adAccountId: string): Promise<{ campaigns: number }> {
    const { db, client, logger } = this.deps;
    const campaigns = await client.listAllCampaigns(adAccountId);

    if (campaigns.length > 0) {
      const capturedAt = new Date();
      await db.insert(metricSnapshots).values(
        campaigns.map((campaign) => ({
          capturedAt,
          adAccountId,
          entityType: 'campaign',
          entityId: campaign.campaign_id,
          metric: 'budget',
          value: String(campaign.budget ?? 0),
          dimensions: {
            campaign_name: campaign.campaign_name,
            operation_status: campaign.operation_status ?? 'unknown',
            objective_type: campaign.objective_type ?? 'unknown',
          },
        })),
      );
    }

    const [existing] = await db
      .select()
      .from(syncCursors)
      .where(and(eq(syncCursors.adAccountId, adAccountId), eq(syncCursors.resource, 'campaigns')))
      .limit(1);

    const now = new Date();
    if (existing) {
      await db
        .update(syncCursors)
        .set({ lastSyncedAt: now, updatedAt: now })
        .where(eq(syncCursors.id, existing.id));
    } else {
      await db.insert(syncCursors).values({
        id: newId('sync'),
        adAccountId,
        resource: 'campaigns',
        cursor: {},
        lastSyncedAt: now,
      });
    }

    logger.info({ adAccountId, campaigns: campaigns.length }, 'campaign sync finished');
    return { campaigns: campaigns.length };
  }
}
