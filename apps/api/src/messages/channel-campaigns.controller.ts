import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { ChannelCampaignsService } from './channel-campaigns.service';
import { channelCampaignSchema, channelCampaignSendSchema } from './channel-campaigns.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/email/campaigns')
export class EmailCampaignsController {
  constructor(@Inject(ChannelCampaignsService) private readonly campaigns: ChannelCampaignsService) {}

  @Get()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.campaigns.list(adAccountId, 'email');
  }

  @Post('preview')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    const parsed = parseOrThrow(channelCampaignSchema, body, 'campaign');
    return this.campaigns.preview(adAccountId, { ...parsed, channel: 'email' });
  }

  @Post()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const parsed = parseOrThrow(channelCampaignSchema, body, 'campaign');
    return this.campaigns.create(adAccountId, { ...parsed, channel: 'email' }, request.principal.id, request.id);
  }

  @Get(':id')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('id') id: string) {
    return this.campaigns.detail(adAccountId, id);
  }

  @Post(':id/send')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  send(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    return this.campaigns.send(adAccountId, id, request.principal.id, parseOrThrow(channelCampaignSendSchema, body ?? {}, 'send'), request.id);
  }

  @Post(':id/cancel')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  cancel(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Req() request: AuthedRequest) {
    return this.campaigns.cancel(adAccountId, id, request.principal.id, request.id);
  }
}

@Controller('accounts/:adAccountId/sms/campaigns')
export class SmsCampaignsController {
  constructor(@Inject(ChannelCampaignsService) private readonly campaigns: ChannelCampaignsService) {}

  @Get()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.campaigns.list(adAccountId, 'sms');
  }

  @Post('preview')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    const parsed = parseOrThrow(channelCampaignSchema, body, 'campaign');
    return this.campaigns.preview(adAccountId, { ...parsed, channel: 'sms' });
  }

  @Post()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const parsed = parseOrThrow(channelCampaignSchema, body, 'campaign');
    return this.campaigns.create(adAccountId, { ...parsed, channel: 'sms' }, request.principal.id, request.id);
  }

  @Get(':id')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('id') id: string) {
    return this.campaigns.detail(adAccountId, id);
  }

  @Post(':id/send')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  send(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    return this.campaigns.send(adAccountId, id, request.principal.id, parseOrThrow(channelCampaignSendSchema, body ?? {}, 'send'), request.id);
  }

  @Post(':id/cancel')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  cancel(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Req() request: AuthedRequest) {
    return this.campaigns.cancel(adAccountId, id, request.principal.id, request.id);
  }
}
