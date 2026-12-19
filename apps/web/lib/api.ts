import { cookies } from 'next/headers';
import type {
  InboxConversationRow,
  InboxThread,
  TrackEvent,
  TrackSite,
  Audience,
  CampaignRow,
  ChangeRequest,
  CouponRow,
  EmailRow,
  GrantRow,
  Overview,
  RuleRow,
  WalletView,
  AlertRow,
  CampaignDetail,
  ReportDay,
  AnalyticsModel,
  CreativeRow,
  CreativeAsset,
  PolicyRule,
  PolicyIssue,
  Provenance,
  BookingRow,
  JourneyDetail,
  JourneyRow,
  MessageCampaignDetail,
  MessageCampaignRow,
  TemplateRow,
  TemplateDetail,
  EmailCampaignRow,
  EmailCampaignDetail,
  ContactAddressRow,
  ConnectionRow,
  ConnectionDetail,
  AudienceExportRow,
  AudienceExportDetail,
  DashboardView,
  EmailAddressRow,
  FormRow,
  FormDetail,
  FormSubmissionRow,
  LandingPageRow,
  SegmentRow,
  SegmentMemberRow,
  ScoreRuleRow,
  ScorePanel,
} from './types';

/**
 * Server-side reads go to the API over the compose network and forward the
 * session cookie, so the pages render as the signed-in user. The browser never
 * talks to the API host directly: /api on the same origin is proxied by nginx.
 */
const INTERNAL = process.env.API_INTERNAL_URL ?? 'http://localhost:3000';

export const DEMO_ACCOUNT_ID = process.env.NEXT_PUBLIC_DEMO_ACCOUNT_ID ?? 'acct_ksa_demo';

