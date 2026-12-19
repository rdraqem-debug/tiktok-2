import { existsSync } from 'node:fs';
import path from 'node:path';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from './client';

/**
 * The migrations live in packages/db/drizzle. This file runs from three places
 * (compiled dist/, tsx on src/, and vitest on src/), so the folder is resolved
 * by looking for the Drizzle journal instead of trusting one relative path.
 */
export function resolveMigrationsFolder(): string {
  const here = typeof __dirname === 'string' ? __dirname : '';
  const candidates = [
    path.join(here, '..', 'drizzle'),
    path.join(process.cwd(), 'packages', 'db', 'drizzle'),
    path.join(process.cwd(), 'drizzle'),
  ].filter((candidate) => candidate.length > 0);

  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'meta', '_journal.json'))) return candidate;
  }
  throw new Error(`Could not find the Drizzle migrations folder. Tried: ${candidates.join(', ')}`);
}

/** Applies every migration, including the hand-written TimescaleDB one. */
export async function runMigrations(databaseUrl: string): Promise<void> {
  const handle = createDb(databaseUrl, { max: 1 });
  try {
    await migrate(handle.db, { migrationsFolder: resolveMigrationsFolder() });
  } finally {
    await handle.close();
  }
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
const invokedDirectly =
  entry.length > 0 &&
  /^migrate\.(ts|js|mjs|cjs)$/.test(path.basename(entry)) &&
  path.dirname(entry) === path.resolve(typeof __dirname === 'string' ? __dirname : path.dirname(entry));

if (invokedDirectly) {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  runMigrations(databaseUrl)
    .then(() => {
      console.log('migrations applied');
    })
    .catch((error: unknown) => {
      console.error('migration failed', error);
      process.exit(1);
    });
}
