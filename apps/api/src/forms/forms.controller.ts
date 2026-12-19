import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { FormsService } from './forms.service';
import { createFormSchema, updateFormSchema } from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

@Controller('accounts/:adAccountId/forms')
export class FormsController {
  constructor(@Inject(FormsService) private readonly forms: FormsService) {}

  @Get()
  @RequirePermission({ action: 'form.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string) {
    return this.forms.list(adAccountId);
  }

  @Get(':formId')
  @RequirePermission({ action: 'form.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  detail(@Param('adAccountId') adAccountId: string, @Param('formId') formId: string) {
    return this.forms.detail(adAccountId, formId);
  }

  @Get(':formId/submissions')
  @RequirePermission({ action: 'form.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  submissions(
    @Param('adAccountId') adAccountId: string,
    @Param('formId') formId: string,
    @Query('limit') limit?: string,
  ) {
    return this.forms.submissions(adAccountId, formId, limit ? Number(limit) : 100);
  }

  @Post()
  @RequirePermission({ action: 'form.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(createFormSchema, body, 'form') as unknown as Record<string, unknown>;
    return this.forms.create(adAccountId, input, request.principal.id);
  }

  @Patch(':formId')
  @RequirePermission({ action: 'form.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  update(
    @Param('adAccountId') adAccountId: string,
    @Param('formId') formId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(updateFormSchema, body, 'form') as unknown as Record<string, unknown>;
    return this.forms.update(adAccountId, formId, input, request.principal.id);
  }
}
