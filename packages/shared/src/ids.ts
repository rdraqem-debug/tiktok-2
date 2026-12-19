import { randomUUID } from 'node:crypto';

const PREFIXES = new Set(['cr', 'aud', 'rule', 'acct', 'sync', 'wh', 'run', 'step', 'mem', 'emp', 'pc', 'ad', 'camp', 'adg', 'ca', 'icv', 'irm', 'inm', 'isr', 'ifu', 'iia', 'trk', 'tev', 'jrn', 'jst', 'jru', 'jrs', 'jtr', 'mcp', 'mcr', 'mtp', 'msd', 'woe', 'cad', 'imp', 'seg', 'fsub', 'crm', 'pg', 'frm', 'sub', 'wam', 'waopt', 'wast', 'watpl', 'ecf', 'aex', 'chk', 'pcn']);

/** Prefixed identifiers keep logs and audit rows readable: cr_<uuid>, aud_<uuid>. */
export function newId(
  prefix: 'cr' | 'aud' | 'rule' | 'acct' | 'sync' | 'wh' | 'run' | 'step' | 'mem' | 'emp' | 'pc' | 'ad' | 'camp' | 'adg' | 'ca' | 'icv' | 'irm' | 'inm' | 'isr' | 'ifu' | 'iia' | 'trk' | 'tev' | 'jrn' | 'jst' | 'jru' | 'jrs' | 'jtr' | 'mcp' | 'mcr' | 'mtp' | 'msd' | 'woe' | 'cad' | 'imp' | 'seg' | 'fsub' | 'crm' | 'pg' | 'frm' | 'sub' | 'wam' | 'waopt' | 'wast' | 'watpl' | 'ecf' | 'aex' | 'chk' | 'pcn',
): string {
  if (!PREFIXES.has(prefix)) {
    throw new Error(`Unknown id prefix: ${prefix}`);
  }
  return `${prefix}_${randomUUID()}`;
}

export function isPrefixedId(value: string, prefix: string): boolean {
  return value.startsWith(`${prefix}_`) && value.length > prefix.length + 1;
}
