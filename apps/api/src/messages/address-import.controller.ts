import { Body, Controller, Get, Inject, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { AddressImportService } from './address-import.service';

const importSchema = z.object({
  channel: z.enum(['email', 'sms']),
  text: z.string().min(3).max(200000),
  attested: z.boolean().optional(),
});

@Controller('accounts/:adAccountId/addresses/import')
export class AddressImportController {
  constructor(@Inject(AddressImportService) private readonly imports: AddressImportService) {}

  @Get('batches')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  batches(@Param('adAccountId') adAccountId: string, @Req() request: { query?: Record<string, string> }) {
    const channel = request.query?.channel === 'sms' ? 'sms' : 'email';
    return this.imports.batches(adAccountId, channel);
  }

  @Post('preview')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  preview(@Param('adAccountId') adAccountId: string, @Body() body: unknown) {
    const parsed = parseOrThrow(importSchema, body, 'import');
    return this.imports.preview(adAccountId, parsed.channel, parsed.text);
  }

  @Post()
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  commit(
    @Param('adAccountId') adAccountId: string,
    @Body() body: unknown,
    @Req() request: { principal: Principal },
  ) {
    const parsed = parseOrThrow(importSchema, body, 'import');
    return this.imports.commit(adAccountId, parsed.channel, parsed.text, request.principal.id, parsed.attested === true);
  }
}
