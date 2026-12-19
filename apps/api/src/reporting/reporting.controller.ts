import { BadRequestException, Body, Controller, Get, Inject, Param, Post, Query, Req, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { RequirePermission } from '../authz/permissions.decorator';
import type { Principal } from '../authz/identity.service';
import { ApprovalQueueService } from '../change-requests/approval-queue.service';
import { ChangeRequestsService } from '../change-requests/change-requests.service';
import { createChangeRequestSchema } from '../change-requests/schemas';
import { parseOrThrow } from '../common/zod';
import { ReportingService } from './reporting.service';
import { AnalyticsService } from './analytics.service';
import { parseAnalyticsQuery } from './analytics-query';

interface AuthedRequest {
  principal: Principal;
  id: string;
}

function range(from?: string, to?: string): { from: string; to: string } {
  const today = new Date();
  const defaultTo = today.toISOString().slice(0, 10);
  const start = new Date(today.getTime() - 29 * 86_400_000).toISOString().slice(0, 10);
  return { from: from ?? start, to: to ?? defaultTo };
}

@Controller('accounts/:adAccountId')
export class ReportingController {
  constructor(
    @Inject(ReportingService) private readonly reporting: ReportingService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(ChangeRequestsService) private readonly changeRequests: ChangeRequestsService,
    @Inject(ApprovalQueueService) private readonly queue: ApprovalQueueService,
  ) {}

  @Get('provenance')
  @RequirePermission({ action: 'metric.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  provenance(@Param('adAccountId') adAccountId: string) {
    return this.reporting.provenance(adAccountId);
  }

  @Get('overview')
  @RequirePermission({ action: 'metric.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  overview(@Param('adAccountId') adAccountId: string) {
    return this.reporting.overview(adAccountId);
  }

  @Get('campaigns')
  @RequirePermission({ action: 'campaign.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  campaigns(@Param('adAccountId') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reporting.listCampaigns(id, range(from, to));
  }

  @Get('campaigns/:campaignId')
  @RequirePermission({ action: 'campaign.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  campaign(
    @Param('adAccountId') id: string,
    @Param('campaignId') campaignId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.reporting.campaignDetail(id, campaignId, range(from, to));
  }

  @Get('audiences')
  @RequirePermission({ action: 'audience.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  audiences(@Param('adAccountId') id: string, @Query('includeArchived') includeArchived?: string) {
    return this.reporting.listAudiences(id, includeArchived === 'true');
  }

  @Get('coupons')
  @RequirePermission({ action: 'coupon.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  coupons(@Param('adAccountId') id: string, @Query('includeArchived') includeArchived?: string) {
    return this.reporting.listCoupons(id, includeArchived === 'true');
  }

  @Get('email')
  @RequirePermission({ action: 'email.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  email(@Param('adAccountId') id: string) {
    return this.reporting.listEmailCampaigns(id);
  }

  @Get('wallet')
  @RequirePermission({ action: 'wallet.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  wallet(@Param('adAccountId') id: string) {
    return this.reporting.walletView(id);
  }

  @Get('alerts')
  @RequirePermission({ action: 'metric.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  alerts(@Param('adAccountId') id: string) {
    return this.reporting.listAlerts(id);
  }

  /**
   * Acknowledge one alert. The write is the flag flip plus an audit row in one
   * transaction; a repeat call is a no-op that returns the row unchanged.
   */
  @Post('alerts/:alertId/acknowledge')
  @RequirePermission({ action: 'alert.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  acknowledgeAlert(@Param('adAccountId') id: string, @Param('alertId') alertId: string, @Req() request: AuthedRequest) {
    return this.reporting.acknowledgeAlert(id, alertId, request.principal.id, request.id);
  }

  @Get('grants')
  @RequirePermission({ action: 'grant.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  grants(@Param('adAccountId') id: string) {
    return this.reporting.listGrants(id);
  }

  /** Runs the rule table against the stored metrics; the worker writes the proposals. */
  @Post('rules/evaluate')
  @RequirePermission({ action: 'change_request.create', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async evaluateRules(@Param('adAccountId') id: string) {
    const jobId = await this.queue.enqueueRuleEvaluation(id);
    return { enqueued: true, jobId };
  }

  @Get('rules')
  @RequirePermission({ action: 'change_request.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  rules(@Param('adAccountId') id: string) {
    return this.reporting.listRules(id);
  }

  @Get('report')
  @RequirePermission({ action: 'report.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  report(@Param('adAccountId') id: string, @Query('from') from?: string, @Query('to') to?: string) {
    return this.reporting.report(id, range(from, to));
  }

  /**
   * The analytics screen in one payload: totals, daily trend, a breakdown at the
   * requested level and the comparison against the previous window of the same
   * length. The screen and the exported file both render this.
   */
  @Get('analytics')
  @RequirePermission({ action: 'report.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  analyticsView(@Param('adAccountId') id: string, @Query() query: Record<string, unknown>) {
    return this.analytics.model(id, parseAnalyticsQuery(query));
  }

  /** The view the caller is looking at, written out as a file. */
  @Get('analytics/export')
  @RequirePermission({ action: 'report.read', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async exportAnalytics(
    @Param('adAccountId') id: string,
    @Query() query: Record<string, unknown>,
    @Req() request: AuthedRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const format = query.format === 'pdf' ? 'pdf' : 'xlsx';
    const file = await this.analytics.exportFile(id, parseAnalyticsQuery(query), format, request.principal.id);
    void reply
      .header('content-type', file.contentType)
      .header('content-disposition', `attachment; filename="${file.filename}"`)
      .header('content-length', String(file.buffer.byteLength))
      .send(file.buffer);
  }

  /** A deposit is a change request: it enters the queue, it does not move money directly. */
  @Post('wallet/deposits')
  @RequirePermission({ action: 'wallet.deposit', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async deposit(
    @Param('adAccountId') adAccountId: string,
    @Body() body: { amount?: unknown; method?: unknown; reference?: unknown; reason?: unknown },
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(
      createChangeRequestSchema,
      {
        adAccountId,
        action: 'wallet.deposit',
        targetType: 'account',
        targetId: adAccountId,
        payload: {
          amount: Number(body.amount),
          method: String(body.method ?? 'bank_transfer'),
          reference: body.reference ? String(body.reference) : undefined,
        },
        expectedImpact: { days_of_runway_added: 0 },
        reason: String(body.reason ?? 'شحن رصيد'),
        source: 'human',
      },
      'deposit request',
    );
    return this.changeRequests.create(input, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/resume')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async resume(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Body() body: { reason?: unknown },
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(
      createChangeRequestSchema,
      {
        adAccountId,
        action: 'campaign.resume',
        targetType: 'campaign',
        targetId: campaignId,
        payload: { operation_status: 'ENABLE' },
        expectedImpact: { note: 'التشغيل يعيد الإنفاق على هذه الحملة' },
        reason: String(body.reason ?? 'تشغيل حملة'),
        source: 'human',
      },
      'resume request',
    );
    return this.changeRequests.create(input, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/budget')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async budget(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Body() body: { amount?: unknown; reason?: unknown },
    @Req() request: AuthedRequest,
  ) {
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('المبلغ يجب أن يكون رقمًا أكبر من صفر');
    }
    const input = parseOrThrow(
      createChangeRequestSchema,
      {
        adAccountId,
        action: 'campaign.budget',
        targetType: 'campaign',
        targetId: campaignId,
        payload: { budget: amount },
        expectedImpact: { new_daily_budget: amount },
        reason: String(body.reason ?? `تعديل ميزانية الحملة إلى ${amount}`),
        source: 'human',
      },
      'budget request',
    );
    return this.changeRequests.create(input, request.principal.id, request.id);
  }

  @Post('campaigns/:campaignId/pause')
  @RequirePermission({ action: 'campaign.write', adAccountFrom: 'params', adAccountField: 'adAccountId' })
  async pause(
    @Param('adAccountId') adAccountId: string,
    @Param('campaignId') campaignId: string,
    @Body() body: { reason?: unknown },
    @Req() request: AuthedRequest,
  ) {
    const input = parseOrThrow(
      createChangeRequestSchema,
      {
        adAccountId,
        action: 'campaign.pause',
        targetType: 'campaign',
        targetId: campaignId,
        payload: { operation_status: 'DISABLE' },
        expectedImpact: { note: 'الإيقاف يوقف الإنفاق على هذه الحملة' },
        reason: String(body.reason ?? 'إيقاف حملة'),
        source: 'human',
      },
      'pause request',
    );
    return this.changeRequests.create(input, request.principal.id, request.id);
  }
}
