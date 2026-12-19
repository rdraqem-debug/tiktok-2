import { memoryTools } from './memory';
import { proposalTools } from './proposals';
import { readTools } from './read';
import type { ToolDefinition } from '../types';

export * from './registry';
export * from './read';
export * from './proposals';
export * from './memory';

/** Every tool the system has. An employee still only gets the ones it lists. */
export function allTools(): ToolDefinition[] {
  return [...readTools, ...proposalTools, ...memoryTools];
}
