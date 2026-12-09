#!/usr/bin/env node
/**
 * Turso FTS5 capability probe.
 *
 * Answers one question before anything depends on it: does the target libSQL
 * database support the SQLite FTS5 virtual table that migration 0003 creates for
 * product search?
 *
 * Usage
 *   TURSO_DATABASE_URL=libsql://… TURSO_AUTH_TOKEN=… node scripts/probe-fts5.mjs
 *   node scripts/probe-fts5.mjs --url libsql://… --token …
 *
 * Writes nothing permanent: the probe table is created in `temp`, and dropped
 * explicitly even on success. It never prints the token.
 *
 * Exit codes
 *   0  FTS5 is available      -> keep product_search exactly as written
 *   1  FTS5 is NOT available  -> use the indexed LIKE fallback (see the plan)
 *   2  configuration problem  -> fix the URL/token and re-run
 */
import { TursoDb, TursoError } from '../packages/shared/src/turso-db.ts';

function parseArgs(argv) {
  const args = { url: process.env.TURSO_DATABASE_URL ?? '', token: process.env.TURSO_AUTH_TOKEN ?? '' };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--url') args.url = argv[index + 1] ?? '';
    if (argv[index] === '--token') args.token = argv[index + 1] ?? '';
    if (argv[index] === '--help') args.help = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));

if (args.help) {
  console.log('Usage: TURSO_DATABASE_URL=… TURSO_AUTH_TOKEN=… node scripts/probe-fts5.mjs');
  process.exit(0);
}

if (!args.url) {
  console.error('Missing TURSO_DATABASE_URL. Pass it as an environment variable or with --url.');
  process.exit(2);
}
if (!args.url.startsWith('libsql://') && !args.url.startsWith('https://') && !args.url.startsWith('http://')) {
  console.error('TURSO_DATABASE_URL must start with libsql://, https://, or http:// (local sqld).');
  process.exit(2);
}
if (!args.token) {
  console.error('Missing TURSO_AUTH_TOKEN. Create one with `turso db tokens create <database>` and pass it via the environment.');
  process.exit(2);
}

const host = (() => {
  try {
    return new URL(args.url.replace(/^libsql:\/\//u, 'https://')).host;
  } catch {
    return '(unparseable host)';
  }
})();

console.log(`Probing FTS5 support on ${host} …`);

try {
  const result = await TursoDb.probeFts5({ url: args.url, authToken: args.token });
  console.log(`\n${result.supported ? '✓ FTS5 IS AVAILABLE' : '✗ FTS5 IS NOT AVAILABLE'}`);
  console.log(`  ${result.reason}`);
  if (result.supported) {
    console.log('\n  product_search (migration 0003) can be created as written. No code change needed.');
    process.exit(0);
  }
  console.log('\n  Keep the local SQLite schema unchanged and use the indexed LIKE fallback');
  console.log('  described in docs/migration-plan-turso-vercel.md §2.4.');
  process.exit(1);
} catch (error) {
  if (error instanceof TursoError) {
    console.error(`\nCould not reach the database: ${error.message}`);
    if (error.status === 401 || error.status === 403) {
      console.error('The token was rejected. Create a fresh one with `turso db tokens create <database>`.');
    }
  } else {
    console.error(`\nUnexpected failure: ${error instanceof Error ? error.message : String(error)}`);
  }
  process.exit(2);
}
