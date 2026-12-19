import { Body, Controller, Get, Inject, Param, Patch, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { PagesService } from './pages.service';
import { createPageSchema, updatePageSchema } from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/pages')
export class PagesController {
  constructor(@Inject(PagesService) private readonly pages: PagesService) {}

  @Get()
  @RequirePermission({ action: 'page.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.pages.list(adAccountId);
  }

  @Get(':pageId')
  @RequirePermission({ action: 'page.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('pageId') pageId: string) {
    return this.pages.detail(adAccountId, pageId);
  }

  @Post()
  @RequirePermission({ action: 'page.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(createPageSchema, body, 'page') as unknown as Record<string, unknown>;
    return this.pages.create(adAccountId, input, request.principal.id);
  }

  @Patch(':pageId')
  @RequirePermission({ action: 'page.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('pageId') pageId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(updatePageSchema, body, 'page') as unknown as Record<string, unknown>;
    return this.pages.update(adAccountId, pageId, input, request.principal.id);
  }
}
