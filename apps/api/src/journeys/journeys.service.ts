import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { approvedTemplate } from '@raqeem/whatsapp';
import { newId, type Logger } from '@raqeem/shared';
import { AuditService } from '../audit/audit.service';
import { DB, LOGGER } from '../common/tokens';
import { readConnectorAnswer } from '../messages/connector-outcome';
import { previewOf, templateBody } from '../messages/templates';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { SendService } from '../messages/send.service';
import { TemplatesService } from '../templates/templates.service';

type Row = Record<string, unknown>;

export interface JourneyStepInput {
  kind: 'send_template' | 'wait' | 'branch' | 'end';
  config?: Record<string, unknown>;
}

export interface JourneyInput {
  name: string;
  trigger: Record<string, unknown>;
  steps: JourneyStepInput[];
  sendCapPerTick?: number;
}

export interface TickOptions {
  dryRun?: boolean;
  runLimit?: number;
}

export interface TickResult {
  triggersConsumed: number;
  entered: number;
  recovered: number;
  advanced: number;
  sent: number;
  refused: number;
  waiting: number;
  completed: number;
  paused: number;
  capped: number;
  previews: Array<Record<string, unknown>>;
}

function rows(result: unknown): Row[] {
  return (result as Row[]) ?? [];
}

/**
 * Journeys: a trigger, a list of steps, and the running of them.
 *
 * Two properties matter more than features here.
 *
 * 1. A send happens once. The run-step row is inserted before the connector is
 *    called, and a conflict on (run_id, position) means that step already ran,
 *    so a crash between the send and the commit cannot produce a second message.
 * 2. It can be stopped. The journey's status is re-read before every single
 *    send, so pausing takes effect on the next message rather than the next
 *    tick, and a per-journey cap bounds how much one tick can emit.
 */
