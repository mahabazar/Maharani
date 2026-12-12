#!/usr/bin/env node
/**
 * Compare a PASTED schema sample from the Cloudflare dashboard against the
 * repository's expected schema. Runs entirely offline.
 *
 * Use when you cannot (or must not) run wrangler against the live database:
 * run the read-only queries from docs/live-schema-verification.md in the D1
 * Console, paste the rows into a text file, and point this script at it.
 *
 * Accepted input (tables/columns file):
 *   tblline format   →  addresses|id,customer_id,label,…
 *   or a JSON array  →  [{"tbl":"addresses","cols":"id,customer_id,…"}]
 * Accepted input (indexes file): one index name per line, or a JSON array.
 *
 *   node scripts/compare-live-schema.mjs --tables live-tables.txt --indexes live-indexes.txt
 *
 * Exit codes: 0 = matches, 1 = drift, 2 = bad input.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};

const referencePath = flag('--reference') ?? '.recon/reference.json';
if (!existsSync(referencePath)) {
  console.error(`Missing ${referencePath}. Build it once with:\n  node scripts/d1-reconcile.mjs --write-reference .recon/reference.json`);
  process.exit(2);
}
const reference = JSON.parse(readFileSync(referencePath, 'utf8'));

/** Tables created by the repo migrations, excluding SQLite's FTS5 internals. */
const EXPECTED = {};
for (const [table, columns] of Object.entries(reference.tables)) {
  if (table.startsWith('product_search')) continue;
  EXPECTED[table] = columns.map((column) => column.name).filter(Boolean);
}
const EXPECTED_INDEXES = Object.entries(reference.indexes ?? {})
  .map(([name, meta]) => ({ name, table: typeof meta === 'string' ? meta : meta.table }))
  .filter((entry) => !entry.name.startsWith('sqlite_'));

/* ---------------------------- input parsing ---------------------------- */
function readTables(path) {
  const raw = readFileSync(resolve(path), 'utf8').trim();
  if (!raw) return {};
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return Object.fromEntries(list.map((row) => [
      String(row.tbl ?? row.table ?? row.name ?? '').trim(),
      String(row.cols ?? row.columns ?? '').split(',').map((part) => part.trim()).filter(Boolean),
    ]));
  }
  const out = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim().replace(/^\||\|$/gu, '');
    if (!trimmed) continue;
    const [table, cols = ''] = trimmed.split('|');
    if (!table || /^tbl$/iu.test(table.trim())) continue;
    out[table.trim()] = cols.split(',').map((part) => part.trim()).filter(Boolean);
  }
  return out;
}

function readIndexes(path) {
  const raw = readFileSync(resolve(path), 'utf8').trim();
  if (!raw) return [];
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.map((row) => String(row.name ?? row.index ?? row).trim()).filter(Boolean);
  }
  return raw.split(/[\n,]/u).map((part) => part.trim().replace(/^\||\|$/gu, '')).filter(Boolean);
}

/** Optional constraint file: one row per table, `tbl|pk|uniq|fk|nn` or JSON. */
function readConstraints(path) {
  const raw = readFileSync(resolve(path), 'utf8').trim();
  if (!raw) return {};
  if (raw.startsWith('[') || raw.startsWith('{')) {
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return Object.fromEntries(list.map((row) => [String(row.tbl ?? row.table).trim(), {
      pk: Number(row.pk ?? 0), uniq: Number(row.uniq ?? 0), fk: Number(row.fk ?? 0), nn: Number(row.nn ?? 0),
    }]));
  }
  const out = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim().replace(/^\||\|$/gu, '');
    if (!trimmed || /^tbl\|/iu.test(trimmed)) continue;
    const [table, pk, uniq, fk, nn] = trimmed.split('|');
    if (!table) continue;
    out[table.trim()] = { pk: Number(pk) || 0, uniq: Number(uniq) || 0, fk: Number(fk) || 0, nn: Number(nn) || 0 };
  }
  return out;
}

const tablesPath = flag('--tables');
const indexesPath = flag('--indexes');
const constraintsPath = flag('--constraints');
if (!tablesPath) {
  console.error('Usage: node scripts/compare-live-schema.mjs --tables <file> [--indexes <file>]');
  process.exit(2);
}

