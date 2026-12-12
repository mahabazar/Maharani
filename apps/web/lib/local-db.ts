/**
 * Development-only SQLite database for `next dev`.
 *
 * Vercel functions have no persistent filesystem, so this is never used in
 * production (`getDb()` refuses to fall back when APP_ENV is production).
 *
 * The database file lives at `.data/local.sqlite` (git-ignored) and is created
 * and migrated on first use. Migrations come from the same `migrations/*.sql`
 * files Turso will receive, applied through the same shared splitter, so local
 * development exercises the identical schema.
 */
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { Db } from '../../../packages/shared/src/db.ts';

const root = join(/*turbopackIgnore: true*/ process.cwd());
const dataDir = join(/*turbopackIgnore: true*/ root, '.data');
const databasePath = join(/*turbopackIgnore: true*/ dataDir, 'local.sqlite');

let instance: Db | null = null;

export function openLocalDatabase(): Db {
  if (instance) return instance;

  // `node:fs` is loaded lazily and through `createRequire`, not a static import:
  // a static `fs` import inside the API dependency chain makes Turbopack trace
  // and bundle the entire project. This code path only ever runs in `next dev`.
  const require = createRequire(import.meta.url);
  const fs = require('node:fs') as typeof import('node:fs');
  // Required lazily for the same reason: a static import would make every
  // production function load the SQLite driver even when Turso is configured.
  const { SqliteDb } = require('../../../packages/sqlite/src/sqlite-db.ts') as typeof import('../../../packages/sqlite/src/sqlite-db.ts');
  fs.mkdirSync(/*turbopackIgnore: true*/ dataDir, { recursive: true });
  const fresh = !fs.existsSync(/*turbopackIgnore: true*/ databasePath);
  const db = new SqliteDb(databasePath);

  if (fresh) SqliteDb.migratedInto(db, join(/*turbopackIgnore: true*/ root, 'migrations'));

  instance = db;
  return db;
}
