import { Controller, Get, Inject, Param, Req } from '@nestjs/common';
import { PermissionEngine } from '@raqeem/shared';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { PERMISSIONS } from '../common/tokens';
import { CrmService, type CrmSummary } from './crm.service';
import { maskSummary } from './mask';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * The only door to the CRM rows. Reading the account's CRM is one permission;
 * seeing a customer's full phone number is a second, explicit one. Without it
 * the caller still gets every row, with the numbers masked, so a shared demo
 * login cannot read his customers' phone numbers.
 */
@Controller('accounts/:adAccountId/crm')
export class CrmController {
  constructor(
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(PERMISSIONS) private readonly permissions: PermissionEngine,
  ) {}

  @Get('contacts')
  @RequirePermission({ action: 'account.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async contacts(@Param('adAccountId') adAccountId: string, @Req() request: AuthedRequest): Promise<CrmSummary> {
    const summary = await this.crm.read();
    const decision = await this.permissions.can({
      user: request.principal.id,
      adAccount: adAccountId,
      action: 'crm.pii.read',
      client: 'api',
    });
    return decision.allowed ? { ...summary, phonesMasked: false } : maskSummary(summary);
  }
}
