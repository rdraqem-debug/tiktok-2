#!/usr/bin/env node
/**
 * Fails the build if a credential-shaped string is committed.
 *
 * This is the fast, dependency-free gate that runs on every push. It is not a
 * replacement for a full secret scanner in a larger team, but it catches the
 * mistakes that actually happen: a pasted token, a private key, a .env file.
 */
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(process.argv[2] ?? '.');
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.next', 'coverage', '.turbo', '.vitest']);
const SKIP_FILES = new Set(['pnpm-lock.yaml']);

const PATTERNS = [
  { name: 'private key block', regex: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/ },
  { name: 'aws access key', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'github token', regex: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { name: 'github fine-grained token', regex: /\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { name: 'vault token', regex: /\bhv[sbr]\.[A-Za-z0-9_-]{20,}\b/ },
  { name: 'tiktok access token', regex: /\bact\.[A-Za-z0-9._-]{30,}\b/ },
  { name: 'slack token', regex: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'stripe live key', regex: /\bsk_live_[A-Za-z0-9]{20,}\b/ },
  {
    name: 'hardcoded secret assignment',
    regex: /\b(?:api[_-]?key|secret|password|passwd|token)\b\s*[:=]\s*['"][A-Za-z0-9_\-./+]{20,}['"]/i,
  },
];

const ALLOWED_MARKERS = ['not-real', 'dev-only', 'example', 'placeholder', 'redacted', 'change-me'];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      files.push(...(await walk(path.join(dir, entry.name))));
    } else if (entry.isFile()) {
      if (SKIP_FILES.has(entry.name)) continue;
      if (entry.name === '.env' || (entry.name.startsWith('.env.') && entry.name !== '.env.example')) {
        files.push(path.join(dir, entry.name));
        continue;
      }
      files.push(path.join(dir, entry.name));
    }
  }
  return files;
}

const findings = [];
const files = await walk(ROOT);

for (const file of files) {
  const info = await stat(file);
  if (info.size > 2_000_000) continue;
  const relative = path.relative(ROOT, file);
  if (relative === '.env' || (path.basename(file).startsWith('.env.') && path.basename(file) !== '.env.example')) {
    findings.push({ file: relative, pattern: 'committed env file', line: 0 });
    continue;
  }
  let content;
  try {
    content = await readFile(file, 'utf8');
  } catch {
    continue;
  }
  if (content.includes('\u0000')) continue;
  const lines = content.split('\n');
  lines.forEach((line, index) => {
    const lower = line.toLowerCase();
    if (ALLOWED_MARKERS.some((marker) => lower.includes(marker))) return;
    for (const pattern of PATTERNS) {
      if (pattern.regex.test(line)) {
        findings.push({ file: relative, pattern: pattern.name, line: index + 1 });
      }
    }
  });
}

if (findings.length > 0) {
  console.error(`secret scan failed: ${findings.length} finding(s)`);
  for (const finding of findings) {
    console.error(`  ${finding.file}:${finding.line} - ${finding.pattern}`);
  }
  process.exit(1);
}

console.log(`secret scan clean: ${files.length} files checked`);
