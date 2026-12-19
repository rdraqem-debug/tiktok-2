import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { CreativesService, type DraftInput, type RuleInput } from './creatives.service';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/** The creative library and its policy gate. Read-only against TikTok. */
@Controller('accounts/:adAccountId')
export class CreativesController {
  constructor(@Inject(CreativesService) private readonly creatives: CreativesService) {}

  @Get('creatives')
  @RequirePermission({ action: 'ad.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.creatives.list(adAccountId);
  }

  @Get('policy-rules')
  @RequirePermission({ action: 'ad.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  rules() {
    return this.creatives.rules();
  }

  @Get('policy-issues')
  @RequirePermission({ action: 'ad.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  issues(@Param('adAccountId') adAccountId: string) {
    return this.creatives.issues(adAccountId);
  }

  @Post('creatives')
  @RequirePermission({ action: 'creative.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: DraftInput, @Req() request: AuthedRequest) {
    return this.creatives.createDraft(adAccountId, body ?? {}, request.principal.id, request.id);
  }

  @Patch('creatives/:adId')
  @RequirePermission({ action: 'creative.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('adId') adId: string,
    @Body() body: DraftInput,
    @Req() request: AuthedRequest,
  ) {
    return this.creatives.updateDraft(adAccountId, adId, body ?? {}, request.principal.id, request.id);
  }

  @Post('policy-rules')
  @RequirePermission({ action: 'creative.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  createRule(@Param('adAccountId') adAccountId: string, @Body() body: RuleInput, @Req() request: AuthedRequest) {
    return this.creatives.createRule(body ?? {}, request.principal.id, request.id);
  }

  @Patch('policy-rules/:code')
  @RequirePermission({ action: 'creative.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  updateRule(
    @Param('adAccountId') adAccountId: string,
    @Param('code') code: string,
    @Body() body: RuleInput,
    @Req() request: AuthedRequest,
  ) {
    return this.creatives.updateRule(code, body ?? {}, request.principal.id, request.id);
  }

  @Post('creatives/:adId/policy-check')
  @RequirePermission({ action: 'ad.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  check(@Param('adAccountId') adAccountId: string, @Param('adId') adId: string, @Req() request: AuthedRequest) {
    return this.creatives.check(adAccountId, adId, request.principal.id, request.id);
  }
}
