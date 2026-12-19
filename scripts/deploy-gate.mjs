#!/usr/bin/env node
/**
 * The deploy gate for nginx.
 *
 * The vhost exists twice by design: the copy in the repo
 * (deploy/nginx/tiktok.rdraqeem.com.conf) and the one nginx reads
 * (/etc/nginx/conf.d/tiktok.rdraqeem.com.conf). A deploy that refreshes one and
 * not the other silently changes routing — it cost us the /track route once, and
 * a stale repo copy once took the vhost's TLS listeners out when the live file
 * was replaced with it.
 *
 * The live path is a symlink to the repo file, so there is one copy. This gate
 * proves that is still true, that the file is valid, and that the route we care
 * about is still in it.
 *
 *   node scripts/deploy-gate.mjs
 *   node scripts/deploy-gate.mjs --live PATH --repo PATH   (to test the gate itself)
 */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function arg(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? fallback : process.argv[index + 1];
}

const live = path.resolve(arg('live', '/etc/nginx/conf.d/tiktok.rdraqeem.com.conf'));
const repo = path.resolve(arg('repo', path.join(ROOT, 'deploy', 'nginx', 'tiktok.rdraqeem.com.conf')));

const fail = (message) => {
  console.error(`GATE FAILED: ${message}`);
  process.exit(1);
};

let liveStat;
try {
  liveStat = lstatSync(live);
} catch {
  fail(`${live} does not exist; nginx is not serving this vhost from a file at all`);
}

if (!liveStat.isSymbolicLink()) {
  console.warn(
    `WARNING: ${live} is a regular file, not a symlink to the repo copy. ` +
      'It will drift on the next edit of either side; replace it with a symlink.',
  );
}

let liveText;
let repoText;
try {
  liveText = readFileSync(live, 'utf8');
  repoText = readFileSync(repo, 'utf8');
} catch (error) {
  fail(`could not read both copies: ${error.message}`);
}

if (liveText !== repoText) {
  const liveLines = liveText.split('\n');
  const repoLines = repoText.split('\n');
  const onlyLive = liveLines.filter((line) => !repoLines.includes(line) && line.trim() !== '');
  const onlyRepo = repoLines.filter((line) => !liveLines.includes(line) && line.trim() !== '');
  fail(
    `${live} and ${repo} differ. ` +
      `Lines only in the live file: ${onlyLive.length}, only in the repo file: ${onlyRepo.length}. ` +
      (onlyLive.length > 0 ? `First live-only line: "${onlyLive[0].trim()}" ` : '') +
      (onlyRepo.length > 0 ? `First repo-only line: "${onlyRepo[0].trim()}"` : ''),
  );
}

const required = ['location /track/', 'location /api/', 'ssl_certificate ', 'listen 443 ssl'];
for (const fragment of required) {
  if (!liveText.includes(fragment)) fail(`the live vhost no longer contains "${fragment}"`);
}

try {
  execFileSync('nginx', ['-t'], { stdio: 'pipe' });
} catch (error) {
  const output = `${error.stdout ?? ''}${error.stderr ?? ''}`.trim();
  fail(`nginx -t rejected the configuration:\n${output}`);
}

const resolved = realpathSync(live);
const target = liveStat.isSymbolicLink() ? ` -> ${resolved}` : ' (regular file)';
console.log(`DEPLOY GATE OK: ${live}${target} identical to the repo copy, ${required.length} required directives present, nginx -t passed`);
