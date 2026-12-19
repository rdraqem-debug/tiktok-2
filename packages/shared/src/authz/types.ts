/**
 * The four dimensions of every permission decision in Raqeem:
 *   user    - who is asking (a Keycloak subject)
 *   adAccount - which TikTok advertiser account the action touches
 *   action  - what they want to do (report.read, campaign.write, ...)
 *   client  - which surface is asking (api, worker, mcp, cli)
 *
 * A grant is one row of that four-dimensional matrix. Wildcards use `*`.
 */
export type ClientSurface = 'api' | 'worker' | 'mcp' | 'cli';

export type ActionName =
  | 'report.read'
  | 'campaign.read'
  | 'adgroup.read'
  | 'ad.read'
  | 'account.read'
  | 'change_request.create'
  | 'change_request.approve'
  | 'change_request.execute'
  | 'change_request.read'
  | 'audience.read'
  | 'audience.write'
  | 'segment.read'
  | 'segment.write'
  | 'score.read'
  | 'score.write'
  | 'form.read'
  | 'form.write'
  | 'page.read'
  | 'page.write'
  | 'connection.read'
  | 'connection.write'
  | 'audience.export'
  | 'dashboard.read'
  | 'coupon.read'
  | 'coupon.write'
  | 'wallet.read'
  | 'wallet.deposit'
  | 'email.read'
  | 'metric.read'
  | 'alert.write'
  | 'campaign.write'
  | 'creative.write'
  | 'agent.read'
  | 'agent.run'
  | 'grant.read'
  | 'grant.write'
  | 'import.write'
  | 'audit.read'
  | 'crm.pii.read'
  | 'inbox.read'
  | 'inbox.write'
  | 'tracking.read'
  | 'tracking.write'
  | 'journey.read'
  | 'journey.write'
  | 'message.send'
  | 'template.read'
  | 'template.write'
;

export interface PermissionRequest {
  user: string;
  adAccount: string;
  action: ActionName;
  client: ClientSurface;
}

export type GrantEffect = 'allow' | 'deny';

export interface Grant {
  id: string;
  subject: string;
  adAccount: string;
  action: string;
  client: string;
  effect: GrantEffect;
}

export interface PermissionDecision {
  allowed: boolean;
  reason: string;
  matchedGrants: string[];
}

export interface GrantSource {
  listGrants(): Promise<Grant[]>;
}
