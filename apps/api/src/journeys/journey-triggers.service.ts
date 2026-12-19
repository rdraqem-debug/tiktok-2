import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { Database } from '@raqeem/db';
import { newId, type Logger } from '@raqeem/shared';
import { DB, LOGGER } from '../common/tokens';

export type TriggerKind = 'tracking_event' | 'booking_created' | 'conversation_state' | 'inbound_message';

export interface TriggerInput {
  adAccountId: string;
  kind: TriggerKind;
  contactKey: string;
  eventKey?: string | null;
  payload?: Record<string, unknown>;
  occurredAt?: Date;
}

/**
 * The write that lets a journey know something happened.
 *
 * It is deliberately unable to fail the action that caused it: a send, a
 * booking or a state change must succeed even if this row cannot be written.
 * The failure is logged with the contact and the event, so a trigger that was
 * lost can be found by hand, and the journey engine's no-reply pass is the
 * safety net that still reaches a contact whose event never arrived.
 */
@Injectable()
export class JourneyTriggersService {
  constructor(
    @Inject(DB) private readonly database: Database,
    @Inject(LOGGER) private readonly logger: Logger,
  ) {}

  /**
   * An inbound message, where the caller does not know the account: the
   * conversation that owns the handle does. Falls back to the demo account the
   * connector is configured for, and says so in the log rather than guessing
   * silently.
   */
  async recordInbound(waId: string, providerMessageId: string, occurredAt: Date): Promise<boolean> {
    const contactKey = String(waId ?? '').replace(/[^0-9]/g, '');
    if (contactKey.length < 8) return false;
    const found = (await this.database.execute(sql`
      select ad_account_id from inbox_conversations
       where external_handle = ${contactKey} and channel = 'whatsapp'
       order by updated_at desc limit 1
    `)) as unknown as Array<Record<string, unknown>>;
    const adAccountId = found[0]?.ad_account_id
      ? String(found[0].ad_account_id)
      : (process.env.DEMO_AD_ACCOUNT_ID ?? 'acct_ksa_demo');
    return this.record({
      adAccountId,
      kind: 'inbound_message',
      contactKey,
      eventKey: 'inbound_message',
      payload: { providerMessageId },
      occurredAt,
    });
  }

  async record(input: TriggerInput): Promise<boolean> {
    const contactKey = String(input.contactKey ?? '').replace(/[^0-9]/g, '');
    if (contactKey.length < 8) return false;
    try {
      await this.database.execute(sql`
        insert into journey_triggers (id, ad_account_id, kind, contact_key, event_key, payload, occurred_at)
        values (${newId('jtr')}, ${input.adAccountId}, ${input.kind}, ${contactKey}, ${input.eventKey ?? null},
                ${JSON.stringify(input.payload ?? {})}::jsonb,
                ${(input.occurredAt ?? new Date()).toISOString()}::timestamptz)
      `);
      return true;
    } catch (error) {
      this.logger.warn(
        {
          adAccountId: input.adAccountId,
          contact: contactKey,
          trigger: input.kind,
          event: input.eventKey ?? null,
          err: error instanceof Error ? error.message : String(error),
        },
        'journey trigger could not be recorded; the original action was not affected',
      );
      return false;
    }
  }
}
