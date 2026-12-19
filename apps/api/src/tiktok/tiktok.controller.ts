import { Controller, Get, Inject, Param, Query } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import { TikTokService } from './tiktok.service';

@Controller('accounts/:adAccountId/tiktok')
export class TikTokController {
  constructor(@Inject(TikTokService) private readonly tiktok: TikTokService) {}

  @Get('advertiser')
  @RequirePermission({ action: 'account.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async advertiser(@Param('adAccountId') adAccountId: string) {
    const [info] = await this.tiktok.client.getAdvertiserInfo([adAccountId]);
    return info ?? null;
  }

  @Get('campaigns')
  @RequirePermission({ action: 'campaign.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async campaigns(
    @Param('adAccountId') adAccountId: string,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
  ) {
    return this.tiktok.client.listCampaigns(adAccountId, {
      ...(page ? { page: Number(page) } : {}),
      ...(pageSize ? { pageSize: Number(pageSize) } : {}),
    });
  }

  @Get('report')
  @RequirePermission({ action: 'report.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async report(
    @Param('adAccountId') adAccountId: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @Query('metrics') metrics?: string,
  ) {
    return this.tiktok.client.getReport({
      advertiserId: adAccountId,
      reportType: 'BASIC',
      dataLevel: 'AUCTION_CAMPAIGN',
      dimensions: ['campaign_id', 'stat_time_day'],
      metrics: metrics ? metrics.split(',') : ['spend', 'impressions', 'clicks', 'ctr', 'cpc'],
      startDate,
      endDate,
    });
  }
}