@Injectable()
export class JourneysService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(WhatsappService) private readonly whatsapp: WhatsappService,
    @Inject(SendService) private readonly sends: SendService,
    @Inject(TemplatesService) private readonly templates: TemplatesService,
  ) {}

  private async journey(adAccountId: string, id: string): Promise<Row | null> {
    const found = rows(
      await this.database.execute(sql`
        select * from journeys where id = ${id} and ad_account_id = ${adAccountId} limit 1
      `),
    );
    return found[0] ?? null;
  }

  async list(adAccountId: string) {
    const list = rows(
      await this.database.execute(sql`
        select j.id, j.name, j.status, j.trigger, j.send_cap_per_tick, j.created_by, j.created_at, j.updated_at,
               (select count(*) from journey_steps s where s.journey_id = j.id)::int as step_count,
               (select count(*) from journey_runs r where r.journey_id = j.id and r.status = 'active')::int as active_runs,
               (select count(*) from journey_runs r where r.journey_id = j.id)::int as total_runs
          from journeys j
         where j.ad_account_id = ${adAccountId} and j.archived_at is null
         order by j.created_at desc
      `),
    );
    return list.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      status: String(row.status),
      trigger: (row.trigger ?? {}) as Record<string, unknown>,
      sendCapPerTick: Number(row.send_cap_per_tick ?? 20),
      createdBy: String(row.created_by),
      createdAt: new Date(String(row.created_at)).toISOString(),
      updatedAt: new Date(String(row.updated_at)).toISOString(),
      stepCount: Number(row.step_count ?? 0),
      activeRuns: Number(row.active_runs ?? 0),
      totalRuns: Number(row.total_runs ?? 0),
    }));
  }

  async detail(adAccountId: string, id: string) {
    const journey = await this.journey(adAccountId, id);
    if (!journey) throw new NotFoundException(`journey ${id} not found`);
    const steps = rows(
      await this.database.execute(sql`
        select id, position, kind, config from journey_steps where journey_id = ${id} order by position
      `),
    );
    const runs = rows(
      await this.database.execute(sql`
        select r.id, r.contact_key, r.wa_id, r.status, r.current_position, r.next_run_at, r.entered_at,
               r.exited_at, r.exit_reason
          from journey_runs r
         where r.journey_id = ${id}
         order by r.entered_at desc
         limit 50
      `),
    );
    const runIds = runs.map((row) => String(row.id));
    const log = runIds.length
      ? rows(
          await this.database.execute(sql`
            select run_id, position, kind, status, detail, message_id, created_at
              from journey_run_steps
             where run_id in (${sql.join(
               runIds.map((runId) => sql`${runId}`),
               sql`, `,
             )})
             order by created_at desc
             limit 200
          `),
        )
      : [];
    return {
      id: String(journey.id),
      name: String(journey.name),
      status: String(journey.status),
      trigger: (journey.trigger ?? {}) as Record<string, unknown>,
      sendCapPerTick: Number(journey.send_cap_per_tick ?? 20),
      createdBy: String(journey.created_by),
      createdAt: new Date(String(journey.created_at)).toISOString(),
      steps: steps.map((row) => ({
        id: String(row.id),
        position: Number(row.position),
        kind: String(row.kind),
        config: (row.config ?? {}) as Record<string, unknown>,
      })),
      runs: runs.map((row) => ({
        id: String(row.id),
        contactKey: String(row.contact_key),
        waId: String(row.wa_id),
        status: String(row.status),
        currentPosition: Number(row.current_position),
        nextRunAt: new Date(String(row.next_run_at)).toISOString(),
        enteredAt: new Date(String(row.entered_at)).toISOString(),
        exitedAt: row.exited_at ? new Date(String(row.exited_at)).toISOString() : null,
        exitReason: row.exit_reason ? String(row.exit_reason) : null,
        log: log
          .filter((entry) => String(entry.run_id) === String(row.id))
          .map((entry) => ({
            position: Number(entry.position),
            kind: String(entry.kind),
            status: String(entry.status),
            detail: (entry.detail ?? {}) as Record<string, unknown>,
            messageId: entry.message_id ? String(entry.message_id) : null,
            at: new Date(String(entry.created_at)).toISOString(),
          })),
      })),
    };
  }

  async create(adAccountId: string, input: JourneyInput, actor: string, requestId?: string) {
    const id = newId('jrn');
    await this.database.execute(sql`
      insert into journeys (id, ad_account_id, name, status, trigger, send_cap_per_tick, created_by)
      values (${id}, ${adAccountId}, ${input.name}, 'draft', ${JSON.stringify(input.trigger)}::jsonb,
              ${input.sendCapPerTick ?? 20}, ${actor})
    `);
    await this.replaceSteps(id, input.steps);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'journey.created',
      entityType: 'journey',
      entityId: id,
      adAccountId,
      after: { name: input.name, steps: input.steps.length, trigger: input.trigger },
      requestId,
    });
    return this.detail(adAccountId, id);
  }

  async update(adAccountId: string, id: string, input: JourneyInput, actor: string, requestId?: string) {
    const journey = await this.journey(adAccountId, id);
    if (!journey) throw new NotFoundException(`journey ${id} not found`);
    await this.database.execute(sql`
      update journeys
         set name = ${input.name},
             trigger = ${JSON.stringify(input.trigger)}::jsonb,
             send_cap_per_tick = ${input.sendCapPerTick ?? Number(journey.send_cap_per_tick ?? 20)},
             updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    await this.replaceSteps(id, input.steps);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'journey.updated',
      entityType: 'journey',
      entityId: id,
      adAccountId,
      before: { name: journey.name, status: journey.status },
      after: { name: input.name, steps: input.steps.length, trigger: input.trigger },
      requestId,
    });
    return this.detail(adAccountId, id);
  }

  /** Pausing is a single row, read again before every send, so it takes effect at once. */
  async setStatus(
    adAccountId: string,
    id: string,
    status: 'draft' | 'active' | 'paused' | 'archived',
    actor: string,
    requestId?: string,
  ) {
    const journey = await this.journey(adAccountId, id);
    if (!journey) throw new NotFoundException(`journey ${id} not found`);
    await this.database.execute(sql`
      update journeys
         set status = ${status},
             archived_at = ${status === 'archived' ? new Date().toISOString() : null}::timestamptz,
             updated_at = now()
       where id = ${id} and ad_account_id = ${adAccountId}
    `);
    await this.audit.record({
      actorType: 'user',
      actorId: actor,
      action: 'journey.status',
      entityType: 'journey',
      entityId: id,
      adAccountId,
      before: { status: journey.status },
      after: { status },
      requestId,
    });
    return { ok: true, id, status };
  }

  private async replaceSteps(journeyId: string, steps: JourneyStepInput[]) {
    await this.database.execute(sql`delete from journey_steps where journey_id = ${journeyId}`);
    for (const [position, step] of steps.entries()) {
      await this.database.execute(sql`
        insert into journey_steps (id, journey_id, position, kind, config)
        values (${newId('jst')}, ${journeyId}, ${position}, ${step.kind}, ${JSON.stringify(step.config ?? {})}::jsonb)
      `);
    }
  }

  /** One tick: consume triggers into entries, recover anyone the triggers missed, then walk every run that is due. */
  async tick(adAccountId: string, options: TickOptions = {}): Promise<TickResult> {
    const dryRun = options.dryRun === true;
    const runLimit = Math.min(Math.max(options.runLimit ?? 100, 1), 500);
    const result: TickResult = {
      triggersConsumed: 0,
      entered: 0,
      recovered: 0,
      advanced: 0,
      sent: 0,
      refused: 0,
      waiting: 0,
      completed: 0,
      paused: 0,
      capped: 0,
      previews: [],
    };
    const sends = new Map<string, number>();
    const context = { dryRun, sends, result };

    result.triggersConsumed = await this.consumeTriggers(adAccountId, context);
    result.recovered = await this.recoverNoReply(adAccountId, context);
    await this.walkDueRuns(adAccountId, runLimit, context);
    return result;
  }

  /**
   * The interval's entry point: one tick per account that has something active,
   * behind a Postgres advisory lock so two API instances cannot both walk the
   * same runs. When nothing is active this is a single indexed query and stops.
   */
  async tickAll(): Promise<{ accounts: number }> {
    const lock = rows(
      await this.database.execute(sql`select pg_try_advisory_lock(hashtext('journeys.tick')) as ok`),
    )[0];
    if (!lock || lock.ok !== true) return { accounts: 0 };
    try {
      const accounts = rows(
        await this.database.execute(sql`
          select distinct ad_account_id from journeys where status = 'active' and archived_at is null
        `),
      );
      for (const account of accounts) {
        await this.tick(String(account.ad_account_id), { runLimit: 200 });
      }
      return { accounts: accounts.length };
    } finally {
      await this.database.execute(sql`select pg_advisory_unlock(hashtext('journeys.tick'))`);
    }
  }

  private async activeJourneys(adAccountId: string): Promise<Row[]> {
    return rows(
      await this.database.execute(sql`
        select id, name, status, trigger, send_cap_per_tick
          from journeys
         where ad_account_id = ${adAccountId} and status = 'active' and archived_at is null
      `),
    );
  }

  /** The address a contact can be reached at on a channel, or null. */
  private async addressFor(adAccountId: string, channel: 'email' | 'sms', contactKey: string): Promise<string | null> {
    const found = rows(
      await this.database.execute(sql`
        select address from contact_addresses
         where ad_account_id = ${adAccountId} and channel = ${channel}
           and (contact_key = ${contactKey}
                or regexp_replace(contact_key, '[^0-9]', '', 'g') = regexp_replace(${contactKey}, '[^0-9]', '', 'g'))
         limit 1
      `),
    )[0];
    return found ? String(found.address) : null;
  }

  private triggerMatches(trigger: Record<string, unknown>, kind: string, eventKey: string | null): boolean {
    if (String(trigger.kind ?? '') !== kind) return false;
    if (kind === 'tracking_event' || kind === 'conversation_state') {
      const wanted = trigger.eventName ?? trigger.state ?? null;
      return wanted === null || wanted === undefined || String(wanted) === String(eventKey ?? '');
    }
    return true;
  }

  private async enter(
    adAccountId: string,
    journeyId: string,
    contactKey: string,
    payload: Record<string, unknown>,
    context: { dryRun: boolean; result: TickResult },
  ): Promise<boolean> {
    if (context.dryRun) {
      context.result.previews.push({ journeyId, contactKey, would: 'enter', payload });
      return false;
    }
    const inserted = rows(
      await this.database.execute(sql`
        insert into journey_runs (id, journey_id, ad_account_id, contact_key, wa_id, status, current_position, trigger_payload)
        values (${newId('jru')}, ${journeyId}, ${adAccountId}, ${contactKey}, ${contactKey}, 'active', 0,
                ${JSON.stringify(payload)}::jsonb)
        on conflict (ad_account_id, contact_key) where status = 'active' do nothing
        returning id
      `),
    );
    return inserted.length > 0;
  }

  private async consumeTriggers(adAccountId: string, context: { dryRun: boolean; result: TickResult }): Promise<number> {
    const pending = rows(
      await this.database.execute(sql`
        select id, kind, contact_key, event_key, payload
          from journey_triggers
         where ad_account_id = ${adAccountId} and consumed_at is null
         order by occurred_at
         limit 200
      `),
    );
    if (pending.length === 0) return 0;
    const journeys = await this.activeJourneys(adAccountId);
    let consumed = 0;
    for (const trigger of pending) {
      const kind = String(trigger.kind);
      const eventKey = trigger.event_key ? String(trigger.event_key) : null;
      const contactKey = String(trigger.contact_key);
      for (const journey of journeys) {
        const definition = (journey.trigger ?? {}) as Record<string, unknown>;
        if (!this.triggerMatches(definition, kind, eventKey)) continue;
        const entered = await this.enter(
          adAccountId,
          String(journey.id),
          contactKey,
          { trigger: kind, eventKey, ...(trigger.payload as Record<string, unknown> | null) },
          context,
        );
        if (entered) context.result.entered += 1;
      }
      if (!context.dryRun) {
        await this.database.execute(sql`update journey_triggers set consumed_at = now() where id = ${String(trigger.id)}`);
        consumed += 1;
      }
    }
    return consumed;
  }

  /**
   * The safety net for the no-reply trigger, and for any event that never made
   * it into a trigger row: it reads the conversations themselves, so a contact
   * whose event was lost is still reached.
   */
  private async recoverNoReply(adAccountId: string, context: { dryRun: boolean; result: TickResult }): Promise<number> {
    const journeys = (await this.activeJourneys(adAccountId)).filter(
      (journey) => String(((journey.trigger ?? {}) as Record<string, unknown>).kind ?? '') === 'no_reply',
    );
    let recovered = 0;
    for (const journey of journeys) {
      const definition = (journey.trigger ?? {}) as Record<string, unknown>;
      const hours = Number(definition.hours ?? 24);
      const candidates = rows(
        await this.database.execute(sql`
          with last as (
            select wa_id,
                   max(created_at) filter (where direction = 'inbound') as last_inbound,
                   max(created_at) filter (where direction = 'outbound') as last_outbound
              from whatsapp_messages
             group by wa_id
          )
          select l.wa_id, l.last_inbound, l.last_outbound
            from last l
           where l.last_inbound is not null
             and l.last_inbound < now() - (${hours}::int || ' hours')::interval
             and (l.last_outbound is null or l.last_outbound < l.last_inbound)
             and not exists (
               select 1 from journey_runs r
                where r.ad_account_id = ${adAccountId} and r.contact_key = l.wa_id and r.status = 'active'
             )
           order by l.last_inbound
           limit 50
        `),
      );
      for (const candidate of candidates) {
        const entered = await this.enter(
          adAccountId,
          String(journey.id),
          String(candidate.wa_id),
          {
            trigger: 'no_reply',
            lastInboundAt: candidate.last_inbound ? new Date(String(candidate.last_inbound)).toISOString() : null,
          },
          context,
        );
        if (entered) {
          recovered += 1;
          context.result.recovered += 1;
        }
      }
    }
    return recovered;
  }

  private async walkDueRuns(
    adAccountId: string,
    limit: number,
    context: { dryRun: boolean; sends: Map<string, number>; result: TickResult },
  ) {
    const due = rows(
      await this.database.execute(sql`
        select r.id, r.journey_id, r.contact_key, r.wa_id, r.current_position, r.entered_at
          from journey_runs r
          join journeys j on j.id = r.journey_id
         where r.ad_account_id = ${adAccountId}
           and r.status = 'active'
           and r.next_run_at <= now()
           and j.status = 'active'
           and j.archived_at is null
         order by r.next_run_at
         limit ${limit}
      `),
    );
    for (const run of due) {
      await this.advance(adAccountId, run, context);
    }
  }

  private async stepsOf(journeyId: string) {
    const list = rows(
      await this.database.execute(sql`
        select position, kind, config from journey_steps where journey_id = ${journeyId} order by position
      `),
    );
    return list.map((row) => ({
      position: Number(row.position),
      kind: String(row.kind),
      config: (row.config ?? {}) as Record<string, unknown>,
    }));
  }

  private async advance(
    adAccountId: string,
    run: Row,
    context: { dryRun: boolean; sends: Map<string, number>; result: TickResult },
  ) {
    const runId = String(run.id);
    const journeyId = String(run.journey_id);
    const contactKey = String(run.contact_key);
    const steps = await this.stepsOf(journeyId);
    let position = Number(run.current_position ?? 0);
    let walked = 0;

    while (walked < 50) {
      walked += 1;
      const step = steps.find((candidate) => candidate.position === position);
      if (!step) {
        if (!context.dryRun) await this.closeRun(runId, 'completed', 'انتهت الخطوات');
        context.result.completed += 1;
        return;
      }

      const existing = rows(
        await this.database.execute(sql`
          select id, status from journey_run_steps where run_id = ${runId} and position = ${position} limit 1
        `),
      )[0];

      if (step.kind === 'end') {
        if (!context.dryRun) await this.closeRun(runId, 'completed', 'نهاية الرحلة');
        context.result.completed += 1;
        return;
      }

      if (step.kind === 'send_template') {
        if (existing) {
          position += 1;
          continue;
        }
        const journey = await this.journey(adAccountId, journeyId);
        if (!journey || String(journey.status) !== 'active') {
          context.result.paused += 1;
          return;
        }
        const cap = Number(journey.send_cap_per_tick ?? 20);
        const used = context.sends.get(journeyId) ?? 0;
        if (used >= cap) {
          context.result.capped += 1;
          return;
        }
        const config = step.config as {
          template?: string;
          language?: string;
          params?: string[];
          channel?: 'whatsapp' | 'email' | 'sms';
          templateId?: string;
        };
        const name = String(config.template ?? '');
        const language = String(config.language ?? 'ar');
        const params = Array.isArray(config.params) ? config.params.map((value) => String(value)) : [];
        // The step's channel is free-form config, so an existing journey with no
        // channel keeps sending on WhatsApp with no data migration.
        const stepChannel = config.channel ?? 'whatsapp';
        const stepTemplateId = config.templateId ?? null;
        // The WhatsApp approval gate only applies to a WhatsApp step. An email
        // or SMS step is gated by the library row inside SendService, so calling
        // approvedTemplate for it would refuse a step that has no Meta template.
        const approved: { ok: boolean; code?: string; reason?: string; row?: { components?: unknown } } =
          stepChannel === 'whatsapp' ? await approvedTemplate(this.database, name, language) : { ok: true };
        const body = approved.row ? templateBody(approved.row.components) : null;

        if (context.dryRun) {
          if (stepChannel === 'whatsapp') {
            context.result.previews.push({
              journeyId,
              contactKey,
              position,
              would: 'send_template',
              ...previewOf({ templateName: name, language, params, body }),
            });
          } else {
            // An email or SMS step previews the library template rendered for
            // this contact, with their address, before anything is written.
            const address = await this.addressFor(adAccountId, stepChannel, contactKey);
            const templateRow = stepTemplateId
              ? rows(await this.database.execute(sql`select * from message_templates where id = ${stepTemplateId} limit 1`))[0]
              : undefined;
            const rendered = templateRow
              ? this.templates.render(templateRow, { name: params[0] ?? '', phone: contactKey })
              : { ok: false, reason: 'template_not_approved' as const };
            context.result.previews.push({
              journeyId,
              contactKey,
              position,
              would: 'send_template',
              channel: stepChannel,
              address,
              ...(rendered.ok
                ? { body: rendered.text, subject: rendered.subject ?? null }
                : { reason: rendered.reason ?? 'template_not_approved' }),
            });
          }
          position += 1;
          continue;
        }

        const stepId = newId('jrs');
        const inserted = rows(
          await this.database.execute(sql`
            insert into journey_run_steps (id, run_id, journey_id, position, kind, status, detail)
            values (${stepId}, ${runId}, ${journeyId}, ${position}, 'send_template', 'pending',
                    ${JSON.stringify({ template: name, language, params })}::jsonb)
            on conflict (run_id, position) do nothing
            returning id
          `),
        );
        if (inserted.length === 0) {
          position += 1;
          continue;
        }
        if (stepChannel === 'whatsapp' && !approved.ok) {
          await this.recordStep(stepId, 'failed', { code: approved.code ?? 'template_not_approved', reason: approved.reason ?? null });
          await this.closeRun(runId, 'exited', `القالب غير معتمد: ${approved.code ?? ''}`);
          context.result.refused += 1;
          return;
        }

        if (stepChannel !== 'whatsapp') {
          // Email and SMS steps go through the one send path, so the gate, the
          // consent check and the per-recipient row are the same as a campaign's.
          const address = await this.addressFor(adAccountId, stepChannel, contactKey);
          if (!address) {
            await this.recordStep(stepId, 'failed', { code: 'invalid_address', reason: 'لا عنوان لهذا العميل على هذه القناة' });
            context.result.refused += 1;
            return;
          }
          context.sends.set(journeyId, used + 1);
          const sent = await this.sends.sendMessage({
            adAccountId,
            channel: stepChannel,
            journeyRunId: runId,
            journeyRunStepId: stepId,
            templateId: stepTemplateId,
            templateName: name || null,
            language,
            contactId: contactKey,
            address,
            variables: { name: params[0] ?? '', phone: contactKey },
            requestedBy: 'journey',
          });
          if (sent.status === 'sent') {
            await this.recordStep(stepId, 'sent', { channel: stepChannel, template: name || stepTemplateId, params }, sent.sendId);
            context.result.sent += 1;
            position += 1;
            continue;
          }
          await this.recordStep(stepId, 'failed', { code: sent.code ?? sent.status, reason: sent.reason ?? null }, sent.sendId);
          context.result.refused += 1;
          return;
        }

        context.sends.set(journeyId, used + 1);
        const outcome = await this.whatsapp.send({ to: contactKey, template: { name, language, bodyParams: params } }, 'journey');
        const answer = readConnectorAnswer(outcome.status, outcome.ok, outcome.body);
        if (answer.sent) {
          await this.recordStep(stepId, 'sent', { template: name, language, params }, answer.messageId);
          context.result.sent += 1;
          position += 1;
          continue;
        }
        await this.recordStep(stepId, 'failed', { code: answer.code, reason: answer.reason }, answer.messageId);
        await this.closeRun(runId, 'exited', `رفض الموصل: ${answer.code} — ${answer.reason ?? ''}`.trim());
        context.result.refused += 1;
        return;
      }

      if (step.kind === 'wait') {
        if (existing) {
          await this.database.execute(sql`
            update journey_run_steps set status = 'completed', updated_at = now() where id = ${String(existing.id)}
          `);
          position += 1;
          continue;
        }
        const hours = Number((step.config as { hours?: number }).hours ?? 24);
        if (context.dryRun) {
          context.result.previews.push({ journeyId, contactKey, position, would: `wait ${hours}h` });
          position += 1;
          continue;
        }
        await this.database.execute(sql`
          insert into journey_run_steps (id, run_id, journey_id, position, kind, status, detail)
          values (${newId('jrs')}, ${runId}, ${journeyId}, ${position}, 'wait', 'waiting',
                  ${JSON.stringify({ hours })}::jsonb)
          on conflict (run_id, position) do nothing
        `);
        await this.database.execute(sql`
          update journey_runs
             set current_position = ${position},
                 next_run_at = now() + (${hours}::int || ' hours')::interval,
                 updated_at = now()
           where id = ${runId}
        `);
        context.result.waiting += 1;
        return;
      }

      if (step.kind === 'branch') {
        if (existing) {
          position += 1;
          continue;
        }
        const config = step.config as { on?: string; campaignId?: string; thenPosition?: number; elsePosition?: number };
        const matched = await this.branchMatches(runId, contactKey, config);
        const target = matched ? config.thenPosition : config.elsePosition;
        if (context.dryRun) {
          context.result.previews.push({
            journeyId,
            contactKey,
            position,
            would: `branch on ${config.on ?? '?'} -> ${matched ? 'then' : 'else'}`,
          });
          position = Number(target ?? position + 1);
          continue;
        }
        await this.database.execute(sql`
          insert into journey_run_steps (id, run_id, journey_id, position, kind, status, detail)
          values (${newId('jrs')}, ${runId}, ${journeyId}, ${position}, 'branch', 'branched',
                  ${JSON.stringify({ on: config.on ?? null, matched, target: target ?? null })}::jsonb)
          on conflict (run_id, position) do nothing
        `);
        position = Number(target ?? position + 1);
        continue;
      }

      position += 1;
    }
    if (!context.dryRun) {
      await this.database.execute(sql`
        update journey_runs set current_position = ${position}, updated_at = now() where id = ${runId}
      `);
    }
    context.result.advanced += 1;
  }

  private async branchMatches(
    runId: string,
    contactKey: string,
    config: { on?: string; campaignId?: string },
  ): Promise<boolean> {
    const on = String(config.on ?? 'replied');
    if (on === 'replied') {
      const found = rows(
        await this.database.execute(sql`
          select 1 from whatsapp_messages
           where wa_id = ${contactKey} and direction = 'inbound'
             and created_at > (select entered_at from journey_runs where id = ${runId})
           limit 1
        `),
      );
      return found.length > 0;
    }
    if (on === 'booked') {
      const found = rows(
        await this.database.execute(sql`
          select 1 from bookings b
           where b.ad_account_id = (select ad_account_id from journey_runs where id = ${runId})
             and b.archived_at is null
             and b.created_at > (select entered_at from journey_runs where id = ${runId})
             and (
               exists (
                 select 1 from contact_addresses ca
                  where ca.ad_account_id = b.ad_account_id
                    and lower(ca.address) = lower(coalesce(b.customer_ref, ''))
                    and ca.contact_key = ${contactKey}
               )
               or (
                 b.customer_ref ~ '^[+]?[0-9][0-9[:space:]-]{6,}$'
                 and regexp_replace(b.customer_ref, '[^0-9]', '', 'g') = regexp_replace(${contactKey}, '[^0-9]', '', 'g')
               )
             )
           limit 1
        `),
      );
      return found.length > 0;
    }
    if (on === 'campaign') {
      const found = rows(
        await this.database.execute(sql`
          select 1 from inbox_lead_attribution
           where contact_key = ${contactKey} and last_touch = true
             and campaign_id = ${String(config.campaignId ?? '')}
           limit 1
        `),
      );
      return found.length > 0;
    }
    return false;
  }

  private async recordStep(stepId: string, status: string, detail: Record<string, unknown>, messageId?: string | null) {
    await this.database.execute(sql`
      update journey_run_steps
         set status = ${status},
             detail = ${JSON.stringify(detail)}::jsonb,
             message_id = ${messageId ?? null},
             updated_at = now()
       where id = ${stepId}
    `);
  }

  private async closeRun(runId: string, status: 'completed' | 'exited' | 'failed', reason: string) {
    await this.database.execute(sql`
      update journey_runs
         set status = ${status}, exited_at = now(), exit_reason = ${reason}, updated_at = now()
       where id = ${runId}
    `);
  }
}
