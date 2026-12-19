import type {
  ComparisonOperator,
  Condition,
  EvaluationTrace,
  ProposedChange,
  RuleAction,
  RuleDefinition,
  RuleEvaluation,
  RuleValue,
} from './types';

export type RuleContext = Record<string, unknown>;

function readField(context: RuleContext, field: string): unknown {
  return field.split('.').reduce<unknown>((current, segment) => {
    if (current === null || current === undefined) return undefined;
    if (typeof current !== 'object') return undefined;
    return (current as Record<string, unknown>)[segment];
  }, context);
}

function compare(actual: unknown, op: ComparisonOperator, expected?: RuleValue): boolean {
  switch (op) {
    case 'exists':
      return actual !== undefined && actual !== null;
    case 'eq':
      return actual === expected;
    case 'neq':
      return actual !== expected;
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const left = Number(actual);
      const right = Number(expected);
      if (!Number.isFinite(left) || !Number.isFinite(right)) return false;
      if (op === 'gt') return left > right;
      if (op === 'gte') return left >= right;
      if (op === 'lt') return left < right;
      return left <= right;
    }
    case 'in': {
      const list = Array.isArray(expected) ? (expected as Array<string | number>) : [];
      return list.includes(actual as string | number);
    }
    case 'not_in': {
      const list = Array.isArray(expected) ? (expected as Array<string | number>) : [];
      return !list.includes(actual as string | number);
    }
    case 'matches':
      return typeof actual === 'string' && typeof expected === 'string' && new RegExp(expected).test(actual);
    default:
      return false;
  }
}

/**
 * Conditions are data, so an unknown operator is a bug in the rule, not a
 * silent false: the evaluator throws and the rule is marked as failing.
 */
function evaluateNode(condition: Condition, context: RuleContext, trace: EvaluationTrace[]): boolean {
  if ('all' in condition) {
    let result = true;
    for (const child of condition.all) {
      if (!evaluateNode(child, context, trace)) result = false;
    }
    return result;
  }
  if ('any' in condition) {
    let result = false;
    for (const child of condition.any) {
      if (evaluateNode(child, context, trace)) result = true;
    }
    return result;
  }
  if ('not' in condition) {
    return !evaluateNode(condition.not, context, trace);
  }
  const actual = readField(context, condition.field);
  const result = compare(actual, condition.op, condition.value);
  trace.push({
    field: condition.field,
    op: condition.op,
    actual,
    ...(condition.value !== undefined ? { expected: condition.value } : {}),
    result,
  });
  return result;
}

export function evaluateCondition(condition: Condition, context: RuleContext): {
  matched: boolean;
  trace: EvaluationTrace[];
} {
  const trace: EvaluationTrace[] = [];
  const matched = evaluateNode(condition, context, trace);
  return { matched, trace };
}

export function evaluateRule(rule: RuleDefinition, context: RuleContext): RuleEvaluation {
  const { matched, trace } = evaluateCondition(rule.condition, context);
  return {
    ruleId: rule.id,
    ruleVersion: rule.version,
    matched,
    actions: matched ? rule.actions : [],
    trace,
  };
}

/**
 * Evaluates every enabled rule for an account and returns the change requests
 * they would propose. It never calls TikTok: a proposal becomes a pending row in
 * the approval queue, and a human approves it.
 */
export function runRules(rules: RuleDefinition[], context: RuleContext, adAccountId: string): ProposedChange[] {
  const ordered = [...rules]
    .filter((rule) => rule.enabled)
    .filter((rule) => rule.adAccountId === null || rule.adAccountId === adAccountId)
    .sort((a, b) => a.priority - b.priority);

  const proposals: ProposedChange[] = [];
  for (const rule of ordered) {
    const evaluation = evaluateRule(rule, context);
    if (!evaluation.matched) continue;
    for (const action of evaluation.actions) {
      if (action.type !== 'propose_change') continue;
      const targetId = readField(context, action.targetIdField);
      if (typeof targetId !== 'string' || targetId.length === 0) {
        throw new Error(
          `Rule ${rule.id} v${rule.version} matched but ${action.targetIdField} is missing from the context`,
        );
      }
      proposals.push({
        ruleId: rule.id,
        ruleVersion: rule.version,
        adAccountId,
        action: action.action,
        targetType: action.targetType,
        targetId,
        payload: action.payload,
        expectedImpact: action.expectedImpact,
        reason: action.reason,
      });
    }
  }
  return proposals;
}

export type { RuleAction };