async function getJson<T>(path: string): Promise<T | null> {
  try {
    const cookieHeader = (await cookies()).toString();
    const response = await fetch(`${INTERNAL}${path}`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/**
 * Whether the request still carries a valid session.
 *
 * getJson returns null for any failure, so a page cannot tell "no data" from
 * "your session expired". The layout asks this once and says so plainly
 * instead of showing an empty, read-only-looking screen.
 */
export async function sessionStatus(): Promise<'ok' | 'expired' | 'unknown'> {
  try {
    const cookieHeader = (await cookies()).toString();
    const response = await fetch(`${INTERNAL}/accounts/${DEMO_ACCOUNT_ID}/provenance`, {
      headers: { cookie: cookieHeader, accept: 'application/json' },
      cache: 'no-store',
    });
    if (response.status === 401) return 'expired';
    return response.ok ? 'ok' : 'unknown';
  } catch {
    return 'unknown';
  }
}

export const api = {
  inbox: (account = DEMO_ACCOUNT_ID, filters: { state?: string; assignee?: string; q?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.state) params.set('state', filters.state);
    if (filters.assignee) params.set('assignee', filters.assignee);
    if (filters.q) params.set('q', filters.q);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return getJson<InboxConversationRow[]>(`/accounts/${account}/inbox${suffix}`);
  },
  inboxThread: (handle: string, account = DEMO_ACCOUNT_ID) =>
    getJson<InboxThread>(`/accounts/${account}/inbox/conversations/${encodeURIComponent(handle)}`),

  provenance: (account = DEMO_ACCOUNT_ID) => getJson<Provenance>(`/accounts/${account}/provenance`),
  overview: (account = DEMO_ACCOUNT_ID) => getJson<Overview>(`/accounts/${account}/overview`),
  campaigns: (account = DEMO_ACCOUNT_ID) => getJson<CampaignRow[]>(`/accounts/${account}/campaigns`),
  campaign: (id: string, account = DEMO_ACCOUNT_ID) =>
    getJson<CampaignDetail>(`/accounts/${account}/campaigns/${id}`),
  audiences: (account = DEMO_ACCOUNT_ID, includeArchived = false) =>
    getJson<Audience[]>(`/accounts/${account}/audiences${includeArchived ? '?includeArchived=true' : ''}`),
  coupons: (account = DEMO_ACCOUNT_ID) => getJson<CouponRow[]>(`/accounts/${account}/coupons`),
  bookings: (account = DEMO_ACCOUNT_ID, includeArchived = false) =>
    getJson<BookingRow[]>(
      `/accounts/${account}/bookings?limit=50${includeArchived ? '&includeArchived=true' : ''}`,
    ),
  email: (account = DEMO_ACCOUNT_ID) => getJson<EmailRow[]>(`/accounts/${account}/email`),
  wallet: (account = DEMO_ACCOUNT_ID) => getJson<WalletView>(`/accounts/${account}/wallet`),
  alerts: (account = DEMO_ACCOUNT_ID) => getJson<AlertRow[]>(`/accounts/${account}/alerts`),
  grants: (account = DEMO_ACCOUNT_ID) => getJson<GrantRow[]>(`/accounts/${account}/grants`),
  rules: (account = DEMO_ACCOUNT_ID) => getJson<RuleRow[]>(`/accounts/${account}/rules`),
  changeRequests: (account = DEMO_ACCOUNT_ID, status?: string) =>
    getJson<ChangeRequest[]>(`/accounts/${account}/change-requests${status ? `?status=${status}` : ''}`),
  audit: (account = DEMO_ACCOUNT_ID) => getJson<AuditRow[]>(`/accounts/${account}/audit?limit=50`),
  report: (account = DEMO_ACCOUNT_ID) => getJson<ReportDay[]>(`/accounts/${account}/report`),  analytics: (
    params: { from?: string; to?: string; level?: string; sort?: string; dir?: string; metric?: string },
    account = DEMO_ACCOUNT_ID,
  ) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (typeof value === 'string' && value.length > 0) search.set(key, value);
    }
    const query = search.toString();
    return getJson<AnalyticsModel>(`/accounts/${account}/analytics${query ? `?${query}` : ''}`);
  },
  creatives: (account = DEMO_ACCOUNT_ID) => getJson<CreativeRow[]>(`/accounts/${account}/creatives`),
  creativeAssets: (account = DEMO_ACCOUNT_ID) =>
    getJson<CreativeAsset[]>(`/accounts/${account}/creative-assets`),
  policyRules: (account = DEMO_ACCOUNT_ID) => getJson<PolicyRule[]>(`/accounts/${account}/policy-rules`),
  policyIssues: (account = DEMO_ACCOUNT_ID) => getJson<PolicyIssue[]>(`/accounts/${account}/policy-issues`),
  agents: (account = DEMO_ACCOUNT_ID) => getJson<AgentRow[]>(`/accounts/${account}/agents`),
  agentModels: (account = DEMO_ACCOUNT_ID) => getJson<AgentModels>(`/accounts/${account}/agents/models`),
  trackingSites: (account = DEMO_ACCOUNT_ID) => getJson<TrackSite[]>(`/accounts/${account}/tracking/sites`),
  trackingEvents: (
    filters: { matched?: 'yes' | 'no'; eventName?: string; limit?: number } = {},
    account = DEMO_ACCOUNT_ID,
  ) => {
    const params = new URLSearchParams();
    if (filters.matched) params.set('matched', filters.matched);
    if (filters.eventName) params.set('eventName', filters.eventName);
    if (filters.limit) params.set('limit', String(filters.limit));
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return getJson<TrackEvent[]>(`/accounts/${account}/tracking/events${suffix}`);
  },
  journeys: (account = DEMO_ACCOUNT_ID) => getJson<JourneyRow[]>(`/accounts/${account}/journeys`),
  journey: (id: string, account = DEMO_ACCOUNT_ID) => getJson<JourneyDetail>(`/accounts/${account}/journeys/${id}`),
  messageCampaigns: (account = DEMO_ACCOUNT_ID) =>
    getJson<MessageCampaignRow[]>(`/accounts/${account}/messages/campaigns`),
  messageCampaign: (id: string, account = DEMO_ACCOUNT_ID) =>
    getJson<MessageCampaignDetail>(`/accounts/${account}/messages/campaigns/${id}`),
  templates: (filters: { channel?: string; status?: string } = {}, account = DEMO_ACCOUNT_ID) => {
    const params = new URLSearchParams();
    if (filters.channel) params.set('channel', filters.channel);
    if (filters.status) params.set('status', filters.status);
    const suffix = params.toString() ? `?${params.toString()}` : '';
    return getJson<TemplateRow[]>(`/accounts/${account}/templates${suffix}`);
  },
  template: (id: string, account = DEMO_ACCOUNT_ID) => getJson<TemplateDetail>(`/accounts/${account}/templates/${id}`),
  emailCampaigns: (account = DEMO_ACCOUNT_ID) => getJson<EmailCampaignRow[]>(`/accounts/${account}/email/campaigns`),
  emailCampaign: (id: string, account = DEMO_ACCOUNT_ID) =>
    getJson<EmailCampaignDetail>(`/accounts/${account}/email/campaigns/${id}`),
  smsCampaigns: (account = DEMO_ACCOUNT_ID) => getJson<EmailCampaignRow[]>(`/accounts/${account}/sms/campaigns`),
  smsCampaign: (id: string, account = DEMO_ACCOUNT_ID) =>
    getJson<EmailCampaignDetail>(`/accounts/${account}/sms/campaigns/${id}`),
  importBatches: (channel: 'email' | 'sms', account = DEMO_ACCOUNT_ID) =>
    getJson<Array<{ id: string; channel: string; attestedBy: string; attestedAt: string; wouldCreate: number; created: number; duplicates: number; invalid: number; skippedOptOut: number }>>(
      `/accounts/${account}/addresses/import/batches?channel=${channel}`,
    ),
  contactAddresses: (channel: 'email' | 'sms', account = DEMO_ACCOUNT_ID) =>
    getJson<ContactAddressRow[]>(`/accounts/${account}/addresses?channel=${channel}`),
  segments: (account = DEMO_ACCOUNT_ID) => getJson<SegmentRow[]>(`/accounts/${account}/segments`),
  segment: (id: string, account = DEMO_ACCOUNT_ID) => getJson<SegmentRow>(`/accounts/${account}/segments/${id}`),
  segmentFields: (account = DEMO_ACCOUNT_ID) =>
    getJson<{ fields: Array<{ field: string; label: string; ops: string[] }> }>(`/accounts/${account}/segments/fields`),
  segmentMembers: (id: string, account = DEMO_ACCOUNT_ID) =>
    getJson<SegmentMemberRow[]>(`/accounts/${account}/segments/${id}/members`),
  scoreRules: (account = DEMO_ACCOUNT_ID) => getJson<ScoreRuleRow[]>(`/accounts/${account}/scoring/rules`),
  scorePanel: (contactKey: string, account = DEMO_ACCOUNT_ID) =>
    getJson<ScorePanel>(`/accounts/${account}/scoring/contacts/${encodeURIComponent(contactKey)}`),
  forms: (account = DEMO_ACCOUNT_ID) => getJson<FormRow[]>(`/accounts/${account}/forms`),
  form: (id: string, account = DEMO_ACCOUNT_ID) => getJson<FormDetail>(`/accounts/${account}/forms/${id}`),
  formSubmissions: (id: string, account = DEMO_ACCOUNT_ID) =>
    getJson<FormSubmissionRow[]>(`/accounts/${account}/forms/${id}/submissions`),
  landingPages: (account = DEMO_ACCOUNT_ID) => getJson<LandingPageRow[]>(`/accounts/${account}/pages`),
  emailAddresses: (account = DEMO_ACCOUNT_ID) => getJson<EmailAddressRow[]>(`/accounts/${account}/addresses/email`),
  connections: (account = DEMO_ACCOUNT_ID) => getJson<ConnectionRow[]>(`/accounts/${account}/connections`),
  connection: (platform: string, account = DEMO_ACCOUNT_ID) => getJson<ConnectionDetail>(`/accounts/${account}/connections/${platform}`),
  audienceExports: (account = DEMO_ACCOUNT_ID) => getJson<AudienceExportRow[]>(`/accounts/${account}/audiences/exports`),
  audienceExport: (id: string, account = DEMO_ACCOUNT_ID) => getJson<AudienceExportDetail>(`/accounts/${account}/audiences/exports/${id}`),
  dashboard: (account = DEMO_ACCOUNT_ID) => getJson<DashboardView>(`/accounts/${account}/dashboard`),
  whatsappState: () => getJson<WhatsAppState>('/whatsapp/state'),
  whatsappMessages: (limit = 25) => getJson<WhatsAppMessageRow[]>(`/whatsapp/messages?limit=${limit}`),
  whatsappTemplates: () => getJson<WhatsAppTemplateRow[]>('/whatsapp/templates'),
  whatsappContacts: (limit = 100) => getJson<WhatsAppContactRow[]>(`/whatsapp/contacts?limit=${limit}`),
};

export interface WhatsAppTemplateRow {
  id: string;
  name: string;
  language: string;
  category: string | null;
  status: string;
  rejectedReason: string | null;
  lastSyncedAt: string | null;
}

export interface WhatsAppWindowState {
  lastInboundAt: string | null;
  expiresAt: string | null;
  open: boolean;
  remainingMs: number;
}

export interface WhatsAppContactRow {
  waId: string;
  contactName: string | null;
  lastMessageAt: string;
  lastBody: string | null;
  lastDirection: string;
  lastStatus: string;
  ctwaClid: string | null;
  referralSourceUrl: string | null;
  referralHeadline: string | null;
  inbound: number;
  outbound: number;
  window: WhatsAppWindowState;
  optIn: { status: string; recordedAt: string | null; source: string | null };
}

export interface WhatsAppMessageRow {
  id: string;
  direction: string;
  waId: string;
  contactName: string | null;
  type: string;
  body: string | null;
  templateName: string | null;
  providerMessageId: string | null;
  status: string;
  errorCode: number | null;
  errorTitle: string | null;
  errorMessage: string | null;
  crmEventId: string | null;
  crmRefType: string | null;
  crmRefId: string | null;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
}

export interface WhatsAppState {
  configured: boolean;
  mode: string | null;
  apiVersion: string | null;
  graphBaseUrl: string | null;
  phoneNumberId: string | null;
  businessAccountId: string | null;
  testRecipients: string[];
  relayConfigured: boolean;
  verifyTokenSet: boolean;
  appSecretSet: boolean;
  accessTokenSet: boolean;
  problems: string[];
  webhookPath: string;
  crmConfigured: boolean;
  goLive: Array<{ key: string; label: string; done: boolean; detail: string }>;
  local: {
    totals: { inbound: number; outbound: number; failed: number; delivered: number; read: number; sent: number };
    since24h: { inbound: number; outbound: number; failed: number };
    lastInbound: WhatsAppMessageRow | null;
    lastOutbound: WhatsAppMessageRow | null;
    lastFailure: WhatsAppMessageRow | null;
  };
  live: { ok: boolean; state: Record<string, unknown> | null; error: string | null } | null;
  stored: Record<string, unknown> | null;
}

export interface AuditRow {
  id: string;
  at: string;
  actorType: string;
  actorId: string;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}

export interface AgentRow {
  id: string;
  name: string;
  role: string;
  capability: string;
  allowedTools: string[];
  schedule: { pattern: string; timezone: string } | null;
  budget: { maxTokensPerRun: number; maxCostUsdPerDay: number };
  lastRun: {
    id: string;
    status: string;
    startedAt: string;
    output: string | null;
    costUsd: number;
    toolCalls: number;
  } | null;
  spentTodayUsd: number;
}

export interface AgentModels {
  routing: string[];
  budgetUsdPerDay: number;
  paidInferenceEnabled: boolean;
  providers: Array<{
    id: string;
    label: string;
    paid: boolean;
    configured: boolean;
    capabilities: string[];
    models: Record<string, string>;
  }>;
  missingKeys: Array<{ provider: string; variable: string }>;
}
