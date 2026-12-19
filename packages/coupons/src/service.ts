import { sql } from 'drizzle-orm';
import { ConflictError, NotFoundError, ValidationError, newId } from '@raqeem/shared';
import { auditEvents, type Database } from '@raqeem/db';
import { checkCoupon, discountFor, round2 } from './rules';
import type {
  Booking,
  CancelOutcome,
  Coupon,
  CouponEvent,
  CouponEventType,
  CouponWithUsage,
  CreateBookingInput,
  CreateCouponInput,
  DiscountKind,
  ReconcileReport,
  RedeemInput,
  RedeemOutcome,
  Redemption,
} from './types';

type Row = Record<string, unknown>;

function rows(result: unknown): Row[] {
  return result as Row[];
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

function textOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function numOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : num(value);
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value ?? '');
}

function isoOrNull(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

/** A coupon row as the database stores it, before its rules are lifted out. */
function couponFromRow(row: Row): Coupon {
  return {
    id: text(row.id),
    adAccountId: text(row.ad_account_id),
    code: text(row.code),
    name: text(row.name),
    kind: text(row.kind) as DiscountKind,
    value: num(row.value),
    status: text(row.status) === 'paused' ? 'paused' : 'active',
    freeItemName: textOrNull(row.free_item_name),
    rules: {
      minSpend: numOrNull(row.min_spend),
      market: textOrNull(row.market),
      customerRef: textOrNull(row.customer_ref),
      validFrom: isoOrNull(row.starts_at),
      validUntil: isoOrNull(row.ends_at),
      maxUses: numOrNull(row.max_redemptions),
      perCustomerLimit: numOrNull(row.per_customer_limit),
    },
    createdAt: iso(row.created_at),
    createdBy: textOrNull(row.created_by),
    archivedAt: isoOrNull(row.archived_at),
  };
}

function bookingFromRow(row: Row): Booking {
  return {
    id: text(row.id),
    adAccountId: text(row.ad_account_id),
    reference: text(row.reference),
    customerRef: text(row.customer_ref),
    market: text(row.market),
    currency: text(row.currency),
    subtotal: num(row.subtotal),
    discountTotal: num(row.discount_total),
    total: num(row.total),
    status: text(row.status) === 'cancelled' ? 'cancelled' : 'confirmed',
    ticketedAt: isoOrNull(row.ticketed_at),
    cancelledAt: isoOrNull(row.cancelled_at),
    cancellationReason: textOrNull(row.cancellation_reason),
    createdAt: iso(row.created_at),
    createdBy: textOrNull(row.created_by),
    archivedAt: isoOrNull(row.archived_at),
  };
}

function redemptionFromRow(row: Row): Redemption {
  return {
    id: text(row.id),
    couponId: text(row.coupon_id),
    couponCode: text(row.coupon_code),
    bookingId: text(row.booking_id),
    bookingReference: text(row.booking_reference),
    customerRef: text(row.customer_ref),
    currency: text(row.currency),
    subtotal: num(row.subtotal),
    discount: num(row.discount),
    totalAfter: num(row.total_after),
    redeemedBy: text(row.redeemed_by),
    redeemedAt: iso(row.redeemed_at),
    requestId: textOrNull(row.request_id),
  };
}

const COUPON_USAGE = sql`
  left join lateral (
    select count(*)::int as used,
           coalesce(sum(r.discount), 0)::numeric as discount_total
    from coupon_redemptions r
    where r.coupon_id = c.id
      and not exists (
        select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'released'
      )
  ) u on true
`;

function usageFrom(row: Row): { redemptions: number; discountTotal: number; remainingUses: number | null } {
  const used = num(row.used);
  const maxUses = numOrNull(row.max_redemptions);
  return {
    redemptions: used,
    discountTotal: round2(num(row.discount_total)),
    remainingUses: maxUses === null ? null : Math.max(0, maxUses - used),
  };
}

/**
 * The coupon engine. Two rules shape every method here:
 *
 * 1. The ledger (`coupon_redemptions`) is the truth about usage. The counter on
 *    the coupon row is a cache written in the same transaction, never the source.
 * 2. A redemption locks the coupon row and the booking row it touches, so two
 *    requests racing for the last use are serialized by Postgres and the second
 *    one is refused with a reason instead of both succeeding.
 */
export class CouponService {
  constructor(private readonly database: Database) {}

  async createCoupon(input: CreateCouponInput, actor: string, requestId?: string): Promise<CouponWithUsage> {
    const code = input.code.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code)) {
      throw new ValidationError('A coupon code is 3 to 32 letters, digits, dash or underscore');
    }
    if (input.kind === 'percent' && (input.value <= 0 || input.value > 100)) {
      throw new ValidationError('A percentage coupon takes a value above 0 and at most 100');
    }
    if (input.kind !== 'percent' && input.value <= 0) {
      throw new ValidationError('A fixed or free-item coupon needs a positive value');
    }
    if (input.perCustomerLimit !== undefined && input.perCustomerLimit !== null && input.perCustomerLimit <= 0) {
      throw new ValidationError('A per-customer limit must be at least 1');
    }
    if (input.maxUses !== undefined && input.maxUses !== null && input.maxUses <= 0) {
      throw new ValidationError('A maximum number of uses must be at least 1');
    }

    const id = `cpn_${newId('cr').slice(3)}`;
    try {
      const created = await this.database.transaction(async (tx) => {
        const inserted = rows(
          await tx.execute(sql`
            insert into coupons (
              id, ad_account_id, code, name, kind, value, min_spend, max_redemptions,
              status, starts_at, ends_at, market, per_customer_limit, free_item_name,
              customer_ref, created_by, created_at, updated_at
            ) values (
              ${id}, ${input.adAccountId}, ${code}, ${input.name.trim() || code}, ${input.kind},
              ${String(round2(input.value))}, ${input.minSpend === null || input.minSpend === undefined ? null : String(round2(input.minSpend))},
              ${input.maxUses ?? null}, 'active',
              ${input.validFrom ?? null}, ${input.validUntil ?? null},
              ${input.market ? input.market.toUpperCase() : null}, ${input.perCustomerLimit ?? null},
              ${input.freeItemName ?? null}, ${input.customerRef ?? null}, ${actor}, now(), now()
            )
            returning *
          `),
        )[0];
        if (!inserted) throw new ValidationError('The coupon was not written');
        await tx.insert(auditEvents).values({
          id: newId('aud'),
          actorType: 'user',
          actorId: actor,
          action: 'coupon.created',
          entityType: 'coupon',
          entityId: id,
          adAccountId: input.adAccountId,
          after: {
            code,
            kind: input.kind,
            value: round2(input.value),
            maxUses: input.maxUses ?? null,
            perCustomerLimit: input.perCustomerLimit ?? null,
            market: input.market ?? null,
          },
          metadata: {},
          requestId: requestId ?? null,
        });
        return couponFromRow(inserted);
      });
      return { ...created, usage: { redemptions: 0, discountTotal: 0, remainingUses: created.rules.maxUses } };
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictError(`Coupon ${code} already exists on this account`);
      }
      throw error;
    }
  }

  async listCoupons(adAccountId: string, includeArchived = false): Promise<CouponWithUsage[]> {
    const result = rows(
      await this.database.execute(sql`
        select c.*, u.used, u.discount_total
        from coupons c
        ${COUPON_USAGE}
        where c.ad_account_id = ${adAccountId} and (${includeArchived} or c.archived_at is null)
        order by c.created_at desc
      `),
    );
    return result.map((row) => ({ ...couponFromRow(row), usage: usageFrom(row) }));
  }

  async getCoupon(adAccountId: string, couponId: string): Promise<CouponWithUsage> {
    const result = rows(
      await this.database.execute(sql`
        select c.*, u.used, u.discount_total
        from coupons c
        ${COUPON_USAGE}
        where c.ad_account_id = ${adAccountId} and c.id = ${couponId}
        limit 1
      `),
    );
    const row = result[0];
    if (!row) throw new NotFoundError('No such coupon on this account');
    return { ...couponFromRow(row), usage: usageFrom(row) };
  }

  async listRedemptions(adAccountId: string, couponId: string, limit = 100): Promise<Redemption[]> {
    const result = rows(
      await this.database.execute(sql`
        select r.*, c.code as coupon_code, b.reference as booking_reference
        from coupon_redemptions r
        join coupons c on c.id = r.coupon_id
        join bookings b on b.id = r.booking_id
        where r.ad_account_id = ${adAccountId} and r.coupon_id = ${couponId}
        order by r.redeemed_at desc
        limit ${Math.min(Math.max(limit, 1), 500)}
      `),
    );
    return result.map(redemptionFromRow);
  }

  async createBooking(input: CreateBookingInput, actor: string, requestId?: string): Promise<Booking> {
    const subtotal = round2(input.subtotal);
    if (!(subtotal > 0)) throw new ValidationError('A booking needs a positive subtotal');
    const id = `bkg_${newId('cr').slice(3)}`;
    try {
      const created = await this.database.transaction(async (tx) => {
        const inserted = rows(
          await tx.execute(sql`
            insert into bookings (
              id, ad_account_id, reference, customer_ref, market, currency,
              subtotal, discount_total, total, status, created_by, created_at
            ) values (
              ${id}, ${input.adAccountId}, ${input.reference.trim()}, ${input.customerRef.trim()},
              ${input.market.toUpperCase()}, ${input.currency ?? 'SAR'},
              ${String(subtotal)}, '0', ${String(subtotal)}, 'confirmed', ${actor}, now()
            )
            returning *
          `),
        )[0];
        if (!inserted) throw new ValidationError('The booking was not written');
        await tx.insert(auditEvents).values({
          id: newId('aud'),
          actorType: 'user',
          actorId: actor,
          action: 'booking.created',
          entityType: 'booking',
          entityId: id,
          adAccountId: input.adAccountId,
          after: { reference: input.reference, market: input.market, subtotal },
          metadata: {},
          requestId: requestId ?? null,
        });
        return bookingFromRow(inserted);
      });
      return created;
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictError(`Booking ${input.reference} already exists on this account`);
      }
      throw error;
    }
  }

  async listBookings(adAccountId: string, limit = 50, includeArchived = false): Promise<Booking[]> {
    const result = rows(
      await this.database.execute(sql`
        select * from bookings
        where ad_account_id = ${adAccountId} and (${includeArchived} or archived_at is null)
        order by created_at desc
        limit ${Math.min(Math.max(limit, 1), 200)}
      `),
    );
    return result.map(bookingFromRow);
  }

  /**
   * Redeems a coupon against a booking. Everything happens in one transaction:
   * the coupon row is locked first, so the usage counts read after the lock are
   * the ones the write commits with. A second caller waits on that lock and then
   * sees the first redemption and is refused.
   */
  async redeem(input: RedeemInput, actor: string, requestId?: string): Promise<RedeemOutcome> {
    const code = input.code.trim().toUpperCase();
    try {
      return await this.database.transaction(async (tx) => {
        const couponRow = rows(
          await tx.execute(sql`
            select * from coupons
            where ad_account_id = ${input.adAccountId} and code = ${code}
            for update
          `),
        )[0];
        if (!couponRow) {
          return { ok: false as const, code: 'coupon_not_found' as const, reason: `No coupon ${code} on this account` };
        }
        const coupon = couponFromRow(couponRow);

        const bookingRow = rows(
          await tx.execute(sql`
            select * from bookings
            where id = ${input.bookingId} and ad_account_id = ${input.adAccountId}
            for update
          `),
        )[0];
        if (!bookingRow) {
          return { ok: false as const, code: 'booking_not_found' as const, reason: 'No such booking on this account' };
        }
        const booking = bookingFromRow(bookingRow);

        const already = rows(
          await tx.execute(sql`
            select 1 from coupon_redemptions
            where coupon_id = ${coupon.id} and booking_id = ${booking.id}
            limit 1
          `),
        ).length > 0;

        const usageRow = rows(
          await tx.execute(sql`
            select count(*)::int as total,
                   count(*) filter (where customer_ref = ${booking.customerRef})::int as by_customer
            from coupon_redemptions r
            where r.coupon_id = ${coupon.id}
              and not exists (
                select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'released'
              )
          `),
        )[0] ?? {};

        const refusal = checkCoupon(coupon, {
          now: new Date(),
          booking: {
            market: booking.market,
            customerRef: booking.customerRef,
            subtotal: booking.subtotal,
            status: booking.status,
          },
          usage: { total: num(usageRow.total), byCustomer: num(usageRow.by_customer) },
          bookingAlreadyRedeemed: already,
        });
        if (refusal) return refusal;

        const discount = discountFor(coupon, booking.subtotal);
        const totalAfter = round2(booking.subtotal - discount);
        const redemptionId = `rdm_${newId('cr').slice(3)}`;

        const insertedRedemption = rows(
          await tx.execute(sql`
            insert into coupon_redemptions (
              id, coupon_id, ad_account_id, booking_id, customer_ref, currency,
              subtotal, discount, total_after, redeemed_by, redeemed_at, request_id
            ) values (
              ${redemptionId}, ${coupon.id}, ${coupon.adAccountId}, ${booking.id}, ${booking.customerRef},
              ${booking.currency}, ${String(booking.subtotal)}, ${String(discount)}, ${String(totalAfter)},
              ${actor}, now(), ${requestId ?? null}
            )
            returning *
          `),
        )[0];
        if (!insertedRedemption) throw new ValidationError('The redemption was not written');

        // The event log gets the redemption in the same transaction as the
        // ledger row, so a redemption without its event cannot commit.
        await tx.execute(sql`
          insert into coupon_events (
            id, ad_account_id, coupon_id, redemption_id, booking_id, type, reason,
            actor, request_id, metadata, created_at
          ) values (
            ${`cev_${newId('cr').slice(3)}`}, ${coupon.adAccountId}, ${coupon.id}, ${redemptionId},
            ${booking.id}, 'redeemed', ${`استُخدم على الحجز ${booking.reference}`}, ${actor},
            ${requestId ?? null}, '{}'::jsonb, now()
          )
        `);

        const updatedBooking = rows(
          await tx.execute(sql`
            update bookings
            set discount_total = ${String(discount)}, total = ${String(totalAfter)}
            where id = ${booking.id}
            returning *
          `),
        )[0];

        await tx.execute(sql`
          update coupons
          set redemptions = (
                select count(*)::int from coupon_redemptions r
                where r.coupon_id = ${coupon.id}
                  and not exists (
                    select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'released'
                  )
              ),
              updated_at = now()
          where id = ${coupon.id}
        `);

        await tx.insert(auditEvents).values({
          id: newId('aud'),
          actorType: 'user',
          actorId: actor,
          action: 'coupon.redeemed',
          entityType: 'coupon',
          entityId: coupon.id,
          adAccountId: coupon.adAccountId,
          after: {
            code: coupon.code,
            bookingId: booking.id,
            bookingReference: booking.reference,
            discount,
            totalAfter,
          },
          metadata: { redemptionId, requestId: requestId ?? null },
          requestId: requestId ?? null,
        });

        return {
          ok: true as const,
          redemption: redemptionFromRow({
            ...insertedRedemption,
            coupon_code: coupon.code,
            booking_reference: booking.reference,
          }),
          booking: bookingFromRow(updatedBooking ?? bookingRow),
        };
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        return {
          ok: false,
          code: 'booking_already_redeemed',
          reason: 'This booking already used this coupon',
        };
      }
      throw error;
    }
  }

  /** Marks a booking ticketed. The moment the ticket is issued is the cut-off for a release. */
  async markTicketed(adAccountId: string, bookingId: string, actor: string, requestId?: string): Promise<Booking> {
    return this.database.transaction(async (tx) => {
      const bookingRow = rows(
        await tx.execute(sql`
          select * from bookings
          where id = ${bookingId} and ad_account_id = ${adAccountId}
          for update
        `),
      )[0];
      if (!bookingRow) throw new NotFoundError('No such booking on this account');
      const booking = bookingFromRow(bookingRow);
      if (booking.status === 'cancelled') throw new ValidationError('A cancelled booking cannot be ticketed');
      if (booking.ticketedAt) return booking;

      const updated = rows(
        await tx.execute(sql`update bookings set ticketed_at = now() where id = ${bookingId} returning *`),
      )[0];
      await tx.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'user',
        actorId: actor,
        action: 'booking.ticketed',
        entityType: 'booking',
        entityId: bookingId,
        adAccountId,
        after: { reference: booking.reference, ticketedAt: iso(updated?.ticketed_at) },
        metadata: {},
        requestId: requestId ?? null,
      });
      return bookingFromRow(updated ?? bookingRow);
    });
  }

  /**
   * Cancels a booking and settles the coupon use it carried.
   *
   * The rule: before ticketing the use returns to the coupon; after ticketing it
   * stays spent. Either way the reason is written to the event log, because the
   * ledger itself is append-only and a release is an event, not an edit.
   */
  async cancelBooking(
    input: { adAccountId: string; bookingId: string; reason?: string | null },
    actor: string,
    requestId?: string,
  ): Promise<CancelOutcome> {
    const reason = (input.reason ?? '').trim() || null;
    return this.database.transaction(async (tx) => {
      const bookingRow = rows(
        await tx.execute(sql`
          select * from bookings
          where id = ${input.bookingId} and ad_account_id = ${input.adAccountId}
          for update
        `),
      )[0];
      if (!bookingRow) {
        return { ok: false as const, code: 'booking_not_found' as const, reason: 'No such booking on this account' };
      }
      const booking = bookingFromRow(bookingRow);
      if (booking.status === 'cancelled') {
        return {
          ok: false as const,
          code: 'booking_already_cancelled' as const,
          reason: `Booking ${booking.reference} is already cancelled`,
        };
      }

      const carried = rows(
        await tx.execute(sql`
          select r.id, r.coupon_id, c.code as coupon_code
          from coupon_redemptions r
          join coupons c on c.id = r.coupon_id
          where r.booking_id = ${booking.id} and r.ad_account_id = ${input.adAccountId}
          for update of r
        `),
      );

      const ticketed = booking.ticketedAt !== null;
      const released: string[] = [];
      const keptSpent: string[] = [];

      for (const row of carried) {
        const redemptionId = text(row.id);
        const couponId = text(row.coupon_id);
        const code = text(row.coupon_code);
        const eventReason = ticketed
          ? `أُلغي الحجز بعد إصدار التذكرة (${booking.ticketedAt})، وبقي الاستخدام مستهلكًا`
          : 'أُلغي الحجز قبل إصدار التذكرة، وعاد الاستخدام إلى الكوبون';

        await tx.execute(sql`
          insert into coupon_events (
            id, ad_account_id, coupon_id, redemption_id, booking_id, type, reason,
            actor, request_id, metadata, created_at
          ) values (
            ${`cev_${newId('cr').slice(3)}`}, ${input.adAccountId}, ${couponId}, ${redemptionId},
            ${booking.id}, ${ticketed ? 'kept_spent' : 'released'}, ${eventReason}, ${actor},
            ${requestId ?? null},
            ${JSON.stringify({ ticketedAt: booking.ticketedAt, cancellationReason: reason })}::jsonb,
            now()
          )
        `);

        await tx.execute(sql`
          update coupons
          set redemptions = (
                select count(*)::int from coupon_redemptions r
                where r.coupon_id = ${couponId}
                  and not exists (
                    select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'released'
                  )
              ),
              updated_at = now()
          where id = ${couponId}
        `);

        await tx.insert(auditEvents).values({
          id: newId('aud'),
          actorType: 'user',
          actorId: actor,
          action: ticketed ? 'coupon.kept_spent' : 'coupon.released',
          entityType: 'coupon',
          entityId: couponId,
          adAccountId: input.adAccountId,
          after: { code, bookingId: booking.id, bookingReference: booking.reference, ticketed },
          metadata: { redemptionId, reason: eventReason },
          requestId: requestId ?? null,
        });

        (ticketed ? keptSpent : released).push(code);
      }

      const updated = rows(
        await tx.execute(sql`
          update bookings
          set status = 'cancelled', cancelled_at = now(), cancellation_reason = ${reason}
          where id = ${booking.id}
          returning *
        `),
      )[0];

      await tx.insert(auditEvents).values({
        id: newId('aud'),
        actorType: 'user',
        actorId: actor,
        action: 'booking.cancelled',
        entityType: 'booking',
        entityId: booking.id,
        adAccountId: input.adAccountId,
        after: { reference: booking.reference, ticketed, released, keptSpent, reason },
        metadata: {},
        requestId: requestId ?? null,
      });

      return {
        ok: true as const,
        booking: bookingFromRow(updated ?? bookingRow),
        released,
        keptSpent,
        rule: ticketed
          ? 'أُلغي بعد إصدار التذكرة: بقي الاستخدام مستهلكًا'
          : 'أُلغي قبل إصدار التذكرة: عاد الاستخدام إلى الكوبون',
      };
    });
  }

  /** The coupon's own log, newest first. */
  async listEvents(adAccountId: string, couponId: string, limit = 200): Promise<CouponEvent[]> {
    const result = rows(
      await this.database.execute(sql`
        select e.*, c.code as coupon_code, b.reference as booking_reference
        from coupon_events e
        join coupons c on c.id = e.coupon_id
        left join bookings b on b.id = e.booking_id
        where e.ad_account_id = ${adAccountId} and e.coupon_id = ${couponId}
        order by e.created_at desc, e.id desc
        limit ${Math.min(Math.max(limit, 1), 500)}
      `),
    );
    return result.map((row) => ({
      id: text(row.id),
      couponId: text(row.coupon_id),
      couponCode: textOrNull(row.coupon_code),
      redemptionId: textOrNull(row.redemption_id),
      bookingId: textOrNull(row.booking_id),
      bookingReference: textOrNull(row.booking_reference),
      type: text(row.type) as CouponEventType,
      reason: text(row.reason),
      actor: text(row.actor),
      requestId: textOrNull(row.request_id),
      createdAt: iso(row.created_at),
    }));
  }

  /**
   * Recomputes every coupon's counter from the ledger and corrects what drifted.
   * A nightly pass over this is what keeps a cached number from quietly becoming
   * a wrong number.
   */
  async reconcile(adAccountId: string, actor: string, requestId?: string): Promise<ReconcileReport> {
    return this.database.transaction(async (tx) => {
      const all = rows(
        await tx.execute(sql`
          select c.id, c.code, c.redemptions as cached,
                 (
                   select count(*)::int from coupon_redemptions r
                   where r.coupon_id = c.id
                     and not exists (
                       select 1 from coupon_events e where e.redemption_id = r.id and e.type = 'released'
                     )
                 ) as actual
          from coupons c
          where c.ad_account_id = ${adAccountId}
          order by c.code
        `),
      );

      const drifted = all
        .map((row) => ({
          couponId: text(row.id),
          code: text(row.code),
          cached: num(row.cached),
          actual: num(row.actual),
        }))
        .filter((row) => row.cached !== row.actual);

      for (const row of drifted) {
        await tx.execute(sql`
          update coupons set redemptions = ${row.actual}, updated_at = now() where id = ${row.couponId}
        `);
        await tx.execute(sql`
          insert into coupon_events (
            id, ad_account_id, coupon_id, redemption_id, booking_id, type, reason,
            actor, request_id, metadata, created_at
          ) values (
            ${`cev_${newId('cr').slice(3)}`}, ${adAccountId}, ${row.couponId}, null, null, 'reconciled',
            ${`العداد كان ${row.cached} والسجل يقول ${row.actual}`}, ${actor},
            ${requestId ?? null}, ${JSON.stringify({ cached: row.cached, actual: row.actual })}::jsonb, now()
          )
        `);
        await tx.insert(auditEvents).values({
          id: newId('aud'),
          actorType: 'user',
          actorId: actor,
          action: 'coupon.reconciled',
          entityType: 'coupon',
          entityId: row.couponId,
          adAccountId,
          before: { redemptions: row.cached },
          after: { redemptions: row.actual },
          metadata: { code: row.code },
          requestId: requestId ?? null,
        });
      }

      return { checked: all.length, fixed: drifted.length, drifted };
    });
  }
}
