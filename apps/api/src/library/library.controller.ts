import { Body, Controller, Delete, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { LibraryService } from './library.service';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/** The creative library: the files a buyer keeps, listed with their dimensions. */
@Controller('accounts/:adAccountId')
export class LibraryController {
  constructor(@Inject(LibraryService) private readonly library: LibraryService) {}

  @Get('creative-assets')
  @RequirePermission({ action: 'ad.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string, @Query('limit') limit?: string) {
    return this.library.list(adAccountId, limit ? Number(limit) : 60);
  }

  @Post('creative-assets')
  @RequirePermission({ action: 'creative.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: Record<string, unknown>, @Req() request: AuthedRequest) {
    return this.library.create(adAccountId, body ?? {}, request.principal.id, request.id);
  }

  @Delete('creative-assets/:assetId')
  @RequirePermission({ action: 'creative.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  archive(@Param('adAccountId') adAccountId: string, @Param('assetId') assetId: string, @Req() request: AuthedRequest) {
    return this.library.archive(adAccountId, assetId, request.principal.id, request.id);
  }
}
