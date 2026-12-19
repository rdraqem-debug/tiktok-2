import { describe, expect, it } from 'vitest';
import { AgentRuntime } from '../src/runtime';
import { ToolRegistry } from '../src/tools/registry';
import type { ChatAnswer, ModelGateway } from '@raqeem/ai';
import type { EmployeeDefinition, ToolContext, ToolDefinition } from '../src/types';

const employee: EmployeeDefinition = {
  id: 'guard',
  name: 'Guard',
  role: 'test',
  instructions: '',
  capability: 'balanced',
  allowedTools: ['propose.pause_campaign'],
  maxSteps: 3,
  budget: { maxTokensPerRun: 1000, maxCostUsdPerDay: 1 },
  defaultInput: { adAccountId: 'acct_1', task: 'review' },
};

const tool: ToolDefinition = {
  name: 'propose.pause_campaign',
  description: 'propose',
  parameters: { type: 'object', properties: {} },
  effect: 'propose-write',
  async run(input, ctx: ToolContext) {
    const result = await ctx.proposals.propose(
      {
        adAccountId: ctx.adAccountId ?? 'acct_1',
        action: 'campaign.status.update',
        targetType: 'campaign',
        targetId: String(input.campaignId),
        payload: { status: 'DISABLE' },
        expectedImpact: {},
        reason: 'test',
      },
      `agent:${ctx.employee.id}`,
    );
    return { summary: 'created', data: { changeRequestId: result.changeRequestId } };
  },
};

const dbStub = () =>
  ({
    insert: () => ({ values: async () => undefined }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
    execute: async () => [{ ok: 1 }],
  }) as unknown as Parameters<typeof AgentRuntime>[0]['db'];

function answer(text: string, toolCalls: ChatAnswer['toolCalls'] = []): ChatAnswer {
  return {
    text,
    toolCalls,
    usage: { promptTokens: 10, completionTokens: 5, totalTokens: 15 },
    costUsd: 0,
    latencyMs: 1,
    finishReason: 'stop',
  };
}

const logger = { info: () => undefined, warn: () => undefined, error: () => undefined } as never;

describe('AgentRuntime output honesty', () => {
  it('says no change request was created when the tool rejected the call, whatever the model claims', async () => {
    const replies = [
      answer('', [{ id: 'c1', name: 'propose.pause_campaign', arguments: { campaignId: 'not-a-real-id' } }]),
      answer('أنشأت طلب تغيير لإيقاف الحملة، ولم يُنفَّذ.'),
    ];
    const gateway = { chat: async () => replies.shift() ?? answer('done') } as unknown as ModelGateway;

    const runtime = new AgentRuntime({
      gateway,
      registry: new ToolRegistry([tool]),
      memory: { recall: async () => [], remember: async () => undefined },
      proposals: {
        propose: async () => {
          throw new Error('campaignId "not-a-real-id" does not exist in account acct_1');
        },
      },
      audit: { record: async () => 'aud_1' },
      db: dbStub(),
      logger,
      employees: [employee],
    });

    const summary = await runtime.run('guard', { kind: 'manual' });
    expect(summary.status).toBe('succeeded');
    expect(summary.output).toContain('لم يُنشأ أي طلب تغيير');
    expect(summary.output).toContain('propose.pause_campaign');
    expect(summary.output).toContain('does not exist');
  });

  it('contradicts a model that claims a change request without calling the tool', async () => {
    const replies = [answer('أنشأت طلب تغيير لإعادة توجيه الإنفاق.')];
    const gateway = { chat: async () => replies.shift() ?? answer('done') } as unknown as ModelGateway;

    const runtime = new AgentRuntime({
      gateway,
      registry: new ToolRegistry([tool]),
      memory: { recall: async () => [], remember: async () => undefined },
      proposals: { propose: async () => ({ changeRequestId: 'cr_should_not_exist' }) },
      audit: { record: async () => 'aud_1' },
      db: dbStub(),
      logger,
      employees: [employee],
    });

    const summary = await runtime.run('guard', { kind: 'manual' });
    expect(summary.output).toContain('لم يُنشأ أي طلب تغيير');
    expect(summary.output).not.toContain('cr_should_not_exist');
  });

  it('names the change request it actually created', async () => {
    const replies = [
      answer('', [{ id: 'c1', name: 'propose.pause_campaign', arguments: { campaignId: 'camp_1' } }]),
      answer('أنشأت طلب تغيير.'),
    ];
    const gateway = { chat: async () => replies.shift() ?? answer('done') } as unknown as ModelGateway;

    const runtime = new AgentRuntime({
      gateway,
      registry: new ToolRegistry([tool]),
      memory: { recall: async () => [], remember: async () => undefined },
      proposals: { propose: async () => ({ changeRequestId: 'cr_123' }) },
      audit: { record: async () => 'aud_1' },
      db: dbStub(),
      logger,
      employees: [employee],
    });

    const summary = await runtime.run('guard', { kind: 'manual' });
    expect(summary.output).toContain('cr_123');
  });
});
