import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { parseOrThrow } from '../common/zod';
import { ImportService } from './import.service';
import { uploadSchema } from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * Brings a real Ads Manager export into our own tables.
 *
 * Preview is a read: it parses and writes nothing. Commit needs the authority to
 * change numbers, which in this system is the same authority as proposing a
 * change; a dedicated import action is the cleaner follow-up for the permission
 * owner.
 */
@Controller('accounts/:adAccountId/import')
export class ImportController {
  constructor(@Inject(ImportService) private readonly imports: ImportService) {}

  @Post('preview')
  @RequirePermission({ action: 'report.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Body() body: unknown) {
    const input = parseOrThrow(uploadSchema, body, 'upload');
    return this.imports.preview(input.filename, input.content);
  }

  @Post('commit')
  @RequirePermission({ action: 'change_request.create', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  commit(
    @Param('adAccountId') adAccountId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(uploadSchema, body, 'upload');
    return this.imports.commit(adAccountId, input.filename, input.content, request.principal.id, request.id);
  }

  @Get('history')
  @RequirePermission({ action: 'report.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  history(@Param('adAccountId') adAccountId: string) {
    return this.imports.history(adAccountId);
  }
}
