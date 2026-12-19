import type { ToolDefinition } from '../types';

export const rememberTool: ToolDefinition = {
  name: 'memory.remember',
  description:
    'Store one short note in your own memory so a later run can recall it. Notes are internal; they change nothing in the ad account.',
  parameters: {
    type: 'object',
    properties: { key: { type: 'string' }, content: { type: 'string' } },
    required: ['key', 'content'],
  },
  effect: 'internal-note',
  async run(input, ctx) {
    const key = typeof input.key === 'string' ? input.key : 'note';
    const content = typeof input.content === 'string' ? input.content : '';
    if (content.length === 0) throw new Error('content is required');
    await ctx.memory.remember(ctx.employee.id, key, content, ctx.adAccountId);
    return { summary: `remembered "${key}" (${content.length} chars)`, data: { key } };
  },
};

export const recallTool: ToolDefinition = {
  name: 'memory.recall',
  description: 'Search your own earlier notes by keyword.',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 20 } },
    required: ['query'],
  },
  effect: 'read',
  async run(input, ctx) {
    const query = typeof input.query === 'string' ? input.query : '';
    const limit = typeof input.limit === 'number' ? Math.min(Math.max(input.limit, 1), 20) : 5;
    const entries = await ctx.memory.recall(ctx.employee.id, query, limit);
    return {
      summary:
        entries.length === 0
          ? `no note matches "${query}"`
          : entries.map((entry) => `${entry.key}: ${entry.content}`).join(' | '),
      data: { entries: entries.map((entry) => ({ key: entry.key, content: entry.content })) },
    };
  },
};

export const memoryTools: ToolDefinition[] = [rememberTool, recallTool];
