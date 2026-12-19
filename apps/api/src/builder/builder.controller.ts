import { Body, Controller, Delete, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { parseOrThrow } from '../common/zod';
import { BuilderService } from './builder.service';
import { adGroupInput, adGroupPatch, adInput, adPatch, campaignInput, campaignPatch } from './builder.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * The campaign builder. One write permission covers the campaign tree
 * (campaign.write): a draft, its ad groups and its ads are one object a buyer
 * is assembling, and splitting the permission would only create half-built
 * campaigns. Publishing is not here — it is a change request that needs a
 * second approval and the TikTok connection.
 */
@Controller('accounts/:adAccountId')
export class BuilderController {
  constructor(@Inject(BuilderService) private readonly builder: BuilderService) {}

  @Post('campaigns')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  createCampaign(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(campaignInput, body, 'campaign');
    return this.builder.createCampaign(adAccountId, input, request.principal.id, request.id);
  }

  @Patch('campaigns/:campaignId')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  updateCampaign(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(campaignPatch, body, 'campaign');
    return this.builder.updateCampaign(adAccountId, campaignId, input, request.principal.id, request.id);
  }

  @Delete('campaigns/:campaignId')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  deleteCampaign(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Req() request: AuthedRequest,
  ) {
    return this.builder.deleteCampaign(adAccountId, campaignId, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/ready')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  ready(@Param('adAccountId') adAccountId: string, @Param('campaignId') campaignId: string, @Req() request: AuthedRequest) {
    return this.builder.markReady(adAccountId, campaignId, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/publish')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  publish(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Req() request: AuthedRequest,
  ) {
    return this.builder.publish(adAccountId, campaignId, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/duplicate')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  duplicateCampaign(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Req() request: AuthedRequest,
  ) {
    return this.builder.duplicateCampaign(adAccountId, campaignId, request.principal.id, request.id);
  }

  @Post('ad-groups/:adGroupId/duplicate')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  duplicateAdGroup(
    @Param('adAccountId') adAccountId: string,
    @Param('adGroupId') adGroupId: string,
    @Req() request: AuthedRequest,
  ) {
    return this.builder.duplicateAdGroup(adAccountId, adGroupId, request.principal.id, request.id);
  }

  @Post('ads/:adId/duplicate')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  duplicateAd(@Param('adAccountId') adAccountId: string, @Param('adId') adId: string, @Req() request: AuthedRequest) {
    return this.builder.duplicateAd(adAccountId, adId, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/ad-groups')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  createAdGroup(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(adGroupInput, body, 'ad group');
    return this.builder.createAdGroup(adAccountId, campaignId, input, request.principal.id, request.id);
  }

  @Patch('ad-groups/:adGroupId')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  updateAdGroup(
    @Param('adAccountId') adAccountId: string,
    @Param('adGroupId') adGroupId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(adGroupPatch, body, 'ad group');
    return this.builder.updateAdGroup(adAccountId, adGroupId, input, request.principal.id, request.id);
  }

  @Delete('ad-groups/:adGroupId')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  deleteAdGroup(
    @Param('adAccountId') adAccountId: string,
    @Param('adGroupId') adGroupId: string,
    @Req() request: AuthedRequest,
  ) {
    return this.builder.deleteAdGroup(adAccountId, adGroupId, request.principal.id, request.id);
  }

  @Post('ad-groups/:adGroupId/ads')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  createAd(
    @Param('adAccountId') adAccountId: string,
    @Param('adGroupId') adGroupId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(adInput, body, 'ad');
    return this.builder.createAd(adAccountId, adGroupId, input, request.principal.id, request.id);
  }

  @Patch('ads/:adId')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  updateAd(@Param('adAccountId') adAccountId: string, @Param('adId') adId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(adPatch, body, 'ad');
    return this.builder.updateAd(adAccountId, adId, input, request.principal.id, request.id);
  }

  @Delete('ads/:adId')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  deleteAd(@Param('adAccountId') adAccountId: string, @Param('adId') adId: string, @Req() request: AuthedRequest) {
    return this.builder.deleteAd(adAccountId, adId, request.principal.id, request.id);
  }
}
