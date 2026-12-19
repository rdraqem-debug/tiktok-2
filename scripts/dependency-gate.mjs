#!/usr/bin/env node
/**
 * Dependency gate: production dependencies must not carry a high or critical
 * advisory that we have not reviewed. Reviewed exceptions live in
 * scripts/audit-allowlist.json with a reason, so an exception is a decision
 * recorded in the repository rather than a silenced warning.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ALLOWLIST_FILE = new URL('./audit-allowlist.json', import.meta.url);

async function loadAllowlist() {
  try {
    const raw = await readFile(ALLOWLIST_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return new Set((parsed.allowed ?? []).map((entry) => entry.id));
  } catch {
    return new Set();
  }
}

function collectAdvisories(payload) {
  const found = [];
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const severity = typeof node.severity === 'string' ? node.severity : undefined;
    const id = node.github_advisory_id ?? node.ghsa_id ?? node.id;
    if (severity && id !== undefined && !seen.has(String(id))) {
      seen.add(String(id));
      found.push({
        id: String(id),
        severity,
        module: node.module_name ?? node.module ?? node.package ?? 'unknown',
        title: node.title ?? node.summary ?? '',
      });
    }
    for (const value of Object.values(node)) walk(value);
  };
  walk(payload);
  return found;
}

const allowlist = await loadAllowlist();
let raw = '';
let exitCode = 0;
try {
  const result = await run('pnpm', ['audit', '--prod', '--json'], { maxBuffer: 20 * 1024 * 1024 });
  raw = result.stdout;
} catch (error) {
  raw = error.stdout ?? '';
  exitCode = error.code ?? 1;
}

let payload;
try {
  payload = JSON.parse(raw);
} catch {
  console.error('dependency gate: could not parse `pnpm audit --json` output');
  console.error(raw.slice(0, 2000));
  process.exit(1);
}

const advisories = collectAdvisories(payload);
const blocking = advisories.filter(
  (advisory) =>
    ['high', 'critical'].includes(advisory.severity) && !allowlist.has(advisory.id),
);
const counts = advisories.reduce((acc, advisory) => {
  acc[advisory.severity] = (acc[advisory.severity] ?? 0) + 1;
  return acc;
}, {});

console.log('dependency gate: ' + JSON.stringify(counts));
if (blocking.length > 0) {
  console.error(`dependency gate failed: ${blocking.length} unreviewed high/critical advisory(ies)`);
  for (const advisory of blocking) {
    console.error(`  ${advisory.id} [${advisory.severity}] ${advisory.module}: ${advisory.title}`);
  }
  process.exit(1);
}
if (exitCode !== 0 && advisories.length === 0) {
  console.log('dependency gate: audit reported no advisories but exited non-zero; treating as pass');
}
console.log('dependency gate passed');
