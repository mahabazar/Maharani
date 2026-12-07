#!/usr/bin/env node
/**
 * Migration reconciliation (read-only with respect to the live database).
 *
 *  1. Builds a throwaway reference database from `migrations/*.sql` in a
 *     temporary directory — the repository's "truth" for the schema.
 *  2. Compares a snapshot (from d1-schema-snapshot.mjs) against it, table by
 *     table and column by column.
 *  3. Prints the history rows that would need to exist for `wrangler d1
 *     migrations apply` to be a no-op, but never writes them.
 *
 *   node scripts/d1-reconcile.mjs --snapshot .recon/remote.json
 *   node scripts/d1-reconcile.mjs --build-reference   # rebuild reference only
 *
 * Exit codes: 0 = in sync, 1 = drift found, 2 = reference build failed.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const snapshotFlag = args.indexOf('--snapshot');
const snapshotPath = snapshotFlag >= 0 ? args[snapshotFlag + 1] : null;
const buildOnly = args.includes('--build-reference');

const migrationsDir = resolve('migrations');
const files = readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort();

/** Apply the repo migrations to a temporary local D1 database. */
function buildReference() {
  const workDir = mkdtempSync(join(tmpdir(), 'maharani-recon-'));
  const dbDir = join(workDir, '.wrangler', 'state', 'v3', 'd1', 'miniflare-D1DatabaseObject');
  mkdirSync(dbDir, { recursive: true });
  // A local D1 lives in a single sqlite file; copy the migrations in and let
  // wrangler apply them exactly as it would locally.
  const config = join(workDir, 'wrangler.toml');
  writeFileSync(config, `name = "maharani-recon"
main = "${resolve('apps/api/src/index.ts').replaceAll('\\', '/')}"
compatibility_date = "2026-12-06"
compatibility_flags = ["nodejs_compat"]
[[d1_databases]]
binding = "DB"
database_name = "maharani"
database_id = "00000000-0000-0000-0000-000000000000"
migrations_dir = "${migrationsDir.replaceAll('\\', '/')}"
`);
  const apply = spawnSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'maharani', '--local', '--config', config], {
    cwd: workDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  if (apply.status !== 0) {
    rmSync(workDir, { recursive: true, force: true });
    throw new Error(`Reference build failed:\n${apply.stderr || apply.stdout}`);
  }
  const result = snapshotOf(workDir, config);
  rmSync(workDir, { recursive: true, force: true });
  return result;
}

