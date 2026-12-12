#!/usr/bin/env node
/**
 * Read-only D1 schema snapshot used for migration reconciliation.
 *
 * Runs `wrangler d1 execute … --json` against a target database and prints a
 * normalised, comparable description of every object. It never writes: the only
 * statement issued is SELECT. Use it on the live database before any migration
 * command so history can be verified instead of replayed.
 *
 *   node scripts/d1-schema-snapshot.mjs --local
 *   node scripts/d1-schema-snapshot.mjs --remote --out .recon/remote.json
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const args = process.argv.slice(2);
const remote = args.includes('--remote');
const local = args.includes('--local');
const outIndex = args.indexOf('--out');
const outPath = outIndex >= 0 ? args[outIndex + 1] : null;
if (remote === local) {
  console.error('Pass exactly one of --local or --remote.');
  process.exit(2);
}

const WRANGLER_ARGS = ['wrangler', 'd1', 'execute', 'maharani', '--config', 'apps/api/wrangler.toml', remote ? '--remote' : '--local'];

/** Run one read-only statement and return its rows. */
function query(sql) {
  const result = spawnSync('npx', [...WRANGLER_ARGS, '--command', sql, '--json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || 'wrangler failed');
  }
  // Wrangler sometimes prints notices before the JSON payload.
  const start = result.stdout.indexOf('[');
  if (start < 0) throw new Error('No JSON payload returned by wrangler.');
  const parsed = JSON.parse(result.stdout.slice(start));
  return parsed[0]?.results ?? [];
}

const plan = {
  environment: remote ? 'remote' : 'local',
  generatedAt: new Date().toISOString(),
  tables: {},
  indexes: {},
  migrations: [],
};

try {
  const objects = query("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name");
  for (const row of objects) {
    if (row.type === 'table' || row.type === 'view') {
      if (row.name === 'd1_migrations') continue;
      const columns = query(`PRAGMA table_info(${JSON.stringify(row.name)})`);
      plan.tables[row.name] = {
        type: row.type,
        sql: row.sql,
        columns: columns.map((column) => `${column.name}:${column.type || 'ANY'}${column.notnull ? ' NOT NULL' : ''}${column.dflt_value !== null ? ` DEFAULT ${column.dflt_value}` : ''}`),
      };
    } else if (row.type === 'index') {
      plan.indexes[row.name] = { table: row.tbl_name, sql: row.sql, unique: !!row.sql && /CREATE UNIQUE/u.test(row.sql) };
    }
  }

  const history = query('SELECT name, applied_at FROM d1_migrations ORDER BY id');
  plan.migrations = history.map((row) => row.name);
  plan.migrationTimestamps = history.map((row) => ({ name: row.name, appliedAt: row.applied_at }));
} catch (error) {
  console.error(`Snapshot failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
}

const payload = `${JSON.stringify(plan, null, 2)}\n`;
if (outPath) {
  const absolute = resolve(outPath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, payload);
  console.log(`Wrote ${absolute}`);
} else {
  process.stdout.write(payload);
}
console.log(`\n${plan.environment}: ${Object.keys(plan.tables).length} tables/views, ${Object.keys(plan.indexes).length} indexes, ${plan.migrations.length} applied migrations`);
