import { describe, expect, it } from 'vitest';
import { evaluateCondition, evaluateRule, runRules } from '../src';
import type { RuleDefinition } from '../src';

const context = {
  campaign: { id: 'c1', spend: 1250.5, budget: 800, status: 'ENABLE', name: 'Ramadan KSA' },
  metrics: { ctr: 0.011, cpa: 42.3, conversions: 0 },
};

describe('rule evaluator', () => {
  it('compares nested numeric fields', () => {
    const result = evaluateCondition(
      { field: 'campaign.spend', op: 'gt', value: 1000 },
      context,
    );
    expect(result.matched).toBe(true);
    expect(result.trace[0]).toMatchObject({ field: 'campaign.spend', actual: 1250.5, result: true });
  });

  it('supports all / any / not composition', () => {
    const condition = {
      all: [
        { field: 'campaign.status', op: 'eq', value: 'ENABLE' },
        {
          any: [
            { field: 'metrics.cpa', op: 'gt', value: 100 },
            { field: 'metrics.ctr', op: 'lt', value: 0.02 },
          ],
        },
        { not: { field: 'campaign.budget', op: 'eq', value: 0 } },
      ],
    } as const;
    expect(evaluateCondition(condition, context).matched).toBe(true);
  });

  it('returns false for a missing field instead of throwing', () => {
    const result = evaluateCondition({ field: 'campaign.nope', op: 'gt', value: 1 }, context);
    expect(result.matched).toBe(false);
    expect(result.trace[0]?.actual).toBeUndefined();
  });

  it('compares dates and strings through in / not_in', () => {
    expect(
      evaluateCondition({ field: 'campaign.status', op: 'in', value: ['ENABLE', 'PAUSED'] }, context)
        .matched,
    ).toBe(true);
    expect(
      evaluateCondition({ field: 'campaign.status', op: 'not_in', value: ['ENABLE'] }, context).matched,
    ).toBe(false);
  });

  it('only returns actions when the rule matched', () => {
    const rule: RuleDefinition = {
      id: 'rule-1',
      name: 'Overspend guard',
      adAccountId: null,
      enabled: true,
      priority: 10,
      version: 3,
      condition: { field: 'campaign.spend', op: 'gt', value: 10_000 },
      actions: [{ type: 'notify', channel: 'ops', message: 'spend high' }],
    };
    const evaluation = evaluateRule(rule, context);
    expect(evaluation.matched).toBe(false);
    expect(evaluation.actions).toEqual([]);
    expect(evaluation.ruleVersion).toBe(3);
  });

  it('turns a matched rule into a proposed change, never a TikTok call', () => {
    const rule: RuleDefinition = {
      id: 'rule-2',
      name: 'Pause over-budget campaign',
      adAccountId: 'acct_1',
      enabled: true,
      priority: 5,
      version: 2,
      condition: { field: 'campaign.spend', op: 'gt', value: 1000 },
      actions: [
        {
          type: 'propose_change',
          action: 'campaign.pause',
          targetType: 'campaign',
          targetIdField: 'campaign.id',
          payload: { operation_status: 'DISABLE' },
          expectedImpact: { spend_saved_per_day: 850 },
          reason: 'Spend exceeded the daily budget guard',
        },
      ],
    };
    const proposals = runRules([rule], context, 'acct_1');
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({
      ruleId: 'rule-2',
      ruleVersion: 2,
      targetId: 'c1',
      action: 'campaign.pause',
    });
  });

  it('skips disabled rules and rules for another account', () => {
    const base: RuleDefinition = {
      id: 'rule-3',
      name: 'x',
      adAccountId: 'acct_other',
      enabled: true,
      priority: 1,
      version: 1,
      condition: { field: 'campaign.spend', op: 'gt', value: 0 },
      actions: [
        {
          type: 'propose_change',
          action: 'campaign.pause',
          targetType: 'campaign',
          targetIdField: 'campaign.id',
          payload: {},
          expectedImpact: {},
          reason: 'x',
        },
      ],
    };
    expect(runRules([base], context, 'acct_1')).toHaveLength(0);
    expect(runRules([{ ...base, adAccountId: 'acct_1', enabled: false }], context, 'acct_1')).toHaveLength(0);
  });

  it('fails loudly when a matched rule cannot name its target', () => {
    const rule: RuleDefinition = {
      id: 'rule-4',
      name: 'broken',
      adAccountId: null,
      enabled: true,
      priority: 1,
      version: 1,
      condition: { field: 'campaign.spend', op: 'gt', value: 0 },
      actions: [
        {
          type: 'propose_change',
          action: 'campaign.pause',
          targetType: 'campaign',
          targetIdField: 'campaign.missing_id',
          payload: {},
          expectedImpact: {},
          reason: 'x',
        },
      ],
    };
    expect(() => runRules([rule], context, 'acct_1')).toThrowError(/missing_id/);
  });
});
