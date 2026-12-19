export type ComparisonOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'in'
  | 'not_in'
  | 'exists'
  | 'matches';

export type RuleValue = string | number | boolean | null | string[] | number[];

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { field: string; op: ComparisonOperator; value?: RuleValue };

export type RuleAction =
  | {
      type: 'propose_change';
      action: string;
      targetType: 'campaign' | 'ad_group' | 'ad';
      targetIdField: string;
      payload: Record<string, unknown>;
      expectedImpact: Record<string, unknown>;
      reason: string;
    }
  | { type: 'notify'; channel: string; message: string };

export interface RuleDefinition {
  id: string;
  name: string;
  adAccountId: string | null;
  enabled: boolean;
  priority: number;
  version: number;
  condition: Condition;
  actions: RuleAction[];
}

export interface EvaluationTrace {
  field: string;
  op: ComparisonOperator;
  actual: unknown;
  expected?: RuleValue;
  result: boolean;
}

export interface RuleEvaluation {
  ruleId: string;
  ruleVersion: number;
  matched: boolean;
  actions: RuleAction[];
  trace: EvaluationTrace[];
}

export interface ProposedChange {
  ruleId: string;
  ruleVersion: number;
  adAccountId: string;
  action: string;
  targetType: 'campaign' | 'ad_group' | 'ad';
  targetId: string;
  payload: Record<string, unknown>;
  expectedImpact: Record<string, unknown>;
  reason: string;
}
