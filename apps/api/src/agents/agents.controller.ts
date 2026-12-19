import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { NotFoundError } from '@raqeem/shared';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { AgentsService } from './agents.service';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller()
export class AgentsController {
  constructor(@Inject(AgentsService) private readonly service: AgentsService) {}

  @Get('accounts/:adAccountId/agents')
  @RequirePermission({ action: 'agent.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async list(@Param('adAccountId') adAccountId: string) {
    return this.service.list(adAccountId);
  }

  @Get('accounts/:adAccountId/agents/models')
  @RequirePermission({ action: 'agent.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  models() {
    return this.service.models();
  }

  @Get('accounts/:adAccountId/agents/:employeeId/runs')
  @RequirePermission({ action: 'agent.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async runs(@Param('employeeId') employeeId: string, @Query('limit') limit?: string) {
    return this.service.runs(employeeId, limit ? Number(limit) : 20);
  }

  @Get('accounts/:adAccountId/agents/runs/:runId')
  @RequirePermission({ action: 'agent.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async runDetail(@Param('runId') runId: string) {
    const detail = await this.service.runDetail(runId);
    if (!detail) throw new NotFoundError('Run not found');
    return detail;
  }

  @Post('accounts/:adAccountId/agents/:employeeId/run')
  @RequirePermission({ action: 'agent.run', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async run(
    @Param('adAccountId') adAccountId: string,
    @Param('employeeId') employeeId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const task =
      typeof body === 'object' && body !== null && typeof (body as { task?: unknown }).task === 'string'
        ? (body as { task: string }).task
        : undefined;
    return this.service.enqueue(employeeId, adAccountId, task, request.principal.id);
  }
}
