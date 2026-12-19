import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { PermissionEngine } from '@raqeem/shared';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { PERMISSIONS } from '../common/tokens';
import { parseOrThrow } from '../common/zod';
import { InboxService, type InboxPrincipal } from './inbox.service';
import {
  assigneeSchema,
  attributionSchema,
  followUpSchema,
  followUpStatusSchema,
  listQuerySchema,
  noteSchema,
  savedReplySchema,
  scanSchema,
  sendSchema,
  stateSchema,
} from './inbox.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * The conversations inbox (INB).
 *
 * Reads need `inbox.read`, every write needs `inbox.write`, and the customer's
 * phone number is shown only to a caller who also holds `crm.pii.read` — the
 * same gate the CRM contacts page uses. The conversation is addressed by its
 * WhatsApp handle, because the thread exists before any inbox row does.
 */
@Controller('accounts/:adAccountId/inbox')
export class InboxController {
  constructor(
    @Inject(InboxService) private readonly inbox: InboxService,
    @Inject(PERMISSIONS) private readonly permissions: PermissionEngine,
  ) {}

  private async principal(adAccountId: string, request: AuthedRequest): Promise<InboxPrincipal> {
    const decision = await this.permissions.can({
      user: request.principal.id,
      adAccount: adAccountId,
      action: 'crm.pii.read',
      client: 'api',
    });
    return { id: request.principal.id, canSeePhone: decision.allowed };
  }

  @Get()
  @RequirePermission({ action: 'inbox.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async list(@Param('adAccountId') adAccountId: string, @Query() query: unknown, @Req() request: AuthedRequest) {
    const filters = parseOrThrow(listQuerySchema, query, 'list');
    return this.inbox.list(adAccountId, filters, await this.principal(adAccountId, request));
  }

  @Get('assignees')
  @RequirePermission({ action: 'inbox.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  assignees() {
    return this.inbox.assignees();
  }

  @Get('conversations/:handle')
  @RequirePermission({ action: 'inbox.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async thread(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Req() request: AuthedRequest,
  ) {
    return this.inbox.thread(adAccountId, handle, await this.principal(adAccountId, request));
  }

  @Post('conversations/:handle/read')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async markRead(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Req() request: AuthedRequest,
  ) {
    return this.inbox.markRead(adAccountId, handle, await this.principal(adAccountId, request), request.id);
  }

  @Post('conversations/:handle/state')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async setState(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(stateSchema, body, 'state');
    return this.inbox.setState(adAccountId, handle, input.state, await this.principal(adAccountId, request), request.id);
  }

  @Post('conversations/:handle/assignee')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async assign(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(assigneeSchema, body, 'assignee');
    return this.inbox.assign(adAccountId, handle, input.assignee, await this.principal(adAccountId, request), request.id);
  }

  @Post('conversations/:handle/notes')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async note(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(noteSchema, body, 'note');
    return this.inbox.addNote(adAccountId, handle, input.body, await this.principal(adAccountId, request), request.id);
  }

  @Post('conversations/:handle/follow-ups')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async followUp(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(followUpSchema, body, 'follow-up');
    const dueAt = new Date(input.dueAt);
    if (Number.isNaN(dueAt.getTime())) {
      return { ok: false, error: 'تاريخ المتابعة غير صالح' };
    }
    return this.inbox.createFollowUp(
      adAccountId,
      handle,
      { dueAt, note: input.note ?? null, assignee: input.assignee ?? null },
      await this.principal(adAccountId, request),
      request.id,
    );
  }

  @Post('conversations/:handle/follow-ups/:followUpId/status')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async followUpStatus(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Param('followUpId') followUpId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(followUpStatusSchema, body, 'follow-up-status');
    return this.inbox.closeFollowUp(
      adAccountId,
      handle,
      followUpId,
      input.status,
      await this.principal(adAccountId, request),
      request.id,
    );
  }

  @Post('conversations/:handle/messages')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async send(
    @Param('adAccountId') adAccountId: string,
    @Param('handle') handle: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const input = parseOrThrow(sendSchema, body, 'send');
    const outcome = await this.inbox.sendReply(
      adAccountId,
      handle,
      { text: input.text, template: input.template },
      await this.principal(adAccountId, request),
      request.id,
    );
    // A refused send is not a success with a note: answer with the connector's
    // own status so no client reads a 201 next to "did not send".
    if (!outcome.ok) {
      reply.status(outcome.status >= 400 ? outcome.status : 502);
    }
    return outcome;
  }

  @Get('saved-replies')
  @RequirePermission({ action: 'inbox.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  savedReplies(@Param('adAccountId') adAccountId: string) {
    return this.inbox.savedReplies(adAccountId);
  }

  @Post('saved-replies')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async createSavedReply(
    @Param('adAccountId') adAccountId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(savedReplySchema, body, 'saved-reply');
    return this.inbox.createSavedReply(adAccountId, input, await this.principal(adAccountId, request), request.id);
  }

  @Post('saved-replies/:id/archive')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async archiveSavedReply(
    @Param('adAccountId') adAccountId: string,
    @Param('id') id: string,
    @Req() request: AuthedRequest,
  ) {
    return this.inbox.archiveSavedReply(adAccountId, id, await this.principal(adAccountId, request), request.id);
  }

  @Post('attribution/scan')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async scan(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(scanSchema, body ?? {}, 'scan');
    return this.inbox.scanAttribution(adAccountId, await this.principal(adAccountId, request), request.id, input.limit);
  }

  @Post('attribution')
  @RequirePermission({ action: 'inbox.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async attribution(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(attributionSchema, body, 'attribution');
    return this.inbox.recordAttributionEvent(
      adAccountId,
      {
        contactKey: input.contactKey,
        source: input.source,
        campaignId: input.campaignId ?? null,
        adGroupId: input.adGroupId ?? null,
        adId: input.adId ?? null,
        sourceId: input.sourceId ?? null,
        sourceType: input.sourceType ?? null,
        ctwaClid: input.ctwaClid ?? null,
        raw: (input.raw as Record<string, unknown> | null | undefined) ?? null,
      },
      await this.principal(adAccountId, request),
      request.id,
    );
  }
}
