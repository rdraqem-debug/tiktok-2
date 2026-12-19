import { pgEnum } from 'drizzle-orm/pg-core';

export const grantEffect = pgEnum('grant_effect', ['allow', 'deny']);

export const changeRequestSource = pgEnum('change_request_source', ['human', 'rule', 'agent']);

export const changeRequestStatus = pgEnum('change_request_status', [
  'pending',
  'approved',
  'rejected',
  'executing',
  'executed',
  'failed',
  'canceled',
]);

export const auditActorType = pgEnum('audit_actor_type', ['user', 'rule', 'agent', 'system']);

export const entityType = pgEnum('entity_type', [
  'campaign',
  'ad_group',
  'ad',
  'creative',
  'audience',
  'account',
]);
