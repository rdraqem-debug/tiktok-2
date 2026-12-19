import { Body, Controller, Delete, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ConflictError } from '@raqeem/shared';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import type { Platform } from './adapters';
import { ConnectionsService } from './connections.service';
import { DashboardService } from './dashboard.service';
import { ExportsService } from './exports.service';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/connections')
export class ConnectionsController {
  constructor(@Inject(ConnectionsService) private readonly connections: ConnectionsService) {}

  @Get()
  @RequirePermission({ action: 'connection.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.connections.list(adAccountId);
  }

  @Get(':platform')
  @RequirePermission({ action: 'connection.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('platform') platform: Platform) {
    return this.connections.detail(adAccountId, platform);
  }

  @Post(':platform')
  @RequirePermission({ action: 'connection.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  save(
    @Param('adAccountId') adAccountId: string,
    @Param('platform') platform: Platform,
    @Body() body: { token?: string; externalAccountId?: string },
    @Req() request: AuthedRequest,
  ) {
    return this.connections.save(adAccountId, platform, { token: body?.token, externalAccountId: body?.externalAccountId ?? null }, request.principal.id);
  }

  @Post(':platform/verify')
  @RequirePermission({ action: 'connection.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  verify(@Param('adAccountId') adAccountId: string, @Param('platform') platform: Platform, @Req() request: AuthedRequest) {
    return this.connections.verify(adAccountId, platform, request.principal.id);
  }


  @Post(':platform/sync')
  @RequirePermission({ action: 'connection.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async sync(
    @Param('adAccountId') adAccountId: string,
    @Param('platform') platform: Platform,
    @Body() body: { from?: string; to?: string },
    @Req() request: AuthedRequest,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    const outcome = await this.connections.sync(adAccountId, platform, body?.from ?? weekAgo, body?.to ?? today, request.principal.id);
    // A refusal is a refusal at the protocol level too: 409 with the sentence,
    // and the code in details so the screen can say which rule stopped it.
    if ((outcome as { ok?: boolean }).ok === false) {
      const refusal = outcome as { message?: string; code?: string };
      throw new ConflictError(refusal.message ?? 'تعذّر السحب من المنصة', { code: refusal.code ?? 'platform_unconfigured' });
    }
    return outcome;
  }

  @Delete(':platform')
  @RequirePermission({ action: 'connection.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  disconnect(@Param('adAccountId') adAccountId: string, @Param('platform') platform: Platform, @Req() request: AuthedRequest) {
    return this.connections.disconnect(adAccountId, platform, request.principal.id);
  }
}

@Controller('accounts/:adAccountId/audiences/exports')
export class ExportsController {
  constructor(@Inject(ExportsService) private readonly exports: ExportsService) {}

  @Get()
  @RequirePermission({ action: 'audience.export', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.exports.list(adAccountId);
  }

  @Get(':exportId')
  @RequirePermission({ action: 'audience.export', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('exportId') exportId: string) {
    return this.exports.detail(adAccountId, exportId);
  }

  @Post()
  @RequirePermission({ action: 'audience.export', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(
    @Param('adAccountId') adAccountId: string,
    @Body() body: { segmentId: string; platform: Platform; identifierKind?: string },
    @Req() request: AuthedRequest,
  ) {
    return this.exports.create(adAccountId, body, request.principal.id);
  }

  @Post(':exportId/prepare')
  @RequirePermission({ action: 'audience.export', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  prepare(@Param('adAccountId') adAccountId: string, @Param('exportId') exportId: string, @Req() request: AuthedRequest) {
    return this.exports.prepare(adAccountId, exportId, request.principal.id);
  }

  @Post(':exportId/push')
  @RequirePermission({ action: 'audience.export', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async push(@Param('adAccountId') adAccountId: string, @Param('exportId') exportId: string, @Req() request: AuthedRequest) {
    const outcome = await this.exports.push(adAccountId, exportId, request.principal.id);
    if ((outcome as { ok?: boolean }).ok === false) {
      const refusal = outcome as { message?: string; code?: string };
      throw new ConflictError(refusal.message ?? 'تعذّر رفع الجمهور', { code: refusal.code ?? 'audience_platform_unconfigured' });
    }
    return outcome;
  }
}

@Controller('accounts/:adAccountId/dashboard')
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}

  @Get()
  @RequirePermission({ action: 'dashboard.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  view(
    @Param('adAccountId') adAccountId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    return this.dashboard.view(adAccountId, from ?? weekAgo, to ?? today);
  }
}
