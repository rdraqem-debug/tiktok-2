import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, Reflector } from '@nestjs/core';
import { createLogger, loadConfig, PermissionEngine, type Env } from '@raqeem/shared';
import { DrizzleGrantSource } from '@raqeem/db';
import { ActiveAccountController } from './accounts/active-account.controller';
import { ActiveAccountService } from './accounts/active-account.service';
import { AgentsController } from './agents/agents.controller';
import { AgentsService } from './agents/agents.service';
import { CreativesController } from './creatives/creatives.controller';
import { CreativesService } from './creatives/creatives.service';
import { AudiencesController } from './audiences/audiences.controller';
import { SegmentsController } from './segments/segments.controller';
import { FormsController } from './forms/forms.controller';
import { FormsService } from './forms/forms.service';
import { PagesController } from './forms/pages.controller';
import { PagesService } from './forms/pages.service';
import { PublicFormsController } from './forms/public.controller';
import { ConfirmationsController, PublicConfirmController } from './forms/confirmations.controller';
import { ConnectionsController, DashboardController, ExportsController } from './platforms/platforms.controller';
import { ConnectionsService } from './platforms/connections.service';
import { ExportsService } from './platforms/exports.service';
import { DashboardService } from './platforms/dashboard.service';
import { ConfirmationsService } from './forms/confirmations.service';
import { SegmentsService } from './segments/segments.service';
import { ScoringController } from './scoring/scoring.controller';
import { ScoringService } from './scoring/scoring.service';
import { AudiencesService } from './audiences/audiences.service';
import { AuditController } from './audit/audit.controller';
import { BuilderController } from './builder/builder.controller';
import { BuilderService } from './builder/builder.service';
import { AuditService } from './audit/audit.service';
import { AttributionService } from './attribution/attribution.service';
import { JourneyScheduler } from './journeys/journey-scheduler';
import { JourneyTriggersService } from './journeys/journey-triggers.service';
import { JourneysController } from './journeys/journeys.controller';
import { JourneysService } from './journeys/journeys.service';
import { MessageCampaignsController } from './messages/message-campaigns.controller';
import { MessageCampaignsService } from './messages/message-campaigns.service';
import { TemplatesController } from './templates/templates.controller';
import { TemplatesService } from './templates/templates.service';
import { SendService } from './messages/send.service';
import { SendController } from './messages/send.controller';
import { ChannelCampaignsService } from './messages/channel-campaigns.service';
import { EmailCampaignsController, SmsCampaignsController } from './messages/channel-campaigns.controller';
import { AddressesController } from './messages/addresses.controller';
import { MessagingTrackingController } from './messages/tracking.controller';
import { AddressImportService } from './messages/address-import.service';
import { AddressImportController } from './messages/address-import.controller';
import { IdentityService } from './authz/identity.service';
import { GrantsController } from './authz/grants.controller';
import { PermissionGuard } from './authz/permission.guard';
import { ChangeRequestsController } from './change-requests/change-requests.controller';
import { ApprovalQueueService } from './change-requests/approval-queue.service';
import { ChangeRequestsService } from './change-requests/change-requests.service';
import { AllExceptionsFilter } from './common/errors';
import { LoggingInterceptor } from './common/logging.interceptor';
import { APP_CONFIG, DB, LOGGER, PERMISSIONS } from './common/tokens';
import { CouponsController } from './coupons/coupons.controller';
import { CrmController } from './crm/crm.controller';
import { CrmService } from './crm/crm.service';
import { CouponsService } from './coupons/coupons.service';
import { DatabaseService } from './db.service';
import { AuthController } from './auth/auth.controller';
import { HealthController } from './health/health.controller';
import { ImportController } from './import/import.controller';
import { InboxController } from './inbox/inbox.controller';
import { TrackingController } from './tracking/tracking.controller';
import { TrackingService } from './tracking/tracking.service';
import { InboxService } from './inbox/inbox.service';
import { ImportService } from './import/import.service';
import { InternalActionsService } from './internal-actions/internal-actions.service';
import { LibraryController } from './library/library.controller';
import { LibraryService } from './library/library.service';
import { ReportingController } from './reporting/reporting.controller';
import { ReportingService } from './reporting/reporting.service';
import { AnalyticsService } from './reporting/analytics.service';
import { TikTokController } from './tiktok/tiktok.controller';
import { TikTokService } from './tiktok/tiktok.service';
import { TokenVaultService } from './vault/token-vault.service';
import { RawBodyCapture } from './whatsapp/raw-body';
import { WhatsappController } from './whatsapp/whatsapp.controller';
import { WhatsappService } from './whatsapp/whatsapp.service';

@Module({
  controllers: [
    ActiveAccountController,
    JourneysController,
    MessageCampaignsController,
    SendController,
    EmailCampaignsController,
    AddressesController,
    MessagingTrackingController,
    AddressImportController,
    SmsCampaignsController,
    TemplatesController,
    HealthController,
    AuthController,
    ChangeRequestsController,
    AudiencesController,
    SegmentsController,
    FormsController,
    PagesController,
    PublicFormsController,
    ConfirmationsController,
    ConnectionsController,
    ExportsController,
    DashboardController,
    PublicConfirmController,
    ScoringController,
    AuditController,
    TikTokController,
    ReportingController,
    AgentsController,
    CouponsController,
    ImportController,
    CreativesController,
    GrantsController,
    CrmController,
    BuilderController,
    LibraryController,
    WhatsappController,
    InboxController,
    TrackingController,
  ],
  providers: [
    ActiveAccountService,
    JourneysService,
    JourneyTriggersService,
    JourneyScheduler,
    MessageCampaignsService,
    TemplatesService,
    SendService,
    ChannelCampaignsService,
    AddressImportService,
    { provide: APP_CONFIG, useFactory: (): Env => loadConfig() },
    {
      provide: LOGGER,
      useFactory: (config: Env) =>
        createLogger({ service: 'raqeem-api', level: config.LOG_LEVEL, pretty: config.NODE_ENV === 'development' }),
      inject: [APP_CONFIG],
    },
    DatabaseService,
    { provide: DB, useFactory: (service: DatabaseService) => service.db, inject: [DatabaseService] },
    {
      provide: PERMISSIONS,
      useFactory: (database: DatabaseService) => new PermissionEngine(new DrizzleGrantSource(database.db)),
      inject: [DatabaseService],
    },
    IdentityService,
    AudiencesService,
    SegmentsService,
    FormsService,
    PagesService,
    ConfirmationsService,
    ConnectionsService,
    ExportsService,
    DashboardService,
    ScoringService,
    AuditService,
    InternalActionsService,
    ReportingService,
    AnalyticsService,
    ApprovalQueueService,
    ChangeRequestsService,
    TokenVaultService,
    TikTokService,
    AgentsService,
    CouponsService,
    ImportService,
    CreativesService,
    CrmService,
    BuilderService,
    LibraryService,
    WhatsappService,
    InboxService,
    AttributionService,
    TrackingService,
    RawBodyCapture,
    Reflector,
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    // Registered as a provider so the filter applies in tests and in the app.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
