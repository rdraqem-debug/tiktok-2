import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { TemplatesService } from './templates.service';
import {
  templateCreateSchema,
  templateListSchema,
  templatePreviewSchema,
  templateRejectSchema,
  templateUpdateSchema,
} from './templates.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/templates')
export class TemplatesController {
  constructor(@Inject(TemplatesService) private readonly templates: TemplatesService) {}

  @Get()
  @RequirePermission({ action: 'template.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string, @Query() query: unknown) {
    return this.templates.list(adAccountId, parseOrThrow(templateListSchema, query ?? {}, 'templates'));
  }

  @Get(':id')
  @RequirePermission({ action: 'template.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('id') id: string) {
    return this.templates.detail(adAccountId, id);
  }

  @Post()
  @RequirePermission({ action: 'template.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    return this.templates.create(
      adAccountId,
      parseOrThrow(templateCreateSchema, body, 'template'),
      request.principal.id,
      request.id,
    );
  }

  @Post(':id')
  @RequirePermission({ action: 'template.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    return this.templates.update(
      adAccountId,
      id,
      parseOrThrow(templateUpdateSchema, body, 'template'),
      request.principal.id,
      request.id,
    );
  }

  @Post(':id/submit')
  @RequirePermission({ action: 'template.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  submit(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Req() request: AuthedRequest) {
    return this.templates.submit(adAccountId, id, request.principal.id);
  }

  @Post(':id/approve')
  @RequirePermission({ action: 'template.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  approve(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Req() request: AuthedRequest) {
    return this.templates.approve(adAccountId, id, request.principal.id, request.id);
  }

  @Post(':id/reject')
  @RequirePermission({ action: 'template.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  reject(
    @Param('adAccountId') adAccountId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const parsed = parseOrThrow(templateRejectSchema, body, 'reject');
    return this.templates.reject(adAccountId, id, request.principal.id, parsed.reason);
  }

  @Post(':id/preview')
  @RequirePermission({ action: 'template.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Param('adAccountId') adAccountId: string, @Param('id') id: string, @Body() body: unknown) {
    const parsed = parseOrThrow(templatePreviewSchema, body ?? {}, 'preview');
    return this.templates.preview(adAccountId, id, parsed.variables ?? {});
  }
}
