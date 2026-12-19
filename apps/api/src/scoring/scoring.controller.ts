import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { ScoringService } from './scoring.service';
import { recordEventSchema, ruleUpdateSchema } from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/scoring')
export class ScoringController {
  constructor(@Inject(ScoringService) private readonly scoring: ScoringService) {}

  @Get('rules')
  @RequirePermission({ action: 'score.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  rules(@Param('adAccountId') adAccountId: string) {
    return this.scoring.rules(adAccountId);
  }

  @Patch('rules/:code')
  @RequirePermission({ action: 'score.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  updateRule(
    @Param('adAccountId') adAccountId: string,
    @Param('code') code: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(ruleUpdateSchema, body, 'rule');
    return this.scoring.setRule(adAccountId, code, input, request.principal.id);
  }

  @Post('events')
  @RequirePermission({ action: 'score.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  record(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    const input = parseOrThrow(recordEventSchema, body, 'event');
    return this.scoring.record(adAccountId, input);
  }

  @Post('recompute')
  @RequirePermission({ action: 'score.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  recompute(@Param('adAccountId') adAccountId: string, @Body() body: { contactKey?: string }) {
    return this.scoring.recompute(adAccountId, body?.contactKey);
  }

  @Get('contacts/:contactKey')
  @RequirePermission({ action: 'score.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  panel(@Param('adAccountId') adAccountId: string, @Param('contactKey') contactKey: string) {
    return this.scoring.panel(adAccountId, contactKey);
  }
}
