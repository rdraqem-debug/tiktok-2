/**
 * The web app talks to the API over HTTP, so it keeps its own copy of the
 * shapes it renders. The API is the source of truth, not this file.
 */
export type ChangeRequestStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'executing'
  | 'executed'
  | 'failed'
  | 'canceled';

export interface ChangeRequest {
  id: string;
  adAccountId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  reason: string;
  source: 'human' | 'rule' | 'agent';
  status: ChangeRequestStatus;
  failureReason: string | null;
  requestedBy: string;
  requestedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  expectedImpact: Record<string, unknown>;
  payload: Record<string, unknown>;
}

export interface CampaignMetrics {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number;
  cpc: number;
  cpa: number;
}

/** What the spend bought at one level: last-touch leads and confirmed bookings. */
export interface AcquisitionFigures {
  leads: number;
  bookings: number;
  revenue: number;
  /** Null when no spend was reported for this entity in the range. */
  spend: number | null;
  costPerLead: number | null;
  costPerLeadNote: string | null;
  costPerBooking: number | null;
  costPerBookingNote: string | null;
}

export interface CampaignRow {
  id: string;
  name: string;
  objective: string | null;
  status: string;
  budget: string | null;
  budgetMode: string | null;
  metrics: CampaignMetrics;
  acquisition?: AcquisitionFigures;
}

export interface CampaignDetail {
  campaign: CampaignRow;
  adGroups: Array<{
    id: string;
    name: string;
    status: string;
    budget: string | null;
    bid: string | null;
    optimizationGoal: string | null;
    targeting: Record<string, unknown>;
  }>;
  ads: Array<{
    id: string;
    adGroupId: string;
    name: string;
    status: string;
    creative: Record<string, unknown>;
    creativeAssetId: string | null;
  }>;
  series: Array<Record<string, number | string>>;
  acquisition?: AcquisitionFigures | null;
  performance?: {
    groups: EntityPerformance[];
    ads: EntityPerformance[];
  };
}

export interface EntityPerformance {
  id: string;
  hasData: boolean;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  ctr: number | null;
  cpc: number | null;
  costPerResult: number | null;
  acquisition?: AcquisitionFigures;
}

export interface CreativeAsset {
  id: string;
  name: string;
  kind: string;
  mime: string | null;
  byteSize: number | null;
  width: number | null;
  height: number | null;
  url: string | null;
  dataUrl: string | null;
  createdAt: string;
  createdBy: string | null;
}

export interface Audience {
  id: string;
  name: string;
  kind: string;
  source: string | null;
  size: number | null;
  status: string;
  sizeHistory: Array<{ day: string; size: number; source?: string; actor?: string; recordedAt?: string }>;
  origin?: 'local' | 'demo_seed' | 'unknown_legacy' | 'synced';
  definition?: Record<string, unknown>;
  excluded?: boolean;
  updatedAt?: string;
  archivedAt?: string | null;
}

export interface CouponRow {
  id: string;
  code: string;
  name: string;
  kind: string;
  value: string;
  maxRedemptions: number | null;
  redemptions: number;
  status: string;
  endsAt: string | null;
}

export interface EmailRow {
  id: string;
  name: string;
  subject: string;
  status: string;
  recipients: number;
  opens: number;
  clicks: number;
  sentAt: string | null;
  scheduledAt: string | null;
}

export interface WalletView {
  wallet: { id: string; balance: string; currency: string; lowBalanceThreshold: string };
  ledger: Array<{
    id: string;
    kind: string;
    amount: string;
    balanceAfter: string;
    reference: string | null;
    note: string | null;
    createdAt: string;
  }>;
  dailyBurn: number;
  daysToZero: number | null;
  projectedZeroDate: string | null;
  series: Array<{ day: string; spend: number }>;
}

export interface Overview {
  wallet: { balance: string; currency: string } | null;
  spend7d: number;
  spend30d: number;
  dailyAverage: number;
  series: Array<{ day: string; spend: number }>;
  campaigns: { total: number; active: number };
  pendingApprovals: number;
  alerts: AlertRow[];
}

