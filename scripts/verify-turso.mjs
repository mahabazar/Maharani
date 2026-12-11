#!/usr/bin/env node
/**
 * Read-only Turso connection verification.
 *
 * Answers, against a real database, the questions the test suite cannot:
 *   1. do TURSO_DATABASE_URL / TURSO_AUTH_TOKEN authenticate?
 *   2. which migrations have been applied (compare with `migrations/*.sql`)?
 *   3. does this database support FTS5?
 *   4. does the schema match what the code expects?
 *
 * It never writes schema or data: only SELECTs, plus a FTS5 probe inside `temp`
 * that is dropped immediately. The token is never printed.
 *
 * Usage
 *   TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… node scripts/verify-turso.mjs
 *
 * Exit: 0 healthy, 1 schema drift, 2 configuration/connection problem.
 */
import { TursoDb, TursoError } from '../packages/shared/src/turso-db.ts';

const url = (process.env.TURSO_DATABASE_URL ?? '').trim();
const authToken = (process.env.TURSO_AUTH_TOKEN ?? '').trim();

if (!url || !authToken) {
  console.error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN (turso db tokens create <database>).');
  process.exit(2);
}

const host = (() => {
  try {
    return new URL(url.replace(/^libsql:\/\//u, 'https://')).host;
  } catch {
    return '(unparseable)';
  }
})();

console.log(`Verifying Turso database ${host}\n`);

/** Tables and indexes the code depends on, derived from the migration files. */
const EXPECTED_TABLES = [
  'users', 'admin_users', 'customers', 'categories', 'brands', 'products', 'product_images',
  'inventory', 'addresses', 'pincodes', 'carts', 'cart_items', 'orders', 'order_items',
  'banners', 'offers', 'settings', 'audit_logs', 'sessions', 'auth_attempts',
  'catalog_media', 'inventory_movements', 'order_status_events', 'password_reset_requests',
];

const db = new TursoDb({ url, authToken });
let problems = 0;

try {
  // 1. Connectivity + authentication.
  const version = await db.prepare('SELECT sqlite_version() AS version').first();
  console.log(`✓ connected (SQLite ${version?.version ?? 'unknown'})`);

  // 2. Which tables exist.
  const tables = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all();
  const present = new Set(tables.results.map((row) => String(row.name)));
  const missing = EXPECTED_TABLES.filter((name) => !present.has(name));

  console.log(`  tables found: ${present.size}`);
  if (missing.length > 0) {
    problems += 1;
    console.log(`✗ missing tables (${missing.length}): ${missing.join(', ')}`);
    console.log('  → apply migrations with scripts/turso-migrate.mjs before deploying');
  } else {
    console.log('✓ all expected tables present');
  }

  // 3. Index count — a quick proxy for "are the migrations fully applied".
  const indexes = await db
    .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
    .first();
  console.log(`  indexes found: ${indexes?.count ?? 0}`);

  // 4. Migration 0004 columns.
  if (present.has('product_images')) {
    const columns = await db.prepare('PRAGMA table_info(product_images)').all();
    const names = new Set(columns.results.map((row) => String(row.name)));
    const required = ['public_id', 'secure_url', 'width', 'height', 'format', 'provider'];
    const absent = required.filter((name) => !names.has(name));
    if (absent.length > 0) {
      problems += 1;
      console.log(`✗ product_images is missing migration 0004 columns: ${absent.join(', ')}`);
    } else {
      console.log('✓ product_images has the Cloudinary columns (migration 0004 applied)');
    }
  }

  // 5. FTS5 capability, in temp storage, dropped immediately.
  const fts = await TursoDb.probeFts5({ url, authToken });
  console.log(`${fts.supported ? '✓' : '✗'} FTS5 ${fts.supported ? 'available' : 'unavailable'} — ${fts.reason}`);
  if (!fts.supported) problems += 1;

  console.log(problems === 0 ? '\nResult: healthy.' : `\nResult: ${problems} problem(s) found.`);
  process.exit(problems === 0 ? 0 : 1);
} catch (error) {
  if (error instanceof TursoError) {
    console.error(`\n✗ ${error.message}`);
    if (error.status === 401 || error.status === 403) {
      console.error('  The token was rejected. Check TURSO_AUTH_TOKEN and re-create it if needed.');
    } else if (/Could not reach/u.test(error.message)) {
      console.error('  Check TURSO_DATABASE_URL, and that this machine has network access.');
    }
  } else {
    console.error(`\n✗ ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(2);
}
