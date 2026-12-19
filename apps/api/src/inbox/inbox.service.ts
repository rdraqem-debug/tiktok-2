import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { newId, type Logger } from '@raqeem/shared';
import { users, type Database } from '@raqeem/db';
import { assertWindowOpen, contacts as whatsappContacts, recentMessages, threadFor, windowState } from '@raqeem/whatsapp';
import { AuditService } from '../audit/audit.service';
import { CrmService, type CrmContact } from '../crm/crm.service';
import { JourneyTriggersService } from '../journeys/journey-triggers.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { DB, LOGGER } from '../common/tokens';
import {
  adIdFromReferral,
  extractReferral,
  handleFromPhone,
  maskPhone,
  serviceWindow,
  type WindowState,
} from './attribution';

type Row = Record<string, unknown>;

export interface InboxPrincipal {
  id: string;
  canSeePhone: boolean;
}

export interface ListFilters {
  state?: 'open' | 'pending' | 'closed';
  assignee?: string;
  q?: string;
  limit?: number;
}

export interface AdReference {
  adId: string;
  adName: string;
  adGroupId: string;
  adGroupName: string;
  campaignId: string;
  campaignName: string;
}

export interface AttributionView {
  known: boolean;
  reason: string | null;
  source: string;
  sourceType: string | null;
  sourceUrl: string | null;
  sourceId: string | null;
  ctwaClid: string | null;
  capturedAt: string;
  ad: AdReference | null;
}

export interface ConversationListItem {
  handle: string;
  conversationId: string | null;
  state: 'open' | 'pending' | 'closed';
  priority: string;
  assignee: string | null;
  contactName: string | null;
  contact: { id: string; name: string; phone: string; stage: string; source: string } | null;
  lastMessage: { body: string | null; direction: string | null; at: string | null } | null;
  unread: number;
  lastInboundAt: string | null;
  attribution: AttributionView | null;
}

export interface ThreadMessage {
  id: string;
  direction: string;
  type: string;
  body: string | null;
  status: string;
  templateName: string | null;
  errorMessage: string | null;
  createdAt: string;
  providerMessageId: string | null;
  media?: { link: string; mimeType: string | null; filename: string | null; mediaId: string } | null;
}

export interface ThreadView {
  conversation: {
    handle: string;
    conversationId: string | null;
    state: 'open' | 'pending' | 'closed';
    priority: string;
    assignee: string | null;
    contactName: string | null;
    createdAt: string | null;
  };
  contact: { id: string; name: string; phone: string; stage: string; source: string } | null;
  messages: ThreadMessage[];
  window: WindowState & { lastInboundAtIso: string | null; closesAtIso: string | null };
  attribution: { events: AttributionView[]; lastTouch: AttributionView | null };
  notes: Array<{ id: string; author: string; body: string; createdAt: string }>;
  followUps: Array<{ id: string; assignee: string; dueAt: string; note: string | null; status: string }>;
  savedReplies: Array<{ id: string; title: string; body: string }>;
  assignees: Array<{ subject: string; email: string; displayName: string | null }>;
}

