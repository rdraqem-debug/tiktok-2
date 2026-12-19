import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { JourneysService } from './journeys.service';
import { journeySchema, journeyStatusSchema, tickSchema } from './journeys.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * Journeys. The tick is a route as well as an interval: the interval keeps them
 * running, and the route is how a person proves what a tick would do without
 * waiting for one, and how a scheduler outside this process can drive them.
 */
@Controller('accounts/:adAccountId/journeys')
export class JourneysController {
  constructor(@Inject(JourneysService) private readonly journeys: JourneysService) {}

  @Get()
  @RequirePermission({ action: 'journey.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.journeys.list(adAccountId);
  }

  @Post('tick')
  @RequirePermission({ action: 'journey.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  tick(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    return this.journeys.tick(adAccountId, parseOrThrow(tickSchema, body ?? {}, 'tick'));
  }

  @Get(':id')
  @RequirePermission({ action: 'journey.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('id') id: string) {
    return this.journeys.detail(adAccountId, id);
  }

  @Post()
  @RequirePermission({ action: 'journey.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    return this.journeys.create(adAccountId, parseOrThrow(journeySchema, body, 'journey'), request.principal.id, request.id);
  }

  @Post(':id')
  @RequirePermission({ action: 'journey.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    return this.journeys.update(adAccountId, id, parseOrThrow(journeySchema, body, 'journey'), request.principal.id, request.id);
  }

  @Post(':id/status')
  @RequirePermission({ action: 'journey.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  setStatus(
    @Param('adAccountId') adAccountId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(journeyStatusSchema, body, 'status');
    return this.journeys.setStatus(adAccountId, id, input.status, request.principal.id, request.id);
  }
}