let live;
try {
  live = readTables(tablesPath);
} catch (error) {
  console.error(`Could not read ${tablesPath}: ${error.message}`);
  process.exit(2);
}
const liveNames = Object.keys(live);
if (liveNames.length === 0) {
  console.error(`No table rows found in ${tablesPath}.`);
  process.exit(2);
}

/* ------------------------------ comparison ----------------------------- */
const missingTables = Object.keys(EXPECTED).filter((name) => !live[name]);
const extraTables = liveNames.filter((name) => !EXPECTED[name]);
const columnProblems = [];
const columnExtras = [];

for (const [table, expectedColumns] of Object.entries(EXPECTED)) {
  if (!live[table]) continue;
  const liveColumns = live[table];
  for (const column of expectedColumns) {
    if (!liveColumns.includes(column)) columnProblems.push(`${table}.${column}`);
  }
  for (const column of liveColumns) {
    if (!expectedColumns.includes(column)) columnExtras.push(`${table}.${column}`);
  }
}

let missingIndexes = [];
let extraIndexes = [];
if (indexesPath) {
  const liveIndexes = readIndexes(indexesPath);
  const liveSet = new Set(liveIndexes);
  missingIndexes = EXPECTED_INDEXES.map((entry) => entry.name).filter((name) => !liveSet.has(name));
  const expectedSet = new Set(EXPECTED_INDEXES.map((entry) => entry.name));
  extraIndexes = liveIndexes.filter((name) => !expectedSet.has(name));
}

let constraintProblems = [];
if (constraintsPath) {
  const liveConstraints = readConstraints(constraintsPath);
  // Expected minimums derived from the reference schema.
  for (const [table, columns] of Object.entries(EXPECTED)) {
    const liveRow = liveConstraints[table];
    if (!liveRow) continue;
    const refColumns = reference.tables[table];
    const refFk = (reference.indexes && reference.foreignKeys?.[table]) ?? null;
    void refFk;
    // Primary key must exist on every table.
    if (liveRow.pk < 1) constraintProblems.push(`${table}: missing primary key`);
    // Not-null counts must not exceed the reference (extra NOT NULL would break inserts).
    const refNotNull = refColumns.filter((column) => column.notnull === 1 && column.pk !== 1).length;
    if (liveRow.nn > refNotNull) {
      constraintProblems.push(`${table}: ${liveRow.nn} NOT NULL columns, repo expects ${refNotNull}`);
    }
    void columns;
  }
}

/* -------------------------------- report ------------------------------- */
console.log(`Expected: ${Object.keys(EXPECTED).length} tables, ${EXPECTED_INDEXES.length} indexes.`);
console.log(`Live:     ${liveNames.length} tables${indexesPath ? `, ${readIndexes(indexesPath).length} indexes` : ''}${constraintsPath ? ', with constraint data' : ''}.`);
console.log('');

const blocking = [];
if (missingTables.length) blocking.push(`missing tables (${missingTables.length}): ${missingTables.join(', ')}`);
if (columnProblems.length) blocking.push(`missing columns (${columnProblems.length}): ${columnProblems.join(', ')}`);
if (missingIndexes.length) blocking.push(`missing indexes (${missingIndexes.length}): ${missingIndexes.join(', ')}`);
if (constraintProblems.length) blocking.push(`constraint problems (${constraintProblems.length}): ${constraintProblems.join('; ')}`);

if (blocking.length === 0) {
  console.log('✅ MATCH — the live schema contains every table, column and index the repo migrations create.');
} else {
  console.log('❌ DRIFT — the live schema is older than the repo migrations:');
  for (const line of blocking) console.log(`  • ${line}`);
}

const notes = [];
if (extraTables.length) notes.push(`extra tables not in repo migrations: ${extraTables.join(', ')}`);
if (columnExtras.length) notes.push(`extra columns not in repo migrations: ${columnExtras.join(', ')}`);
if (extraIndexes.length) notes.push(`extra indexes not in repo migrations: ${extraIndexes.join(', ')}`);

if (notes.length) {
  console.log('\nNotes (not automatically a problem):');
  for (const note of notes) console.log(`  • ${note}`);
}

console.log('\nNothing was modified: this script only read local files.');
if (blocking.length) {
  console.log('Do NOT record migration history yet — the objects must exist first.');
  process.exit(1);
}
process.exit(0);