export interface AlertRow {
  id: string;
  kind: string;
  severity: string;
  title: string;
  body: string;
  acknowledged: boolean;
  createdAt: string;
}

export interface GrantRow {
  id: string;
  subject: string;
  adAccount: string;
  action: string;
  client: string;
  effect: string;
}

export interface RuleRow {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  priority: number;
  version: number;
  condition: Record<string, unknown>;
  actions: Array<Record<string, unknown>>;
}

/** One row of the daily report: the day plus whatever metrics were captured. */
export interface ReportDay {
  day: string;
  spend?: number;
  impressions?: number;
  clicks?: number;
  conversions?: number;
}
/** One creative in the library, with the verdict the policy gate last gave it. */
export interface CreativeRow {
  id: string;
  name: string;
  status: string;
  type: string | null;
  hook: string | null;
  cta: string | null;
  fatigue: number | null;
  duration: number | null;
  campaignId: string | null;
  policyStatus: 'unchecked' | 'passed' | 'warning' | 'blocked';
  policyCheckedAt: string | null;
  issueCount: number;
  isDraft: boolean;
}

export interface PolicyRule {
  code: string;
  category: string;
  severity: 'block' | 'warn';
  titleAr: string;
  descriptionAr: string;
  pattern: string;
  active: boolean;
}

export interface PolicyIssue {
  adId: string;
  adName: string;
  ruleCode: string;
  title: string;
  severity: 'block' | 'warn';
  matchedText: string | null;
  checkedAt: string;
}

export interface AnalyticsTotals {
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  reach: number | null;
  frequency: number | null;
  videoViews: number | null;
  ctr: number;
  cpc: number;
  cpm: number;
  costPerConversion: number;
}

export interface AnalyticsTrendPoint extends AnalyticsTotals {
  day: string;
}

export interface AnalyticsBreakdownRow {
  key: string;
  name: string;
  source: 'campaign' | 'ad_group' | 'mixed' | 'day';
  parentKey: string | null;
  parentName: string | null;
  status: string | null;
  totals: AnalyticsTotals;
  shareOfSpend: number;
  hasData: boolean;
  /** Null at the day level: a day has no campaign or ad group to attribute to. */
  acquisition?: AcquisitionFigures | null;
}

export type AnalyticsCoverage = 'comparable' | 'no-previous-data' | 'no-current-data' | 'metric-missing';

export interface AnalyticsComparisonEntry {
  key: string;
  label: string;
  kind: 'money' | 'count' | 'percent' | 'ratio';
  lowerIsBetter: boolean;
  /** Only efficiency rates carry a verdict; volume metrics are measurements. */
  judgeable: boolean;
  coverage: AnalyticsCoverage;
  current: number | null;
  previous: number | null;
  delta: number | null;
  deltaPct: number | null;
  direction: 'up' | 'down' | 'flat';
  better: 'better' | 'worse' | 'flat' | 'unknown';
}

export interface AnalyticsNote {
  kind: 'info' | 'warning';
  text: string;
}

export interface AnalyticsModel {
  account: { id: string; name: string; currency: string | null; timezone: string | null };
  currency: string;
  level: 'day' | 'campaign' | 'ad_group';
  baseLevel: 'campaign' | 'ad_group' | 'mixed' | 'none';
  grainRows: { campaign: number; adGroup: number };
  campaignsFromGroups: number;
  range: { from: string; to: string; days: number };
  previousRange: { from: string; to: string; days: number };
  generatedAt: string;
  totals: AnalyticsTotals;
  previousTotals: AnalyticsTotals;
  previousRowCount: number;
  comparison: AnalyticsComparisonEntry[];
  trend: AnalyticsTrendPoint[];
  breakdown: AnalyticsBreakdownRow[];
  emptyRows: number;
  notes: AnalyticsNote[];
}

export interface Provenance {
  adAccountId: string;
  demo: boolean;
  seededMetrics: number;
  totalMetrics: number;
  importedBatches: number;
  connected: boolean;
  figuresFrom: 'seed' | 'mixed' | 'import' | 'live';
}

