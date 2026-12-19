import { Body, Controller, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { AudiencesService } from './audiences.service';
import { createAudienceSchema, measuredSizeSchema, updateAudienceSchema } from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * The list stays on the reporting controller (GET accounts/:id/audiences), so
 * this controller only carries the writes. Registering the same GET here would
 * give Fastify two routes for one path and it refuses to boot.
 */
@Controller('accounts/:adAccountId/audiences')
export class AudiencesController {
  constructor(@Inject(AudiencesService) private readonly audiences: AudiencesService) {}

  @Post()
  @RequirePermission({ action: 'audience.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(createAudienceSchema, body, 'audience');
    return this.audiences.create(adAccountId, input, request.principal.id, request.id);
  }

  @Patch(':audienceId')
  @RequirePermission({ action: 'audience.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('audienceId') audienceId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(updateAudienceSchema, body, 'audience');
    return this.audiences.update(adAccountId, audienceId, input, request.principal.id, request.id);
  }

  @Patch(':audienceId/archive')
  @RequirePermission({ action: 'audience.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  archive(
    @Param('adAccountId') adAccountId: string,
    @Param('audienceId') audienceId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const archived = (body as { archived?: unknown } | null)?.archived !== false;
    return this.audiences.setArchived(adAccountId, audienceId, archived, request.principal.id, request.id);
  }

  @Post(':audienceId/sizes')
  @RequirePermission({ action: 'audience.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  recordSize(
    @Param('adAccountId') adAccountId: string,
    @Param('audienceId') audienceId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(measuredSizeSchema, body, 'size');
    return this.audiences.recordSize(adAccountId, audienceId, input, request.principal.id, request.id);
  }
}
