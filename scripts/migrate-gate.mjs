#!/usr/bin/env node
/**
 * The migrate gate.
 *
 * Drizzle's migrator applies an entry only when its journal `when` is strictly
 * greater than the newest `created_at` already recorded in
 * drizzle.__drizzle_migrations. An entry with an older `when` is skipped in
 * silence and the command still exits 0, so a fresh restore ends up without
 * objects that exist on the machine the migration was written on. Two
 * migrations in a row shipped that way.
 *
 * Usage, against any database URL:
 *
 *   node scripts/migrate-gate.mjs pre  --database-url URL
 *   node scripts/migrate-gate.mjs post --database-url URL --applied-before N --expect M
 *
 * pre   checks the journal before anything is applied: both journal files
 *       identical, idx sequential from 0, `when` strictly increasing, and every
 *       pending entry newer than the newest applied row. Any violation exits 1
 *       with the tag and both numbers, so the patch goes back to its builder.
 * post  checks what actually landed: the row count rose by exactly the pending
 *       count, each new row's hash is the sha256 of its own file, and every
 *       table, column and index the new files claim to create exists.
 *
 * A green exit code from the migrator is not evidence. This is.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const ROOT = path.resolve(import.meta.dirname, '..');
// --drizzle lets the gate be pointed at a copy, which is how its own failure
// path is tested without touching the real journal.
const DRIZZLE = process.argv.includes('--drizzle')
  ? path.resolve(process.argv[process.argv.indexOf('--drizzle') + 1])
  : path.join(ROOT, 'packages', 'db', 'drizzle');
const JOURNALS = [path.join(DRIZZLE, '_journal.json'), path.join(DRIZZLE, 'meta', '_journal.json')];

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = process.argv[index + 1];
  return value && !value.startsWith('--') ? value : fallback;
}

const mode = process.argv[2];
if (!['pre', 'post'].includes(mode)) {
  console.error('usage: migrate-gate.mjs <pre|post> --database-url URL [--applied-before N --expect M]');
  process.exit(2);
}
const databaseUrl = arg('database-url') ?? process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error('DATABASE_URL or --database-url is required');
  process.exit(2);
}

const fail = (message) => {
  console.error(`GATE FAILED: ${message}`);
  process.exit(1);
};

function readJournals() {
  const [main, meta] = JOURNALS.map((file) => readFileSync(file, 'utf8'));
  if (main !== meta) fail(`${JOURNALS[0]} and ${JOURNALS[1]} differ; they must stay byte-identical`);
  const journal = JSON.parse(main);
  const entries = journal.entries ?? [];
  if (entries.length === 0) fail('the journal has no entries');

  entries.forEach((entry, position) => {
    if (entry.idx !== position) {
      fail(`journal idx is not sequential: entry "${entry.tag}" sits at position ${position} with idx ${entry.idx}`);
    }
    if (position > 0 && !(entry.when > entries[position - 1].when)) {
      fail(
        `journal "when" is not strictly increasing: "${entry.tag}" has when ${entry.when}, ` +
          `the entry before it has ${entries[position - 1].when}`,
      );
    }
    const file = path.join(DRIZZLE, `${entry.tag}.sql`);
    let sql;
    try {
      sql = readFileSync(file, 'utf8');
    } catch {
      fail(`journal entry "${entry.tag}" has no ${entry.tag}.sql next to the journal`);
    }
    entry.sql = sql;
    entry.hash = createHash('sha256').update(sql).digest('hex');
  });
  return entries;
}

/** Objects a migration claims to create, so post can prove they exist. */
function claimedObjects(sql) {
  const claims = { tables: [], columns: [], indexes: [] };
  const lines = sql.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].toLowerCase();
    let match = /create table if not exists\s+([a-z0-9_."]+)/.exec(line);
    if (match) claims.tables.push(match[1].replace(/"/g, ''));
    match = /create (?:unique )?index if not exists\s+([a-z0-9_."]+)/.exec(line);
    if (match) claims.indexes.push(match[1].replace(/"/g, ''));
    match = /alter table\s+([a-z0-9_."]+)\s+add column if not exists\s+([a-z0-9_"]+)/.exec(line);
    if (match) claims.columns.push({ table: match[1].replace(/"/g, ''), column: match[2].replace(/"/g, '') });
  }
  return claims;
}

// Resolved from packages/db, which depends on postgres; the repo root does not.
const requireFromDb = createRequire(path.join(ROOT, 'packages', 'db', 'package.json'));
const loaded = requireFromDb('postgres');
const postgres = loaded.default ?? loaded;
const sql = postgres(databaseUrl, { max: 1 });

try {
  const entries = readJournals();
  const rows = await sql`
    select count(*)::int as count, max(created_at) as newest
    from drizzle.__drizzle_migrations
  `;
  const applied = Number(rows[0]?.count ?? 0);
  const newest = rows[0]?.newest === null || rows[0]?.newest === undefined ? null : Number(rows[0].newest);

  if (mode === 'pre') {
    const pending = entries.slice(applied);
    console.log(`journal entries: ${entries.length}, applied rows: ${applied}, newest applied when: ${newest}`);
    for (const entry of pending) {
      if (newest !== null && !(Number(entry.when) > newest)) {
        fail(
          `pending entry "${entry.tag}" (idx ${entry.idx}) has when ${entry.when}, which is not greater ` +
            `than the newest applied when ${newest}. The migrator would skip it and still exit 0. ` +
            `Send it back to its builder.`,
        );
      }
      console.log(`pending: ${entry.tag} idx ${entry.idx} when ${entry.when}`);
    }
    if (pending.length === 0) console.log('nothing pending; the journal and the database agree');
    console.log(`PRE OK: ${pending.length} pending, all newer than the newest applied entry`);
  } else {
    const before = Number(arg('applied-before'));
    const expect = Number(arg('expect'));
    if (!Number.isFinite(before) || !Number.isFinite(expect)) {
      fail('post needs --applied-before N and --expect M (the pending count pre reported)');
    }
    if (applied !== before + expect) {
      fail(`expected ${before} + ${expect} = ${before + expect} applied rows after migrating, found ${applied}`);
    }
    const newestRows = await sql`
      select hash, created_at from drizzle.__drizzle_migrations order by created_at desc, id desc limit ${expect}
    `;
    const recorded = new Set(newestRows.map((row) => String(row.hash)));
    for (const entry of entries.slice(before)) {
      if (!recorded.has(entry.hash)) {
        fail(`"${entry.tag}" was applied, but no row carries the sha256 of its file (${entry.hash})`);
      }
    }
    const claims = entries.slice(before).reduce(
      (all, entry) => {
        const one = claimedObjects(entry.sql);
        all.tables.push(...one.tables);
        all.indexes.push(...one.indexes);
        all.columns.push(...one.columns);
        return all;
      },
      { tables: [], columns: [], indexes: [] },
    );
    for (const table of claims.tables) {
      const found = await sql`select 1 from pg_tables where schemaname = 'public' and tablename = ${table}`;
      if (found.length === 0) fail(`migration claims table "${table}" but it does not exist`);
    }
    for (const index of claims.indexes) {
      const found = await sql`select 1 from pg_indexes where schemaname = 'public' and indexname = ${index}`;
      if (found.length === 0) fail(`migration claims index "${index}" but it does not exist`);
    }
    for (const { table, column } of claims.columns) {
      const found = await sql`
        select 1 from information_schema.columns
        where table_schema = 'public' and table_name = ${table} and column_name = ${column}
      `;
      if (found.length === 0) fail(`migration claims column "${table}.${column}" but it does not exist`);
    }
    console.log(
      `POST OK: ${before} -> ${applied} rows, ${expect} hashes matched, ` +
        `${claims.tables.length} tables, ${claims.columns.length} columns, ${claims.indexes.length} indexes present`,
    );
  }
} finally {
  await sql.end({ timeout: 5 });
}
