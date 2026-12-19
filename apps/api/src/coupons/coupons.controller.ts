import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req } from '@nestjs/common';
import type { Principal } from '../authz/identity.service';
import { RequirePermission } from '../authz/permissions.decorator';
import { ConflictError } from '@raqeem/shared';
import { parseOrThrow } from '../common/zod';
import { CouponsService } from './coupons.service';
import { AttributionService } from '../attribution/attribution.service';
import { JourneyTriggersService } from '../journeys/journey-triggers.service';
import {
  cancelBookingSchema,
  createBookingSchema,
  createCouponSchema,
  listLimitSchema,
  redeemSchema,
} from './schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

/**
 * Coupons: create with conditions, redeem once against a booking, and read the
 * ledger back. Nothing here talks to TikTok; a coupon is our own money.
 */
@Controller('accounts/:adAccountId')
export class CouponsController {
  constructor(
    @Inject(CouponsService) private readonly coupons: CouponsService,
    @Inject(AttributionService) private readonly attribution: AttributionService,
    @Inject(JourneyTriggersService) private readonly triggers: JourneyTriggersService,
  ) {}

  @Get('coupon-usage')
  @RequirePermission({ action: 'coupon.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  list(@Param('adAccountId') adAccountId: string, @Query('includeArchived') includeArchived?: string) {
    return this.coupons.engine.listCoupons(adAccountId, includeArchived === 'true');
  }

  @Post('coupons')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  create(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(createCouponSchema, body, 'coupon');
    return this.coupons.engine.createCoupon(
      {
        adAccountId,
        code: input.code,
        name: input.name,
        kind: input.kind,
        value: input.value,
        freeItemName: input.freeItemName ?? null,
        minSpend: input.minSpend ?? null,
        market: input.market ?? null,
        customerRef: input.customerRef ?? null,
        validFrom: input.validFrom ?? null,
        validUntil: input.validUntil ?? null,
        maxUses: input.maxUses ?? null,
        perCustomerLimit: input.perCustomerLimit ?? null,
      },
      request.principal.id,
      request.id,
    );
  }

  @Get('coupons/:couponId')
  @RequirePermission({ action: 'coupon.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async get(@Param('adAccountId') adAccountId: string, @Param('couponId') couponId: string) {
    const coupon = await this.coupons.engine.getCoupon(adAccountId, couponId);
    const redemptions = await this.coupons.engine.listRedemptions(adAccountId, couponId);
    const events = await this.coupons.engine.listEvents(adAccountId, couponId);
    return { coupon, redemptions, events };
  }

  @Get('coupons/:couponId/events')
  @RequirePermission({ action: 'coupon.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  events(@Param('adAccountId') adAccountId: string, @Param('couponId') couponId: string) {
    return this.coupons.engine.listEvents(adAccountId, couponId);
  }

  /**
   * Recomputes every counter on this account from the ledger. Safe to run at any
   * time, and meant to run nightly: it fixes drift and leaves an event saying so.
   */
  @Post('coupons/reconcile')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  reconcile(@Param('adAccountId') adAccountId: string, @Req() request: AuthedRequest) {
    return this.coupons.engine.reconcile(adAccountId, request.principal.id, request.id);
  }

  /** The ticket is issued: from here on a cancellation keeps the coupon use spent. */
  @Post('bookings/:bookingId/ticket')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  ticket(
    @Param('adAccountId') adAccountId: string,
    @Param('bookingId') bookingId: string,
    @Req() request: AuthedRequest,
  ) {
    return this.coupons.engine.markTicketed(adAccountId, bookingId, request.principal.id, request.id);
  }

  /** Cancels a booking and settles the coupon use it carried, with the reason in the log. */
  @Post('bookings/:bookingId/cancel')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  cancel(
    @Param('adAccountId') adAccountId: string,
    @Param('bookingId') bookingId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(cancelBookingSchema, body ?? {}, 'cancellation');
    return this.coupons.engine.cancelBooking(
      { adAccountId, bookingId, reason: input.reason ?? null },
      request.principal.id,
      request.id,
    );
  }

  @Get('bookings')
  @RequirePermission({ action: 'coupon.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  bookings(@Param('adAccountId') adAccountId: string, @Query() query: unknown) {
    const { limit } = parseOrThrow(listLimitSchema, query, 'query');
    const includeArchived = (query as { includeArchived?: string } | null)?.includeArchived === 'true';
    return this.coupons.engine.listBookings(adAccountId, limit ?? 50, includeArchived);
  }

  @Post('bookings')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async createBooking(
    @Param('adAccountId') adAccountId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(createBookingSchema, body, 'booking');
    const booking = await this.coupons.engine.createBooking({ adAccountId, ...input }, request.principal.id, request.id);
    // The campaign is stamped at the moment of sale, from the contact's last-touch
    // attribution; an unresolvable booking keeps null rather than a guess.
    const attribution = await this.attribution.attachToBooking(
      adAccountId,
      booking.id,
      input.customerRef,
      request.principal.id,
      request.id,
    );
    await this.triggers.record({
      adAccountId,
      kind: 'booking_created',
      contactKey: input.customerRef,
      eventKey: booking.id,
      payload: { reference: booking.reference, total: booking.total, campaignId: attribution?.campaignId ?? null },
    });
    return { ...booking, attribution };
  }

  @Patch('coupons/:couponId/archive')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  archiveCoupon(
    @Param('adAccountId') adAccountId: string,
    @Param('couponId') couponId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const archived = (body as { archived?: unknown } | null)?.archived !== false;
    return this.coupons.setArchived('coupons', adAccountId, couponId, archived, request.principal.id, request.id);
  }

  @Patch('bookings/:bookingId/archive')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  archiveBooking(
    @Param('adAccountId') adAccountId: string,
    @Param('bookingId') bookingId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const archived = (body as { archived?: unknown } | null)?.archived !== false;
    return this.coupons.setArchived('bookings', adAccountId, bookingId, archived, request.principal.id, request.id);
  }

  @Post('redemptions')
  @RequirePermission({ action: 'coupon.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async redeem(
    @Param('adAccountId') adAccountId: string,
    @Body() body: unknown,
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(redeemSchema, body, 'redemption');
    const outcome = await this.coupons.engine.redeem({ adAccountId, ...input }, request.principal.id, request.id);
    if (!outcome.ok) {
      // A refusal is a refusal at the protocol level too: 409 with the reason,
      // and the code in details so the screen can say which rule stopped it.
      throw new ConflictError(outcome.reason, { code: outcome.code });
    }
    return outcome;
  }
}
