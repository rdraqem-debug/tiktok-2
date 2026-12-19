/**
 * Reading a stored template, and filling it in for one recipient.
 *
 * The template body is the text Meta approved; the parameters are positional.
 * What we show before sending has to be the same text that will leave, so the
 * rendering here is used by the dry run, by the campaign composer and by the
 * journey preview - one function, one answer.
 */

export interface TemplateComponent {
  type?: string;
  text?: string;
  format?: string;
  parameters?: Array<{ type?: string; text?: string }>;
}

/** The BODY text of a stored template, or null when the row carries no body. */
export function templateBody(components: unknown): string | null {
  if (!Array.isArray(components)) return null;
  for (const component of components as TemplateComponent[]) {
    if (String(component?.type ?? '').toUpperCase() === 'BODY' && typeof component.text === 'string') {
      return component.text;
    }
  }
  return null;
}

/**
 * {{1}}, {{2}} ... replaced in order. A parameter the caller did not supply is
 * left visible as {{n}} rather than silently dropped, so a preview shows the gap.
 */
export function renderTemplateBody(body: string | null, params: string[]): string | null {
  if (!body) return null;
  return body.replace(/\{\{\s*(\d+)\s*\}\}/g, (match, index) => {
    const value = params[Number(index) - 1];
    return typeof value === 'string' && value.length > 0 ? value : match;
  });
}

/** How many body parameters the template declares, so a caller can be told it is short. */
export function templateParamCount(body: string | null): number {
  if (!body) return 0;
  const found = new Set<number>();
  for (const match of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) found.add(Number(match[1]));
  return found.size;
}

/** What a send will carry, in the shape the connector and the log both use. */
export function previewOf(input: {
  templateName: string;
  language: string;
  params: string[];
  body: string | null;
}): { template: string; language: string; params: string[]; body: string | null } {
  return {
    template: input.templateName,
    language: input.language,
    params: input.params,
    body: renderTemplateBody(input.body, input.params),
  };
}

/**
 * A parameter is either a fixed value for the whole campaign, or a field read
 * from each recipient. Bindings are positional: index 0 fills {{1}}.
 *
 * Fields come from what we actually hold: the CRM customer's name (falling back
 * to the WhatsApp profile name), the phone, and the campaign the conversation is
 * attributed to. The CRM has no city column, so city is not offered.
 */
export type ParamField = 'name' | 'phone' | 'campaign';
export type ParamBinding = string | { field: ParamField };

export interface RecipientValues {
  name: string | null;
  phone: string;
  campaign: string | null;
}

/** One recipient's parameter list, in order. A missing value stays empty, which
 *  leaves {{n}} visible in the rendered body instead of sending a blank. */
export function resolveParams(bindings: ParamBinding[], values: RecipientValues): string[] {
  return bindings.map((binding) => {
    if (typeof binding === 'string') return binding;
    const field = binding?.field;
    if (field === 'name') return values.name ?? '';
    if (field === 'phone') return values.phone ?? '';
    if (field === 'campaign') return values.campaign ?? '';
    return '';
  });
}

/** True when the binding list leaves a declared placeholder with no value. */
export function unboundPlaceholders(body: string | null, bindings: ParamBinding[]): number[] {
  const declared = new Set<number>();
  if (body) for (const match of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) declared.add(Number(match[1]));
  return [...declared].filter((index) => {
    const binding = bindings[index - 1];
    if (binding === undefined) return true;
    if (typeof binding === 'string') return binding.trim().length === 0;
    return false;
  }).sort((a, b) => a - b);
}
