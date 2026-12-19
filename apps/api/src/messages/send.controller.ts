import { Body, Controller, Inject, Param, Post, Req } from '@nestjs/common';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { SendService } from './send.service';
import { testSendSchema } from './send.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * A single test send to one address. It goes through the same gate and writes
 * the same message_sends row as a campaign or a journey step, which is the point:
 * what a test shows is what a campaign would do.
 */
@Controller('accounts/:adAccountId/messages')
export class SendController {
  constructor(@Inject(SendService) private readonly sends: SendService) {}

  @Post('test-send')
  @RequirePermission({ action: 'message.send', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  testSend(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const parsed = parseOrThrow(testSendSchema, body, 'test-send');
    return this.sends.sendMessage({
      adAccountId,
      channel: parsed.channel,
      address: parsed.address,
      templateId: parsed.templateId ?? null,
      templateName: parsed.templateName ?? null,
      language: parsed.language ?? null,
      pinnedVersion: parsed.pinnedVersion ?? null,
      contactId: parsed.contactId ?? null,
      variables: parsed.variables ?? {},
      requestedBy: request.principal.id,
    });
  }
}