/** A booking of ours; a coupon is redeemed against one of these. */
export interface BookingRow {
  archivedAt?: string | null;
  id: string;
  adAccountId: string;
  reference: string;
  customerRef: string;
  market: string;
  currency: string;
  subtotal: number;
  discountTotal: number;
  total: number;
  status: 'confirmed' | 'cancelled';
  createdAt: string;
  createdBy: string | null;
}

/** INB — the conversations inbox. Reads only; the API owns the shapes. */
export interface InboxContact {
  id: string;
  name: string;
  phone: string;
  stage: string;
  source: string;
}

export interface InboxAdReference {
  adId: string;
  adName: string;
  adGroupId: string;
  adGroupName: string;
  campaignId: string;
  campaignName: string;
}

export interface InboxAttribution {
  known: boolean;
  reason: string | null;
  source: string;
  sourceType: string | null;
  sourceUrl: string | null;
  sourceId: string | null;
  ctwaClid: string | null;
  capturedAt: string;
  ad: InboxAdReference | null;
}

export interface InboxConversationRow {
  handle: string;
  conversationId: string | null;
  state: 'open' | 'pending' | 'closed';
  priority: string;
  assignee: string | null;
  contactName: string | null;
  contact: InboxContact | null;
  lastMessage: { body: string | null; direction: string | null; at: string | null } | null;
  unread: number;
  lastInboundAt: string | null;
  attribution: InboxAttribution | null;
}