function iso(value: unknown): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function str(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * The shared conversations inbox.
 *
 * It reads messages from the connector's store (whatsapp_messages) and the
 * contact from the CRM (Customer, through the read-only role). It writes only
 * what the inbox owns: state, assignment, read marks, notes, follow-ups, saved
 * replies and attribution events. No message is ever copied and no contact is
 * ever stored.
 */
@Injectable()
export class InboxService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CrmService) private readonly crm: CrmService,
    @Inject(WhatsappService) private readonly whatsapp: WhatsappService,
    @Inject(JourneyTriggersService) private readonly triggers: JourneyTriggersService,
  ) {}

  // ---------------------------------------------------------------- reads

  async list(adAccountId: string, filters: ListFilters, principal: InboxPrincipal): Promise<ConversationListItem[]> {
    const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
    const state = filters.state ?? null;
    const assignee = filters.assignee ?? null;
    const q = (filters.q ?? '').trim().toLowerCase();

    // The channel module owns the message store and the attribution it lifts out
    // of a referral; the inbox only adds its own state on top.
    const channelContacts = await whatsappContacts(this.database, 500);

    let crmHandles: string[] = [];
    if (q.length >= 2) {
      const found = await this.crm.searchContacts(q, 50);
      crmHandles = found.map((row) => handleFromPhone(row.phone)).filter(Boolean);
    }

    const conversations = (await this.database.execute(sql`
      select id, external_handle, state, priority, assignee_subject, contact_name
        from inbox_conversations
       where ad_account_id = ${adAccountId} and channel = 'whatsapp'
    `)) as unknown as Row[];
    const byHandle = new Map<string, Row>();
    for (const row of conversations) byHandle.set(String(row.external_handle), row);

    const contacts = await this.crm.byHandles(channelContacts.map((row) => row.waId));
    const items: ConversationListItem[] = [];
    const adIds: string[] = [];
    const drafts: Array<{ handle: string; unread: number; attribution: AttributionView | null }> = [];

    for (const contact of channelContacts) {
      const conversation = byHandle.get(contact.waId) ?? null;
      const crmContact = contacts.get(contact.waId) ?? null;
      const rowState = (conversation ? String(conversation.state) : 'open') as ConversationListItem['state'];
      const rowAssignee = conversation ? str(conversation.assignee_subject) : null;

      if (state && rowState !== state) continue;
      if (assignee === 'unassigned' && rowAssignee) continue;
      if (assignee === 'me' && rowAssignee !== principal.id) continue;
      if (assignee && assignee !== 'unassigned' && assignee !== 'me' && rowAssignee !== assignee) continue;
      if (q.length > 0) {
        const haystack = [contact.lastBody ?? '', contact.contactName ?? '', crmContact?.name ?? ''].join(' ').toLowerCase();
        if (!haystack.includes(q) && !crmHandles.includes(contact.waId)) continue;
      }

      const messages = await threadFor(this.database, contact.waId, 200);
      const mark = conversation
        ? ((await this.database.execute(sql`
            select last_read_at from inbox_read_marks
             where conversation_id = ${String(conversation.id)} and reader_subject = ${principal.id} limit 1
          `)) as unknown as Row[])
        : [];
      const since = mark[0]?.last_read_at ? new Date(String(mark[0].last_read_at)).getTime() : 0;
      const unread = messages.filter(
        (message) => message.direction === 'inbound' && new Date(message.createdAt).getTime() > since,
      ).length;

      const referral = [...messages].reverse().find((message) => Boolean(message.ctwaClid || message.referralSourceId));
      const adId = referral?.referralSourceId ?? null;
      if (adId) adIds.push(adId);

      drafts.push({
        handle: contact.waId,
        unread,
        attribution: referral
          ? {
              known: false,
              reason: null,
              source: 'whatsapp-referral',
              sourceType: referral.referralSourceType ?? null,
              sourceUrl: referral.referralSourceUrl ?? null,
              sourceId: referral.referralSourceId ?? null,
              ctwaClid: referral.ctwaClid ?? null,
              capturedAt: new Date(referral.createdAt).toISOString(),
              ad: null,
            }
          : null,
      });

      items.push({
        handle: contact.waId,
        conversationId: conversation ? String(conversation.id) : null,
        state: rowState,
        priority: conversation ? String(conversation.priority) : 'normal',
        assignee: rowAssignee,
        contactName: contact.contactName ?? (conversation ? str(conversation.contact_name) : null),
        contact: crmContact ? this.presentContact(crmContact, principal) : null,
        lastMessage: contact.lastMessageAt
          ? { body: contact.lastBody, direction: contact.lastDirection, at: contact.lastMessageAt.toISOString() }
          : null,
        unread,
        lastInboundAt: null,
        attribution: null,
      });
      if (items.length >= limit) break;
    }

    const ads = await this.resolveAds(adAccountId, adIds);
    for (const item of items) {
      const draft = drafts.find((entry) => entry.handle === item.handle);
      if (!draft?.attribution) continue;
      const ad = draft.attribution.sourceId ? ads.get(draft.attribution.sourceId) ?? null : null;
      item.attribution = {
        ...draft.attribution,
        known: Boolean(ad),
        reason: ad ? null : 'الإحالة موجودة لكن الإعلان غير موجود في نسخة البوابة',
        ad,
      };
    }

    return items.sort((a, b) => {
      const at = a.lastMessage?.at ? Date.parse(a.lastMessage.at) : 0;
      const bt = b.lastMessage?.at ? Date.parse(b.lastMessage.at) : 0;
      return bt - at;
    });
  }

  async thread(adAccountId: string, handleRaw: string, principal: InboxPrincipal): Promise<ThreadView> {
    const handle = handleFromPhone(handleRaw);
    if (!handle) throw new NotFoundException('رقم المحادثة غير صالح');

    const conversationRows = (await this.database.execute(sql`
      select id, state, priority, assignee_subject, contact_name, crm_customer_id, created_at
        from inbox_conversations
       where ad_account_id = ${adAccountId} and channel = 'whatsapp' and external_handle = ${handle}
       limit 1
    `)) as unknown as Row[];
    const conversation = conversationRows[0] ?? null;

    // The thread and the window are the channel module's answers, not this
    // service's: one owner for the message store and the 24-hour rule.
    const rows = await threadFor(this.database, handle, 300);
    const messages: ThreadMessage[] = rows.map((row) => ({
      id: row.id,
      direction: row.direction,
      type: row.type,
      body: row.body,
      status: row.status,
      templateName: row.templateName,
      errorMessage: row.errorMessage,
      createdAt: new Date(row.createdAt).toISOString(),
      providerMessageId: row.providerMessageId,
      media: row.mediaLink
        ? { link: row.mediaLink, mimeType: row.mediaMimeType ?? null, filename: row.mediaFilename ?? null, mediaId: row.id }
        : null,
    }));

    const state = await windowState(this.database, handle);
    const window = {
      open: state.open,
      reason: state.open ? null : 'انتهت نافذة الـ24 ساعة منذ آخر رسالة من العميل: القالب المعتمد فقط',
      lastInboundAt: state.lastInboundAt,
      closesAt: state.expiresAt,
      lastInboundAtIso: state.lastInboundAt ? state.lastInboundAt.toISOString() : null,
      closesAtIso: state.expiresAt ? state.expiresAt.toISOString() : null,
    };

    const contacts = await this.crm.byHandles([handle]);
    const contact = contacts.get(handle) ?? null;

    await this.scanAttributionForContact(adAccountId, handle, principal.id);

    const events = (await this.database.execute(sql`
      select id, source, source_type, source_url, source_id, ctwa_clid, captured_at, ad_id, campaign_id, ad_group_id,
             first_touch, last_touch
        from inbox_lead_attribution
       where ad_account_id = ${adAccountId} and contact_key = ${handle}
       order by captured_at desc
       limit 50
    `)) as unknown as Row[];

    const ads = await this.resolveAds(
      adAccountId,
      events.map((row) => str(row.ad_id)).filter((value): value is string => Boolean(value)),
    );

    const attributionEvents: AttributionView[] = events.map((row) => {
      const adId = str(row.ad_id);
      const ad = adId ? ads.get(adId) ?? null : null;
      return {
        known: Boolean(ad),
        reason: ad ? null : adId ? 'الإعلان غير موجود في نسخة البوابة' : 'الإحالة لا تحمل رقم إعلان معروف',
        source: str(row.source) ?? 'whatsapp-referral',
        sourceType: str(row.source_type),
        sourceUrl: str(row.source_url),
        sourceId: str(row.source_id),
        ctwaClid: str(row.ctwa_clid),
        capturedAt: iso(row.captured_at) ?? new Date().toISOString(),
        ad,
      };
    });

    const notes = (await this.database.execute(sql`
      select id, author_subject, body, created_at from inbox_notes
       where conversation_id = ${conversation ? String(conversation.id) : ''}
       order by created_at desc limit 50
    `)) as unknown as Row[];

    const followUps = (await this.database.execute(sql`
      select id, assignee_subject, due_at, note, status from inbox_follow_ups
       where conversation_id = ${conversation ? String(conversation.id) : ''}
       order by due_at asc limit 50
    `)) as unknown as Row[];

    return {
      conversation: {
        handle,
        conversationId: conversation ? String(conversation.id) : null,
        state: (conversation ? String(conversation.state) : 'open') as ThreadView['conversation']['state'],
        priority: conversation ? String(conversation.priority) : 'normal',
        assignee: conversation ? str(conversation.assignee_subject) : null,
        contactName: conversation ? str(conversation.contact_name) : null,
        createdAt: conversation ? iso(conversation.created_at) : null,
      },
      contact: contact ? this.presentContact(contact, principal) : null,
      messages,
      window,
      attribution: { events: attributionEvents, lastTouch: attributionEvents[0] ?? null },
      notes: notes.map((row) => ({
        id: String(row.id),
        author: String(row.author_subject),
        body: String(row.body),
        createdAt: iso(row.created_at) ?? new Date().toISOString(),
      })),
      followUps: followUps.map((row) => ({
        id: String(row.id),
        assignee: String(row.assignee_subject),
        dueAt: iso(row.due_at) ?? '',
        note: str(row.note),
        status: String(row.status),
      })),
      savedReplies: await this.savedReplies(adAccountId),
      assignees: await this.assignees(),
    };
  }

  async savedReplies(adAccountId: string): Promise<Array<{ id: string; title: string; body: string }>> {
    const rows = (await this.database.execute(sql`
      select id, title, body from inbox_saved_replies
       where ad_account_id = ${adAccountId} and archived_at is null
       order by title asc limit 100
    `)) as unknown as Row[];
    return rows.map((row) => ({ id: String(row.id), title: String(row.title), body: String(row.body) }));
  }

  async assignees(): Promise<Array<{ subject: string; email: string; displayName: string | null }>> {
    const rows = await this.database
      .select({ id: users.id, email: users.email, displayName: users.displayName })
      .from(users)
      .orderBy(users.email);
    return rows.map((row) => ({ subject: row.id, email: row.email, displayName: row.displayName }));
  }

  // ---------------------------------------------------------------- writes

  async markRead(adAccountId: string, handleRaw: string, principal: InboxPrincipal, requestId?: string) {
    const handle = handleFromPhone(handleRaw);
    const conversation = await this.ensureConversation(adAccountId, handle);
    const id = newId('irm');
    await this.database.execute(sql`
      insert into inbox_read_marks (id, conversation_id, reader_subject, last_read_at)
      values (${id}, ${conversation.id}, ${principal.id}, now())
      on conflict (conversation_id, reader_subject) do update set last_read_at = now()
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.read_mark',
      entityType: 'inbox_conversation',
      entityId: conversation.id,
      adAccountId,
      after: { reader: principal.id, lastReadAt: new Date().toISOString() },
      requestId,
    });
    return { ok: true, conversationId: conversation.id };
  }

  async setState(
    adAccountId: string,
    handleRaw: string,
    state: 'open' | 'pending' | 'closed',
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const handle = handleFromPhone(handleRaw);
    const conversation = await this.ensureConversation(adAccountId, handle);
    const before = { state: conversation.state, closedAt: conversation.closedAt };
    const closedAt = state === 'closed' ? new Date() : null;
    await this.database.execute(sql`
      update inbox_conversations
         set state = ${state}, closed_at = ${closedAt ? closedAt.toISOString() : null}::timestamptz, updated_at = now()
       where id = ${conversation.id}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.state',
      entityType: 'inbox_conversation',
      entityId: conversation.id,
      adAccountId,
      before,
      after: { state, closedAt },
      requestId,
    });
    if (before.state !== state) {
      await this.triggers.record({
        adAccountId,
        kind: 'conversation_state',
        contactKey: handle,
        eventKey: state,
        payload: { from: before.state, to: state, conversationId: conversation.id },
      });
    }
    return { ok: true, conversationId: conversation.id, state };
  }

  async assign(
    adAccountId: string,
    handleRaw: string,
    assignee: string | null,
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const handle = handleFromPhone(handleRaw);
    if (assignee) {
      const known = await this.database.select({ id: users.id }).from(users);
      if (!known.some((row) => row.id === assignee)) {
        throw new NotFoundException('المستخدم المطلوب غير موجود في البوابة');
      }
    }
    const conversation = await this.ensureConversation(adAccountId, handle);
    const before = { assignee: conversation.assignee };
    await this.database.execute(sql`
      update inbox_conversations set assignee_subject = ${assignee}, updated_at = now() where id = ${conversation.id}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.assign',
      entityType: 'inbox_conversation',
      entityId: conversation.id,
      adAccountId,
      before,
      after: { assignee },
      requestId,
    });
    return { ok: true, conversationId: conversation.id, assignee };
  }

  async addNote(adAccountId: string, handleRaw: string, body: string, principal: InboxPrincipal, requestId?: string) {
    const handle = handleFromPhone(handleRaw);
    const conversation = await this.ensureConversation(adAccountId, handle);
    const id = newId('inm');
    await this.database.execute(sql`
      insert into inbox_notes (id, conversation_id, author_subject, body)
      values (${id}, ${conversation.id}, ${principal.id}, ${body})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.note',
      entityType: 'inbox_note',
      entityId: id,
      adAccountId,
      after: { conversationId: conversation.id, body },
      requestId,
    });
    return { ok: true, id };
  }

  async createFollowUp(
    adAccountId: string,
    handleRaw: string,
    input: { dueAt: Date; note?: string | null; assignee?: string | null },
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const handle = handleFromPhone(handleRaw);
    const conversation = await this.ensureConversation(adAccountId, handle);
    const id = newId('ifu');
    const assignee = input.assignee || conversation.assignee || principal.id;
    await this.database.execute(sql`
      insert into inbox_follow_ups (id, conversation_id, assignee_subject, due_at, note, status, created_by)
      values (${id}, ${conversation.id}, ${assignee}, ${input.dueAt.toISOString()}::timestamptz, ${input.note ?? null}, 'open', ${principal.id})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.follow_up',
      entityType: 'inbox_follow_up',
      entityId: id,
      adAccountId,
      after: { conversationId: conversation.id, dueAt: input.dueAt.toISOString(), assignee },
      requestId,
    });
    return { ok: true, id, assignee };
  }

  async closeFollowUp(
    adAccountId: string,
    handleRaw: string,
    followUpId: string,
    status: 'done' | 'cancelled',
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const handle = handleFromPhone(handleRaw);
    const conversation = await this.ensureConversation(adAccountId, handle);
    const rows = (await this.database.execute(sql`
      select id, status from inbox_follow_ups where id = ${followUpId} and conversation_id = ${conversation.id} limit 1
    `)) as unknown as Row[];
    const existingFollowUp = rows[0];
    if (!existingFollowUp) throw new NotFoundException('المتابعة غير موجودة على هذه المحادثة');
    const completedAt = status === 'done' ? new Date() : null;
    await this.database.execute(sql`
      update inbox_follow_ups set status = ${status}, completed_at = ${completedAt ? completedAt.toISOString() : null}::timestamptz where id = ${followUpId}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.follow_up_status',
      entityType: 'inbox_follow_up',
      entityId: followUpId,
      adAccountId,
      before: { status: String(existingFollowUp.status) },
      after: { status },
      requestId,
    });
    return { ok: true, id: followUpId, status };
  }

  async createSavedReply(
    adAccountId: string,
    input: { title: string; body: string },
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const id = newId('isr');
    await this.database.execute(sql`
      insert into inbox_saved_replies (id, ad_account_id, title, body, created_by)
      values (${id}, ${adAccountId}, ${input.title}, ${input.body}, ${principal.id})
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.saved_reply',
      entityType: 'inbox_saved_reply',
      entityId: id,
      adAccountId,
      after: { title: input.title },
      requestId,
    });
    return { ok: true, id };
  }

  async archiveSavedReply(adAccountId: string, id: string, principal: InboxPrincipal, requestId?: string) {
    await this.database.execute(sql`
      update inbox_saved_replies set archived_at = now() where id = ${id} and ad_account_id = ${adAccountId}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.saved_reply_archive',
      entityType: 'inbox_saved_reply',
      entityId: id,
      adAccountId,
      requestId,
    });
    return { ok: true, id };
  }

  /**
   * A reply from the inbox. Free-form text is refused locally once the 24-hour
   * window has closed, with the reason, instead of being sent and rejected by
   * Meta; an approved template is allowed either way. The send itself is the
   * connector's, so nothing here writes a message row by hand.
   */
  async sendReply(
    adAccountId: string,
    handleRaw: string,
    input: { text?: string; template?: { name: string; language: string; bodyParams?: string[]; headerParams?: string[] } },
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const handle = handleFromPhone(handleRaw);
    const conversation = await this.ensureConversation(adAccountId, handle);
    const verdict = await assertWindowOpen(this.database, handle);
    const window = {
      open: verdict.state.open,
      lastInboundAt: verdict.state.lastInboundAt,
      closesAt: verdict.state.expiresAt,
      reason: verdict.reason ?? null,
    };

    if (!input.template && !window.open) {
      await this.audit.record({
        actorType: 'user',
        actorId: principal.id,
        action: 'inbox.send_refused',
        entityType: 'inbox_conversation',
        entityId: conversation.id,
        adAccountId,
        after: { reason: verdict.reason ?? null, code: verdict.code ?? null, lastInboundAt: window.lastInboundAt?.toISOString() ?? null },
        requestId,
      });
      throw new ConflictException({
        message: verdict.reason,
        code: verdict.code ?? 'window_closed',
        window: {
          open: window.open,
          lastInboundAt: window.lastInboundAt ? window.lastInboundAt.toISOString() : null,
          closesAt: window.closesAt ? window.closesAt.toISOString() : null,
        },
      });
    }

    const outcome = await this.whatsapp.send(
      { to: handle, text: input.text, template: input.template, source: 'inbox' },
      `inbox:${principal.id}`,
    );

    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: outcome.ok ? 'inbox.send' : 'inbox.send_failed',
      entityType: 'inbox_conversation',
      entityId: conversation.id,
      adAccountId,
      after: {
        kind: input.template ? 'template' : 'text',
        template: input.template?.name ?? null,
        messageId: (outcome.body as Record<string, unknown>)?.messageId ?? null,
        status: (outcome.body as Record<string, unknown>)?.status ?? null,
        error: (outcome.body as Record<string, unknown>)?.error ?? null,
      },
      requestId,
    });

    // One place that says why a send did not leave, in the connector's own
    // words: its refusal code and its Arabic sentence, never a bare status.
    const body = outcome.body as Record<string, any>;
    const refusal = outcome.ok
      ? null
      : {
          code:
            (body?.code as string | null) ??
            (typeof body?.error === 'object' && body?.error ? (body.error.title as string | null) : null) ??
            (typeof body?.error === 'string' ? 'connector_not_configured' : 'send_failed'),
          reason:
            (typeof body?.error === 'object' && body?.error
              ? (body.error.arabic as string | null) ?? (body.error.message as string | null)
              : null) ??
            (typeof body?.error === 'string' ? body.error : null) ??
            'لم يقبل الموصل إرسال هذه الرسالة',
          problems: Array.isArray(body?.problems) ? (body.problems as string[]) : [],
        };

    return {
      ok: outcome.ok,
      status: outcome.status,
      body: outcome.body,
      refusal,
      window: {
        open: window.open,
        reason: window.reason,
        lastInboundAtIso: window.lastInboundAt ? window.lastInboundAt.toISOString() : null,
        closesAtIso: window.closesAt ? window.closesAt.toISOString() : null,
      },
    };
  }

  // ----------------------------------------------------------- attribution

  /**
   * Walk the inbound messages that carry a referral and record any that are not
   * recorded yet. Idempotent: the unique key is (account, contact, message,
   * source), so re-running costs a no-op.
   */
  async scanAttribution(adAccountId: string, principal: InboxPrincipal, requestId?: string, limit = 500) {
    const rows = await recentMessages(this.database, Math.min(Math.max(limit, 1), 2000));
    const inbound = rows.filter((row) => row.direction === 'inbound');
    let recorded = 0;
    for (const row of inbound) {
      const done = await this.recordReferral(adAccountId, row);
      if (done) recorded += 1;
    }

    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.attribution_scan',
      entityType: 'inbox_attribution',
      entityId: adAccountId,
      adAccountId,
      after: { scanned: inbound.length, recorded },
      requestId,
    });
    return { scanned: inbound.length, recorded };
  }

  /** Record a referral the caller already holds (lead intake with ad ids). */
  async recordAttributionEvent(
    adAccountId: string,
    input: {
      contactKey: string;
      source: string;
      campaignId?: string | null;
      adGroupId?: string | null;
      adId?: string | null;
      sourceId?: string | null;
      sourceType?: string | null;
      ctwaClid?: string | null;
      raw?: Record<string, unknown> | null;
    },
    principal: InboxPrincipal,
    requestId?: string,
  ) {
    const contactKey = handleFromPhone(input.contactKey);
    if (!contactKey) throw new NotFoundException('رقم العميل غير صالح');
    const id = newId('iia');
    await this.database.execute(sql`
      insert into inbox_lead_attribution
        (id, ad_account_id, channel, contact_key, source, ctwa_clid, source_id, source_type, ad_id, ad_group_id, campaign_id, raw)
      values (${id}, ${adAccountId}, 'whatsapp', ${contactKey}, ${input.source}, ${input.ctwaClid ?? null},
              ${input.sourceId ?? null}, ${input.sourceType ?? null}, ${input.adId ?? null},
              ${input.adGroupId ?? null}, ${input.campaignId ?? null}, ${input.raw ? JSON.stringify(input.raw) : null}::jsonb)
      on conflict do nothing
    `);
    await this.refreshTouches(adAccountId, contactKey);
    await this.audit.record({
      actorType: 'user',
      actorId: principal.id,
      action: 'inbox.attribution',
      entityType: 'inbox_attribution',
      entityId: id,
      adAccountId,
      after: { contactKey, source: input.source, campaignId: input.campaignId ?? null, adId: input.adId ?? null },
      requestId,
    });
    return { ok: true, id };
  }

  private async scanAttributionForContact(adAccountId: string, handle: string, actor: string) {
    const rows = (await threadFor(this.database, handle, 300)).filter((row) => row.direction === 'inbound');
    let recorded = 0;
    for (const row of rows) {
      const done = await this.recordReferral(adAccountId, row);
      if (done) recorded += 1;
    }
    if (recorded > 0) this.logger.info({ handle, recorded, actor }, 'inbox attribution recorded');
    return recorded;
  }

  /**
   * One inbound message becomes at most one attribution row. The referral is
   * read from the fields the channel module already lifted (ctwa_clid,
   * source_url, source_id, source_type, headline), never parsed out of raw
   * jsonb here.
   */
  private async recordReferral(
    adAccountId: string,
    message: { waId: string; providerMessageId: string | null; createdAt: Date | string; ctwaClid?: string | null; referralSourceUrl?: string | null; referralSourceId?: string | null; referralSourceType?: string | null; referralHeadline?: string | null },
  ): Promise<boolean> {
    const hasReferral = Boolean(message.ctwaClid || message.referralSourceId || message.referralSourceUrl);
    if (!hasReferral) return false;
    const adId = (message.referralSourceType ?? '').toLowerCase() === 'ad' ? message.referralSourceId ?? null : null;
    const capturedAt = message.createdAt instanceof Date ? message.createdAt : new Date(String(message.createdAt));
    const id = newId('iia');
    const inserted = (await this.database.execute(sql`
      insert into inbox_lead_attribution
        (id, ad_account_id, channel, contact_key, provider_message_id, source, ctwa_clid, source_url, source_id,
         source_type, headline, ad_id, captured_at)
      values (${id}, ${adAccountId}, 'whatsapp', ${message.waId}, ${message.providerMessageId}, 'whatsapp-referral',
              ${message.ctwaClid ?? null}, ${message.referralSourceUrl ?? null}, ${message.referralSourceId ?? null},
              ${message.referralSourceType ?? null}, ${message.referralHeadline ?? null}, ${adId},
              ${capturedAt.toISOString()}::timestamptz)
      on conflict do nothing
      returning id
    `)) as unknown as Row[];
    if (inserted.length === 0) return false;
    await this.refreshTouches(adAccountId, message.waId);
    return true;
  }

  /**
   * First touch is the earliest referral for the contact, last touch the newest,
   * recomputed after every insert so a backfill out of order cannot leave the
   * flags on the wrong rows.
   */
  private async refreshTouches(adAccountId: string, handle: string) {
    await this.database.execute(sql`
      with ordered as (
        select id,
               row_number() over (order by captured_at asc, id asc) as first_rank,
               row_number() over (order by captured_at desc, id desc) as last_rank
          from inbox_lead_attribution
         where ad_account_id = ${adAccountId} and contact_key = ${handle}
      )
      update inbox_lead_attribution a
         set first_touch = (o.first_rank = 1),
             last_touch = (o.last_rank = 1)
        from ordered o
       where a.id = o.id
    `);
  }

  // -------------------------------------------------------------- helpers

  private async resolveAds(adAccountId: string, adIds: string[]): Promise<Map<string, AdReference>> {
    const unique = [...new Set(adIds)].filter(Boolean);
    if (unique.length === 0) return new Map();
    const rows = (await this.database.execute(sql`
      select a.id as ad_id, a.name as ad_name,
             g.id as ad_group_id, g.name as ad_group_name,
             c.id as campaign_id, c.name as campaign_name
        from ads a
        join ad_groups g on g.id = a.ad_group_id
        join campaigns c on c.id = g.campaign_id
       where a.ad_account_id = ${adAccountId}
         and a.id in (${sql.join(unique.map((value) => sql`${value}`), sql`, `)})
    `)) as unknown as Row[];
    const map = new Map<string, AdReference>();
    for (const row of rows) {
      map.set(String(row.ad_id), {
        adId: String(row.ad_id),
        adName: String(row.ad_name),
        adGroupId: String(row.ad_group_id),
        adGroupName: String(row.ad_group_name),
        campaignId: String(row.campaign_id),
        campaignName: String(row.campaign_name),
      });
    }
    return map;
  }

  private presentContact(contact: CrmContact, principal: InboxPrincipal) {
    return {
      id: contact.id,
      name: contact.name,
      phone: principal.canSeePhone ? contact.phone : maskPhone(contact.phone),
      stage: contact.stage,
      source: contact.source,
    };
  }

  /** Create the conversation row the first time somebody changes it. */
  private async ensureConversation(adAccountId: string, handle: string) {
    if (!handle) throw new NotFoundException('رقم المحادثة غير صالح');
    const existing = (await this.database.execute(sql`
      select id, state, assignee_subject, contact_name, closed_at
        from inbox_conversations
       where ad_account_id = ${adAccountId} and channel = 'whatsapp' and external_handle = ${handle}
       limit 1
    `)) as unknown as Row[];
    const current = existing[0];
    if (current) {
      const row = current;
      return {
        id: String(row.id),
        state: String(row.state),
        assignee: str(row.assignee_subject),
        contactName: str(row.contact_name),
        closedAt: str(row.closed_at),
      };
    }

    const facts = (await this.database.execute(sql`
      select max(created_at) as last_activity_at,
             max(created_at) filter (where direction = 'inbound') as last_inbound_at,
             (array_agg(contact_name order by created_at desc))[1] as contact_name
        from whatsapp_messages where wa_id = ${handle}
    `)) as unknown as Row[];
    const contacts = await this.crm.byHandles([handle]);
    const contact = contacts.get(handle) ?? null;
    const id = newId('icv');
    await this.database.execute(sql`
      insert into inbox_conversations
        (id, ad_account_id, channel, external_handle, crm_customer_id, contact_name, last_activity_at, last_inbound_at)
      values (${id}, ${adAccountId}, 'whatsapp', ${handle}, ${contact?.id ?? null},
              ${str(facts[0]?.contact_name) ?? contact?.name ?? null},
              ${facts[0]?.last_activity_at ? new Date(String(facts[0].last_activity_at)).toISOString() : null}::timestamptz,
              ${facts[0]?.last_inbound_at ? new Date(String(facts[0].last_inbound_at)).toISOString() : null}::timestamptz)
      on conflict do nothing
    `);
    const created = (await this.database.execute(sql`
      select id, state, assignee_subject, contact_name, closed_at from inbox_conversations
       where ad_account_id = ${adAccountId} and channel = 'whatsapp' and external_handle = ${handle} limit 1
    `)) as unknown as Row[];
    const row = created[0];
    if (!row) throw new NotFoundException('تعذّر إنشاء المحادثة');
    return {
      id: String(row.id),
      state: String(row.state),
      assignee: str(row.assignee_subject),
      contactName: str(row.contact_name),
      closedAt: str(row.closed_at),
    };
  }
}

