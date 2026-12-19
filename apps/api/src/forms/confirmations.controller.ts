import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { Public } from '../authz/public.decorator';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { ConfirmationsService } from './confirmations.service';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/addresses')
export class ConfirmationsController {
  constructor(@Inject(ConfirmationsService) private readonly confirmations: ConfirmationsService) {}

  @Get('email')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.confirmations.list(adAccountId);
  }

  @Post('email/confirm-request')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  request(@Param('adAccountId') adAccountId: string, @Body() body: { address?: string; templateId?: string }, @Req() request: AuthedRequest) {
    return this.confirmations.request(
      adAccountId,
      { address: String(body?.address ?? ''), templateId: body?.templateId ?? null },
      request.principal.id,
    );
  }
}

@Controller()
export class PublicConfirmController {
  constructor(@Inject(ConfirmationsService) private readonly confirmations: ConfirmationsService) {}

  @Public()
  @Get('confirm/:token')
  confirm(@Param('token') token: string, @Req() request: { headers: Record<string, string | string[] | undefined>; ip?: string }) {
    const agent = request.headers['user-agent'];
    return this.confirmations.confirm(token, {
      ip: request.ip ?? null,
      userAgent: (Array.isArray(agent) ? agent[0] : agent) ?? null,
    });
  }
}
