import { Body, Controller, Get, Headers, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { Public } from '../authz/public.decorator';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { parseOrThrow } from '../common/zod';
import { TrackingService } from './tracking.service';
import { eventQuerySchema, publicEventSchema, siteSchema } from './tracking.schemas';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

interface PublicRequest {
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
}

function headerOf(request: PublicRequest, name: string): string | null {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * The public half of tracking, and the signed-in half.
 *
 *   POST /track/:siteKey   a browser beacon (CORS limited to the site's origins)
 *   POST /track/events     a server-side call, key in x-track-key
 *   GET  /accounts/:id/tracking/events   what arrived, matched or not
 *   GET/POST /accounts/:id/tracking/sites  the keys, with their origins
 *
 * The public routes write nothing but tracking_events, and they answer an
 * unknown key exactly like a disabled one.
 */
@Controller()
export class TrackingController {
  constructor(@Inject(TrackingService) private readonly tracking: TrackingService) {}

  @Public()
  @Post('track/:siteKey')
  async beacon(
    @Param('siteKey') siteKey: string,
    @Body() body: unknown,
    @Req() request: PublicRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const input = parseOrThrow(publicEventSchema, body, 'event');
    const origin = headerOf(request, 'origin');
    const result = await this.tracking.record(siteKey, input, {
      origin,
      ip: request.ip ?? null,
      userAgent: headerOf(request, 'user-agent'),
      source: 'browser',
    });
    if (origin) reply.header('access-control-allow-origin', origin);
    reply.header('cache-control', 'no-store');
    reply.status(result.status);
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  }

  @Public()
  @Post('track/events')
  async serverEvent(
    @Headers('x-track-key') siteKey: string | undefined,
    @Body() body: unknown,
    @Req() request: PublicRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const input = parseOrThrow(publicEventSchema, body, 'event');
    const result = await this.tracking.record(siteKey ?? '', input, {
      origin: null,
      ip: request.ip ?? null,
      userAgent: headerOf(request, 'user-agent'),
      source: 'server',
    });
    reply.header('cache-control', 'no-store');
    reply.status(result.status);
    return result.ok ? { ok: true } : { ok: false, reason: result.reason };
  }

  @Get('accounts/:adAccountId/tracking/events')
  @RequirePermission({ action: 'tracking.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async events(@Param('adAccountId') adAccountId: string, @Query() query: unknown) {
    return this.tracking.listEvents(adAccountId, parseOrThrow(eventQuerySchema, query, 'events'));
  }

  @Get('accounts/:adAccountId/tracking/sites')
  @RequirePermission({ action: 'tracking.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async sites(@Param('adAccountId') adAccountId: string) {
    return this.tracking.listSites(adAccountId);
  }

  @Post('accounts/:adAccountId/tracking/sites')
  @RequirePermission({ action: 'tracking.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async createSite(@Param('adAccountId') adAccountId: string, @Body() body: unknown, @Req() request: AuthedRequest) {
    const input = parseOrThrow(siteSchema, body, 'site');
    return this.tracking.createSite(adAccountId, input, request.principal.id, request.id);
  }
}