export interface InboxThreadMessage {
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

export interface InboxThread {
  conversation: {
    handle: string;
    conversationId: string | null;
    state: 'open' | 'pending' | 'closed';
    priority: string;
    assignee: string | null;
    contactName: string | null;
    createdAt: string | null;
  };
  contact: InboxContact | null;
  messages: InboxThreadMessage[];
  window: {
    open: boolean;
    reason: string | null;
    lastInboundAtIso: string | null;
    closesAtIso: string | null;
  };
  attribution: { events: InboxAttribution[]; lastTouch: InboxAttribution | null };
  notes: Array<{ id: string; author: string; body: string; createdAt: string }>;
  followUps: Array<{ id: string; assignee: string; dueAt: string; note: string | null; status: string }>;
  savedReplies: Array<{ id: string; title: string; body: string }>;
  assignees: Array<{ subject: string; email: string; displayName: string | null }>;
}

export interface TrackSite {
  id: string;
  adAccountId: string;
  name: string;
  publicKey: string;
  allowedOrigins: string[];
  createdAt: string;
}

export interface TrackEvent {
  id: string;
  eventName: string;
  eventId: string | null;
  occurredAt: string;
  receivedAt: string;
  source: string;
  url: string | null;
  referrer: string | null;
  matchedContactKey: string | null;
  matchedCustomerId: string | null;
  matchedCampaignId: string | null;
  matchedAdId: string | null;
  matchNote: string | null;
  forwardStatus: string;
  forwardError: string | null;
  identifiers: Record<string, unknown>;
}

export interface JourneyRow {
  id: string;
  name: string;
  status: string;
  trigger: Record<string, unknown>;
  sendCapPerTick: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  stepCount: number;
  activeRuns: number;
  totalRuns: number;
}

export interface JourneyStepRow {
  id: string;
  position: number;
  kind: string;
  config: Record<string, unknown>;
}

export interface JourneyRunRow {
  id: string;
  contactKey: string;
  waId: string;
  status: string;
  currentPosition: number;
  nextRunAt: string;
  enteredAt: string;
  exitedAt: string | null;
  exitReason: string | null;
  log: Array<{
    position: number;
    kind: string;
    status: string;
    detail: Record<string, unknown>;
    messageId: string | null;
    at: string;
  }>;
}

export interface JourneyDetail extends JourneyRow {
  steps: JourneyStepRow[];
  runs: JourneyRunRow[];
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

export interface MessageCampaignRow {
  id: string;
  name: string;
  templateName: string;
  templateLanguage: string;
  audience: Record<string, unknown>;
  status: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface MessageCampaignRecipient {
  contactKey: string;
  waId: string;
  name: string | null;
  status: string;
  refusalCode: string | null;
  refusalReason: string | null;
  messageId: string | null;
  renderedBody: string | null;
  dryRun: boolean;
  sentAt: string | null;
}

export interface MessageCampaignDetail extends MessageCampaignRow {
  templateParams: string[];
  recipients: MessageCampaignRecipient[];
}

export interface CampaignPreview {
  templateApproved: boolean;
  templateProblem: string | null;
  rendered: { template: string; language: string; params: string[]; body: string | null };
  recipientCount: number;
  note: string | null;
  recipients: Array<{ contactKey: string; name: string | null; wouldSend: string | null }>;
}

export interface TemplateVariableRow {
  name: string;
  label_ar?: string;
  sample?: string;
  required?: boolean;
  source?: 'contact' | 'campaign' | 'fixed';
}

export interface TemplateRow {
  id: string;
  adAccountId: string;
  channel: 'whatsapp' | 'email' | 'sms';
  slug: string;
  nameAr: string;
  language: string;
  category: string;
  subject: string | null;
  bodyText: string;
  bodyHtml: string | null;
  variables: TemplateVariableRow[];
  status: string;
  version: number;
  whatsappTemplateId: string | null;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TemplateVersionRow {
  id: string;
  version: number;
  status: string;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface TemplateDetail extends TemplateRow {
  versions: TemplateVersionRow[];
}

export interface TemplateRenderPreview {
  template: TemplateRow;
  ok: boolean;
  subject?: string | null;
  text?: string;
  html?: string | null;
  variables?: Record<string, string>;
  smsSegments?: number;
  reason?: string;
}
export interface EmailCampaignRow {
  id: string;
  name: string;
  channel: string;
  templateId: string | null;
  templateVersion: number | null;
  status: string;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  skippedCount: number;
  createdBy: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface EmailCampaignRecipient {
  id: string;
  contactKey: string;
  address: string | null;
  name: string | null;
  status: string;
  refusalCode: string | null;
  refusalReason: string | null;
  providerMessageId: string | null;
  sendId: string | null;
  renderedBody: string | null;
  renderedSubject: string | null;
  sentAt: string | null;
}

export interface CampaignRefusal {
  code: string;
  note: string | null;
  at: string | null;
}

export interface EmailCampaignDetail extends EmailCampaignRow {
  lastRefusal?: CampaignRefusal | null;
  audience: Record<string, unknown>;
  sendCap: number | null;
  recipients: EmailCampaignRecipient[];
}

export interface EmailCampaignPreview {
  recipientCount: number;
  note: string | null;
  templateApproved: boolean;
  templateVersion: number;
  previews: Array<{
    contactKey: string;
    address: string | null;
    name: string | null;
    ok: boolean;
    subject: string | null;
    body: string | null;
    reason: string | null;
  }>;
}

export interface ContactAddressRow {
  contactKey: string;
  channel: string;
  address: string;
}

export interface SegmentRuleView {
  field: string;
  op: string;
  value?: string | number | null;
}

export interface SegmentRow {
  id: string;
  name: string;
  description: string | null;
  definition: { all: SegmentRuleView[] };
  definitionHash: string;
  computedHash: string | null;
  memberCount: number | null;
  computedAt: string | null;
  computedBy: string | null;
  lastError: string | null;
  stale: boolean;
  membershipHash?: string | null;
  unresolvedBookings?: number;
  approvedPins?: Array<{
    campaignId: string;
    name: string;
    status: string;
    approvedCount: number | null;
    approvedHash: string | null;
    matchesNow: boolean;
    grownBy: number | null;
  }>;
  counts?: { members: number; emailAddresses: number; emailConsented: number; emailNoConsent: number };
  createdAt: string;
  updatedAt: string;
}

export interface SegmentMemberRow {
  contactKey: string;
  matched: Array<Record<string, unknown>>;
  score: number | null;
  email: string | null;
  sms: string | null;
  emailConsent: string | null;
  computedAt: string;
}

export interface ScoreRuleRow {
  id: string;
  code: string;
  label: string;
  points: number;
  windowDays: number;
  capPerWindow: number | null;
  active: boolean;
}

export interface ScorePanel {
  contactKey: string;
  score: number | null;
  band: string;
  computedAt: string | null;
  counted: Array<{ rule: string; points: number; source: string; at: string }>;
  notCounted: Array<{ rule: string; reason: string; source: string; at: string }>;
}

export interface FormRow {
  id: string;
  name: string;
  publicKey: string;
  fields: Array<{ key: string; name_ar: string; type: string; required?: boolean }>;
  consentText: string;
  consentChannels: string[];
  status: string;
  submissionCount: number;
  total?: number;
  consented?: number;
  rejected?: number;
  createdAt: string;
}

export interface FormDetail extends FormRow {
  stats?: {
    total: number;
    consented: number;
    noConsent: number;
    rejected: number;
    topReasons: Array<{ reason: string; count: number }>;
  };
}

export interface FormSubmissionRow {
  id: string;
  submissionId: string;
  contactKey: string | null;
  consentGiven: boolean;
  consentChannels: string[];
  outcome: string;
  reason: string | null;
  payload: Record<string, unknown>;
  evidence: Record<string, unknown>;
  at: string;
}

export interface LandingPageRow {
  id: string;
  slug: string;
  title: string;
  blocks: Array<{ type: string; props: Record<string, unknown> }>;
  formId: string | null;
  formName: string | null;
  status: string;
  publishedAt: string | null;
  createdAt: string;
}

export interface EmailAddressRow {
  contactKey: string;
  address: string;
  source: string;
  verified: boolean;
  verifiedAt: string | null;
  verifiedSource: string | null;
  verifiedBy: string | null;
  lastExpiresAt: string | null;
}

export interface ConnectionRow {
  platform: string;
  status: string;
  externalAccountId: string | null;
  displayName: string | null;
  capabilityRead: boolean;
  capabilityWrite: boolean;
  lastVerifiedAt: string | null;
  lastError: string | null;
  message: string | null;
}

export interface ConnectionDetail extends ConnectionRow {
  scopes: unknown;
  vaultPath: string | null;
  keyVersion: string | null;
  ciphertextHash: string | null;
  tokenExpiresAt: string | null;
  checks: Array<{ at: string; ok: boolean; probe: string; httpStatus: number | null; code: string | null; message: string | null }>;
}

export interface AudienceExportRow {
  id: string;
  segmentId: string;
  segmentName: string | null;
  platform: string;
  status: string;
  memberCount: number;
  includedCount: number;
  excludedNoConsent: number;
  excludedNoIdentifier: number;
  identifierKind: string;
  payloadSha256: string | null;
  platformAudienceId: string | null;
  refusalCode: string | null;
  refusalReason: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface AudienceExportDetail extends AudienceExportRow {
  staleSinceSend?: number;
  staleSentence?: string | null;
  members: Array<{ contactKey: string; hashedIdentifier: string | null; included: boolean; reason: string | null }>;
}

export interface DashboardView {
  period: { from: string; to: string };
  platforms: Array<{ platform: string; status: string; lastVerifiedAt: string | null; hasMetrics: boolean; sentence: string | null }>;
  performance: {
    spend: number; impressions: number; clicks: number; conversions: number;
    ctr: number | null; cpc: number | null; cpl: number | null; cpb: number | null;
    byPlatform: Array<{ platform: string; spend: number; impressions: number; clicks: number; conversions: number }>;
    note: string | null;
  };
  messages: { byChannel: Array<{ channel: string; status: string; code: string; count: number }>; note: string | null };
  revenue: { bookings: number; revenue: number; attributed: number; unattributed: number; costPerBooking: number | null };
  tracking: { received: number; matched: number; forward: string; note: string | null };
}
