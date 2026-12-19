import type { ToolSpec } from '@raqeem/ai';
import { assertArguments } from './guard';
import {
  ToolDeniedError,
  type EmployeeDefinition,
  type ToolContext,
  type ToolDefinition,
  type ToolEffect,
  type ToolResult,
} from '../types';

const EFFECTS: readonly ToolEffect[] = ['read', 'propose-write', 'internal-note'];

/**
 * The employee's toolbox, and the place the hard rule is enforced.
 *
 * Three checks stand between a model and an ad account:
 *  1. A tool can only be registered with an effect this file knows. There is no
 *     "execute" effect to register, so no tool can be written that performs the
 *     write itself.
 *  2. An employee may only call a tool that its own definition lists.
 *  3. A "propose-write" tool is handed a ProposalPort and nothing else: its
 *     implementation can insert a change request, and the approval executor is
 *     the only code that acts on one.
 *
 * The result is that a prompt injection inside an ad name cannot turn an
 * employee into a budget change: the worst it can do is create a pending row a
 * human has to approve.
 */
export class ToolRegistry {
  private readonly tools: Map<string, ToolDefinition>;

  constructor(tools: ToolDefinition[]) {
    this.tools = new Map();
    for (const tool of tools) {
      if (!EFFECTS.includes(tool.effect)) {
        throw new Error(`Tool "${tool.name}" declares an unknown effect: ${String(tool.effect)}`);
      }
      if (/^(write|execute)\./.test(tool.name)) {
        throw new Error(`Tool "${tool.name}" is named like a direct write. Agents may only propose.`);
      }
      if (this.tools.has(tool.name)) {
        throw new Error(`Duplicate tool name: ${tool.name}`);
      }
      this.tools.set(tool.name, tool);
    }
  }

  names(): string[] {
    return [...this.tools.keys()];
  }

  effectOf(name: string): ToolEffect | undefined {
    return this.tools.get(name)?.effect;
  }

  /** Only the tools this employee may call, in the shape the model expects. */
  specsFor(employee: EmployeeDefinition): ToolSpec[] {
    return employee.allowedTools
      .map((name) => this.tools.get(name))
      .filter((tool): tool is ToolDefinition => tool !== undefined)
      .map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.parameters,
      }));
  }

  async invoke(
    employee: EmployeeDefinition,
    call: { name: string; arguments: Record<string, unknown> },
    ctx: ToolContext,
  ): Promise<ToolResult> {
    const tool = this.tools.get(call.name);
    if (!tool) throw new ToolDeniedError(`Unknown tool "${call.name}"`);
    if (!employee.allowedTools.includes(tool.name)) {
      throw new ToolDeniedError(`Employee "${employee.id}" may not call "${tool.name}"`);
    }
    if (tool.effect === 'propose-write' && !ctx.proposals) {
      throw new ToolDeniedError(`"${tool.name}" needs an approval queue and none is wired`);
    }
    // No tool sees raw model output: the guard rewrites or rejects every
    // argument that names an account, an entity, a client or an amount.
    const safeArguments = await assertArguments(tool, call.arguments ?? {}, {
      db: ctx.db,
      adAccountId: ctx.adAccountId,
    });
    return tool.run(safeArguments, ctx);
  }
}
