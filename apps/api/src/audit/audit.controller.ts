import { Controller, Get, Param, Query } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import { AuditService } from './audit.service';

@Controller('accounts/:adAccountId/audit')
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @RequirePermission({ action: 'audit.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async list(
    @Param('adAccountId') adAccountId: string,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('limit') limit?: string,
  ) {
    return this.audit.list({
      adAccountId,
      ...(entityType ? { entityType } : {}),
      ...(entityId ? { entityId } : {}),
      ...(limit ? { limit: Number(limit) } : {}),
    });
  }
}
