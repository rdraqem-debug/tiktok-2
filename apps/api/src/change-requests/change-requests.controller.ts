import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { parseOrThrow } from '../common/zod';
import { ApprovalQueueService } from './approval-queue.service';
import { ChangeRequestsService, serializeChangeRequest } from './change-requests.service';
import {
  createChangeRequestSchema,
  decideChangeRequestSchema,
  listChangeRequestsSchema,
} from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller()
export class ChangeRequestsController {
  constructor(
    @Inject(ChangeRequestsService) private readonly service: ChangeRequestsService,
    @Inject(ApprovalQueueService) private readonly queue: ApprovalQueueService,
  ) {}

  @Post('change-requests')
  @RequirePermission({ action: 'change_request.create', adAccountFrom: 'body', adAccountField: 'adAccountId' })
  async create(@Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(createChangeRequestSchema, body, 'change request');
    return this.service.create(input, request.principal.id, request.id);
  }

  @Get('accounts/:adAccountId/change-requests')
  @RequirePermission({ action: 'change_request.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async list(
    @Param('adAccountId') adAccountId: string,
    @Query() query: unknown,
  ) {
    const parsed = parseOrThrow(listChangeRequestsSchema, query, 'query');
    const rows = await this.service.list({ adAccountId, ...parsed });
    return rows.map(serializeChangeRequest);
  }

  @Get('accounts/:adAccountId/change-requests/:id')
  @RequirePermission({ action: 'change_request.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async get(@Param('id') id: string) {
    const changeRequest = await this.service.get(id);
    return { changeRequest, history: await this.service.history(id) };
  }

  @Post('accounts/:adAccountId/change-requests/:id/approve')
  @RequirePermission({ action: 'change_request.approve', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async approve(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(decideChangeRequestSchema, body ?? {}, 'decision');
    return this.service.decide(id, 'approved', request.principal.id, input.note, request.id);
  }

  /**
   * Hands an approved request to the worker. The API does not execute it: the
   * worker re-checks the status and the phase-one guard, then refuses or acts.
   */
  @Post('accounts/:adAccountId/change-requests/:id/execute')
  @RequirePermission({ action: 'change_request.approve', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async execute(@Param('id') id: string) {
    const changeRequest = await this.service.get(id);
    if (changeRequest.status !== 'approved') {
      return { enqueued: false, reason: `status is ${changeRequest.status}` };
    }
    const jobId = await this.queue.enqueue(id);
    return { enqueued: true, jobId };
  }

  @Post('accounts/:adAccountId/change-requests/:id/reject')
  @RequirePermission({ action: 'change_request.approve', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async reject(@Param('id') id: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(decideChangeRequestSchema, body ?? {}, 'decision');
    return this.service.decide(id, 'rejected', request.principal.id, input.note, request.id);
  }
}