function snapshotOf(cwd, config) {
  const query = (sql) => {
    const run = spawnSync('npx', ['wrangler', 'd1', 'execute', 'maharani', '--local', '--config', config, '--command', sql, '--json'], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (run.status !== 0) throw new Error(run.stderr || run.stdout);
    return JSON.parse(run.stdout.slice(run.stdout.indexOf('[')))[0]?.results ?? [];
  };
  const tables = {};
  const indexes = {};
  for (const row of query("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name")) {
    if (row.name === 'd1_migrations') continue;
    if (row.type === 'table' || row.type === 'view') {
      // Wrangler JSON-serialises PRAGMA output by column *type*, so `name` and
      // `type` can collide in the payload. Keep the whole row and read the
      // identifier defensively in scanColumns().
      tables[row.name] = query(`PRAGMA table_info(${JSON.stringify(row.name)})`);
    } else if (row.type === 'index') {
      indexes[row.name] = row.tbl_name;
    }
  }
  return { tables, indexes, migrations: query('SELECT name FROM d1_migrations ORDER BY id').map((row) => row.name) };
}

let reference = null;
try {
  // Allow reuse of a previously built reference to keep checks fast.
  const cacheFlag = args.indexOf('--reference');
  if (cacheFlag >= 0) {
    reference = JSON.parse(readFileSync(resolve(args[cacheFlag + 1]), 'utf8'));
    console.log(`Loaded cached reference (${Object.keys(reference.tables).length} tables).`);
  } else {
    console.log(`Building reference schema from ${files.length} migration files…`);
  }
  if (!reference) reference = files.length > 0 ? buildReference() : { tables: {}, indexes: {}, migrations: [] };
  if (args.includes('--write-reference')) {
    const target = resolve(args[args.indexOf('--write-reference') + 1]);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, `${JSON.stringify(reference, null, 2)}\n`);
    console.log(`Wrote reference to ${target}`);
  }
  console.log(`Reference: ${Object.keys(reference.tables).length} tables, ${Object.keys(reference.indexes).length} indexes.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(2);
}

if (buildOnly) process.exit(0);
if (!snapshotPath) {
  console.error('Pass --snapshot <file> produced by d1-schema-snapshot.mjs (or --build-reference).');
  process.exit(2);
}

const snapshot = JSON.parse(readFileSync(resolve(snapshotPath), 'utf8'));
// Normalise either snapshot shape into the list-of-column-objects form.
snapshot.tables = Object.fromEntries(Object.entries(snapshot.tables ?? {}).map(([name, entry]) => [
  name,
  Array.isArray(entry) ? entry : Array.isArray(entry.columns)
    ? entry.columns.map((column) => ({ name: typeof column === 'string' ? column.split(':')[0] : String(column.name ?? '') }))
    : Object.keys(entry.columns ?? {}).map((column) => ({ name: column })),
]));
const problems = [];
const notes = [];

const liveTables = new Set(Object.keys(snapshot.tables ?? {}));
const refTables = new Set(Object.keys(reference.tables));

for (const name of refTables) {
  if (!liveTables.has(name)) { problems.push(`missing table: ${name}`); continue; }
  const liveColumns = new Set(scanColumns(snapshot, name));
  const refColumns = new Set(scanColumns(reference, name));
  for (const column of refColumns) {
    if (!liveColumns.has(column)) problems.push(`missing column: ${name}.${column}`);
  }
  for (const column of liveColumns) {
    if (!refColumns.has(column)) notes.push(`extra column (not in repo migrations): ${name}.${column}`);
  }
}
for (const name of liveTables) {
  if (!refTables.has(name)) notes.push(`extra table (not in repo migrations): ${name}`);
}

// FTS5 shadow tables are created by SQLite itself, not by the migration text.
const isShadow = (name) => /^product_search_/u.test(name);
const missingTables = problems.filter((entry) => entry.startsWith('missing table')).map((entry) => entry.replace('missing table: ', ''));
const shadowMissing = missingTables.filter(isShadow);

console.log('');
console.log(`Live snapshot: ${liveTables.size} tables, ${Object.keys(snapshot.indexes ?? {}).length} indexes.`);
console.log(`History recorded live: ${(snapshot.migrations ?? []).join(', ') || '(none)'}`);
console.log(`History in repo:       ${reference.migrations.join(', ')}`);

if (shadowMissing.length > 0) {
  // FTS5 virtual tables create shadow tables automatically on first use; if the
  // live DB has `product_search` the shadows appear with it.
  if (liveTables.has('product_search')) notes.push('FTS5 shadow tables differ (harmless if product_search exists)');
}

if (problems.length > 0) {
  console.log('\nDRIFT — the live schema is NOT in sync with the repository migrations:');
  for (const problem of problems) console.log(`  ✗ ${problem}`);
} else {
  console.log('\nNo blocking drift: every table and column created by the repo migrations exists live.');
}

if (notes.length > 0) {
  console.log('\nNotes (non-blocking):');
  for (const note of notes) console.log(`  • ${note}`);
}

const missingHistory = reference.migrations.filter((name) => !(snapshot.migrations ?? []).includes(name));
if (missingHistory.length > 0) {
  console.log('\nMigration history gap (history rows only — no DDL needed if there is no drift above):');
  for (const name of missingHistory) console.log(`  • ${name}`);
  console.log('\nTo make `wrangler d1 migrations apply` a no-op, ONLY after the drift check above is clean, run:');
  console.log(`  npx wrangler d1 execute maharani --remote --config apps/api/wrangler.toml --command "<see scripts/baseline-migrations.mjs>"`);
} else {
  console.log('\nMigration history is complete — `wrangler d1 migrations apply` would apply nothing.');
}

process.exit(problems.length > 0 ? 1 : 0);

/** Column names for a table, tolerating both snapshot shapes. */
function scanColumns(snap, name) {
  const entry = snap.tables?.[name];
  if (!entry) return [];
  const list = Array.isArray(entry) ? entry : entry.columns;
  if (Array.isArray(list)) {
    return list.map((column) => {
      if (typeof column === 'string') return column.split(':')[0];
      if (Array.isArray(column)) return String(column[0]);
      return String(column.name ?? column.cid ?? '');
    }).filter(Boolean);
  }
  return Object.keys(list ?? {});
}
