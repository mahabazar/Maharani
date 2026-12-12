#!/usr/bin/env node
/**
 * Record migration history for database objects that already exist.
 *
 * Use case: the live D1 database was created before this repo's migration
 * runner existed, so every table is present but `d1_migrations` is empty.
 * Running `wrangler d1 migrations apply` in that state would replay
 * `CREATE TABLE`/`ALTER TABLE` statements and fail (or worse). This script
 * writes ONLY history rows, and only after proving the schema already matches.
 *
 * Safety contract:
 *   • Never issues DDL or touches business data — inserts into d1_migrations only.
 *   • Requires a clean reconciliation run (no drift) as a precondition.
 *   • Requires an explicit --confirm plus a recent backup path.
 *   • Dry-run by default; prints the exact SQL and exits.
 *
 *   node scripts/baseline-migrations.mjs --snapshot .recon/remote.json --backup backups/maharani-2026-12-07.sql
 *   node scripts/baseline-migrations.mjs --snapshot .recon/remote.json --backup … --confirm
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};

const snapshotPath = flag('--snapshot');
const backupPath = flag('--backup');
const confirm = args.includes('--confirm');

if (!snapshotPath) {
  console.error('Usage: node scripts/baseline-migrations.mjs --snapshot .recon/remote.json --backup <dump.sql> [--confirm]');
  process.exit(2);
}

// 1. Precondition: reconciliation must be clean.
const reconcile = spawnSync('node', ['scripts/d1-reconcile.mjs', '--reference', '.recon/reference.json', '--snapshot', snapshotPath], { encoding: 'utf8' });
process.stdout.write(reconcile.stdout ?? '');
if (reconcile.status !== 0) {
  console.error('\nRefusing to baseline: the schema does not match the repository migrations.');
  console.error('Fix the drift with an additive migration first — never by replaying 0001–0003.');
  process.exit(1);
}

// 2. Precondition: a backup file must exist and be non-trivial.
if (!backupPath || !existsSync(resolve(backupPath))) {
  console.error(`\nRefusing to baseline: backup file not found (${backupPath ?? 'none given'}).`);
  console.error('Export first:  npx wrangler d1 export maharani --remote --config apps/api/wrangler.toml --output <path>');
  process.exit(1);
}
const backupSize = readFileSync(resolve(backupPath)).byteLength;
if (backupSize < 1024) {
  console.error(`\nRefusing to baseline: backup at ${backupPath} is only ${backupSize} bytes. Export again.`);
  process.exit(1);
}

// 3. Work out which history rows are missing.
const snapshot = JSON.parse(readFileSync(resolve(snapshotPath), 'utf8'));
const repoMigrations = readdirSync(resolve('migrations')).filter((name) => name.endsWith('.sql')).sort();
const applied = new Set(snapshot.migrations ?? []);
const missing = repoMigrations.filter((name) => !applied.has(name));

if (missing.length === 0) {
  console.log('\nNothing to do: migration history already lists every repo migration.');
  process.exit(0);
}

// d1_migrations columns: id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, applied_at TIMESTAMP
const values = missing.map((name) => `('${name}', datetime('now'))`).join(', ');
const sql = `INSERT INTO d1_migrations (name, applied_at) VALUES ${values};`;

console.log('\nSchema matches and a backup exists.');
console.log(`Missing history rows (${missing.length}): ${missing.join(', ')}`);
console.log('\nThe ONLY statement this script would run (history rows, no DDL):');
console.log(`  ${sql}`);

if (!confirm) {
  console.log('\nDry run complete. Nothing was written.');
  console.log('Re-run with --confirm once you have verified the output above.');
  process.exit(0);
}

const env = flag('--env') ?? 'remote';
const run = spawnSync('npx', [
  'wrangler', 'd1', 'execute', 'maharani', '--config', 'apps/api/wrangler.toml',
  `--${env}`, '--command', sql, '--json',
], { encoding: 'utf8' });

if (run.status !== 0) {
  console.error(`\nHistory write failed: ${run.stderr || run.stdout}`);
  process.exit(1);
}
console.log('\nHistory recorded. `wrangler d1 migrations apply` is now a no-op for these files.');
console.log('Verify with:  node scripts/d1-schema-snapshot.mjs --remote --out .recon/remote.json');
