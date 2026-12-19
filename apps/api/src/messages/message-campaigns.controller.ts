import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { MessageCampaignsService } from './message-campaigns.service';
import { campaignSchema, campaignSendSchema } from './message-campaigns.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/messages/campaigns')
export class MessageCampaignsController {
  constructor(@Inject(MessageCampaignsService) private readonly campaigns: MessageCampaignsService) {}

  @Get()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.campaigns.list(adAccountId);
  }

  @Post('preview')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    return this.campaigns.preview(adAccountId, parseOrThrow(campaignSchema, body, 'campaign'));
  }

  @Post()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    return this.campaigns.create(adAccountId, parseOrThrow(campaignSchema, body, 'campaign'), request.principal.id, request.id);
  }

  @Get(':id')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('id') id: string) {
    return this.campaigns.detail(adAccountId, id);
  }

  @Post(':id/send')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  send(
    @Param('adAccountId') adAccountId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    return this.campaigns.send(
      adAccountId,
      id,
      request.principal.id,
      parseOrThrow(campaignSendSchema, body ?? {}, 'send'),
      request.id,
    );
  }

  @Post(':id/cancel')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  cancel(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Req() request: AuthedRequest) {
    return this.campaigns.cancel(adAccountId, id, request.principal.id, request.id);
  }
}
