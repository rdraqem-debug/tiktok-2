import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { SegmentsService } from './segments.service';
import { fieldList } from './segment-rules';
import { computeSegmentSchema, createSegmentSchema, previewSegmentSchema, updateSegmentSchema } from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/segments')
export class SegmentsController {
  constructor(@Inject(SegmentsService) private readonly segments: SegmentsService) {}

  @Get()
  @RequirePermission({ action: 'segment.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.segments.list(adAccountId);
  }

  /** The builder's field list comes from the same map the rules run on. */
  @Get('fields')
  @RequirePermission({ action: 'segment.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  fields() {
    return { fields: fieldList() };
  }

  @Get(':segmentId')
  @RequirePermission({ action: 'segment.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('segmentId') segmentId: string) {
    return this.segments.detail(adAccountId, segmentId);
  }

  @Get(':segmentId/members')
  @RequirePermission({ action: 'segment.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  members(
    @Param('adAccountId') adAccountId: string,
    @Param('segmentId') segmentId: string,
    @Query('limit') limit?: string,
  ) {
    return this.segments.members(adAccountId, segmentId, limit ? Math.min(Number(limit), 500) : 200);
  }

  @Post()
  @RequirePermission({ action: 'segment.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(createSegmentSchema, body, 'segment');
    return this.segments.create(adAccountId, input, request.principal.id);
  }

  @Patch(':segmentId')
  @RequirePermission({ action: 'segment.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('segmentId') segmentId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(updateSegmentSchema, body, 'segment');
    return this.segments.update(adAccountId, segmentId, input, request.principal.id);
  }

  /** Preview counts and shows who, and writes nothing. */
  @Post('preview')
  @RequirePermission({ action: 'segment.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    const input = parseOrThrow(previewSegmentSchema, body, 'segment');
    return this.segments.preview(adAccountId, input.definition, input.limit ?? 25);
  }

  @Post(':segmentId/compute')
  @RequirePermission({ action: 'segment.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  compute(@Param('adAccountId') adAccountId: string, @Param('segmentId') segmentId: string, @Req() request: AuthedRequest) {
    parseOrThrow(computeSegmentSchema, {}, 'segment');
    return this.segments.compute(adAccountId, segmentId, request.principal.id);
  }
}
