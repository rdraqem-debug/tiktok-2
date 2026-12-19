import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools/registry';
import { allTools } from '../src/tools';
import { employees } from '../src/employees';
import type { EmployeeDefinition, ProposalInput, ToolContext, ToolDefinition } from '../src/types';

const noopTool = (name: string, effect: ToolDefinition['effect']): ToolDefinition => ({
  name,
  description: name,
  parameters: { type: 'object', properties: {} },
  effect,
  async run() {
    return { summary: `${name} ran` };
  },
});

function employee(overrides: Partial<EmployeeDefinition> = {}): EmployeeDefinition {
  return {
    id: 'test',
    name: 'Test',
    role: 'test',
    instructions: '',
    capability: 'fast',
    allowedTools: ['read.thing'],
    maxSteps: 1,
    budget: { maxTokensPerRun: 100, maxCostUsdPerDay: 1 },
    defaultInput: { task: 'x' },
    ...overrides,
  };
}

function context(proposals: ToolContext['proposals']): ToolContext {
  return {
    db: { execute: async () => [{ ok: 1 }] } as unknown as ToolContext['db'],
    employee: employee(),
    runId: 'run_1',
    adAccountId: 'acct_1',
    memory: { recall: async () => [], remember: async () => undefined },
    proposals,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined } as unknown as ToolContext['logger'],
  };
}

const neverProposer = {
  propose: async (_input: ProposalInput) => {
    throw new Error('propose should not be called');
  },
};

describe('ToolRegistry', () => {
  it('refuses to register an effect that could execute', () => {
    const registry = new ToolRegistry([noopTool('read.thing', 'read')]);
    expect(registry.names()).toEqual(['read.thing']);
    expect(() => new ToolRegistry([noopTool('x', 'execute' as unknown as ToolDefinition['effect'])])).toThrow(
      /unknown effect/,
    );
  });

  it('refuses a tool named like a direct write', () => {
    expect(() => new ToolRegistry([noopTool('write.budget', 'propose-write')])).toThrow(/direct write/);
  });

  it('denies a tool the employee does not list', async () => {
    const registry = new ToolRegistry([noopTool('read.thing', 'read'), noopTool('propose.budget', 'propose-write')]);
    await expect(
      registry.invoke(employee(), { name: 'propose.budget', arguments: {} }, context(neverProposer)),
    ).rejects.toThrow(/may not call/);
  });

  it('denies a tool that does not exist', async () => {
    const registry = new ToolRegistry([noopTool('read.thing', 'read')]);
    await expect(registry.invoke(employee(), { name: 'read.other', arguments: {} }, context(neverProposer))).rejects.toThrow(
      /Unknown tool/,
    );
  });

  it('hands a proposal tool the approval queue and nothing else', async () => {
    const seen: ProposalInput[] = [];
    const registry = new ToolRegistry([
      {
        name: 'propose.budget_change',
        description: 'propose',
        parameters: { type: 'object', properties: {} },
        effect: 'propose-write',
        async run(input, ctx) {
          const result = await ctx.proposals.propose(
            {
              adAccountId: ctx.adAccountId ?? 'acct_1',
              action: 'campaign.budget.update',
              targetType: 'campaign',
              targetId: String(input.campaignId),
              payload: { budget: Number(input.newBudget) },
              expectedImpact: {},
              reason: 'test',
            },
            `agent:${ctx.employee.id}`,
          );
          return { summary: result.changeRequestId };
        },
      },
    ]);
    const ctx = context({
      propose: async (input) => {
        seen.push(input);
        return { changeRequestId: 'cr_test' };
      },
    });

    const result = await registry.invoke(
      employee({ allowedTools: ['propose.budget_change'] }),
      { name: 'propose.budget_change', arguments: { campaignId: 'camp_1', newBudget: 300 } },
      ctx,
    );

    expect(result.summary).toBe('cr_test');
    expect(seen).toHaveLength(1);
    expect(seen[0]?.action).toBe('campaign.budget.update');
    expect(seen[0]?.payload).toEqual({ budget: 300 });
  });

  it('ships no tool with an execute effect', () => {
    const registry = new ToolRegistry(allTools());
    for (const name of registry.names()) {
      expect(['read', 'propose-write', 'internal-note']).toContain(registry.effectOf(name));
    }
  });

  it('gives each employee only its own tools', () => {
    const registry = new ToolRegistry(allTools());
    for (const definition of employees) {
      const specs = registry.specsFor(definition).map((spec) => spec.name);
      expect(specs.sort()).toEqual([...definition.allowedTools].sort());
      for (const name of specs) {
        expect(['read', 'propose-write', 'internal-note']).toContain(registry.effectOf(name));
      }
    }
  });
});

describe('argument guard', () => {
  const dbStub = (exists: boolean) =>
    ({
      execute: async () => (exists ? [{ ok: 1 }] : []),
    }) as unknown as ToolContext['db'];

  it('rejects an account the model invented', async () => {
    const registry = new ToolRegistry([noopTool('read.thing', 'read')]);
    const ctx = { ...context(neverProposer), db: dbStub(true) };
    await expect(
      registry.invoke(employee(), { name: 'read.thing', arguments: { adAccountId: 'your_ad_account_id' } }, ctx),
    ).rejects.toThrow(/bound to/);
  });

  it('accepts the run account and passes it through', async () => {
    const registry = new ToolRegistry([
      {
        name: 'read.thing',
        description: 'x',
        parameters: { type: 'object', properties: {} },
        effect: 'read',
        async run(input) {
          return { summary: String(input.adAccountId) };
        },
      },
    ]);
    const ctx = { ...context(neverProposer), db: dbStub(true) };
    const result = await registry.invoke(
      employee(),
      { name: 'read.thing', arguments: { adAccountId: 'acct_1' } },
      ctx,
    );
    expect(result.summary).toBe('acct_1');
  });

  it('rejects a campaign that is not in the run account', async () => {
    const registry = new ToolRegistry([noopTool('read.thing', 'read')]);
    const ctx = { ...context(neverProposer), db: dbStub(false) };
    await expect(
      registry.invoke(employee(), { name: 'read.thing', arguments: { campaignId: 'camp_999' } }, ctx),
    ).rejects.toThrow(/does not exist/);
  });

  it('rejects a negative, zero or absurd money amount', async () => {
    const registry = new ToolRegistry([noopTool('read.thing', 'read')]);
    const ctx = { ...context(neverProposer), db: dbStub(true) };
    for (const budget of [0, -5, 5_000_000]) {
      await expect(
        registry.invoke(employee(), { name: 'read.thing', arguments: { budget } }, ctx),
      ).rejects.toThrow(/budget/);
    }
  });
});
