#!/usr/bin/env node
/**
 * Create a real administrator account.
 *
 * Local:   node scripts/create-admin.mjs admin@example.com
 * Remote:  node scripts/create-admin.mjs admin@example.com --remote --confirm-production
 *
 * Guarantees:
 *   • The password is typed at a hidden TTY prompt (or, for automation, read
 *     from MAHARANI_ADMIN_PASSWORD). It is never taken from argv, so it cannot
 *     appear in shell history or a process listing.
 *   • Hashing uses the exact same PBKDF2-SHA256 parameters as the Worker
 *     (600,000 iterations, 16-byte salt, 32-byte digest), so verification can
 *     never drift.
 *   • Remote mode refuses to run without --confirm-production, prints the target
 *     database id, and requires the operator to type it back.
 *   • No admin CLI can escalate a customer: it only INSERTs a new admin, it
 *     never modifies an existing user.
 *   • Temporary SQL files are mode 0600 and deleted immediately.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID, pbkdf2Sync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline/promises';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const positional = args.filter((arg) => !arg.startsWith('--'));
const remote = args.includes('--remote');
const confirmed = args.includes('--confirm-production');
const email = (positional[0] ?? '').trim().toLowerCase();

const EXPECTED_DATABASE_ID = 'b8ed8b97-c38d-4cce-be8a-710445fbda73';
const EXPECTED_DATABASE_NAME = 'maharani';

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || email.length > 254) {
  console.error('Usage: node scripts/create-admin.mjs <email> [--remote --confirm-production]');
  process.exit(2);
}

function wrangler(wranglerArgs, options = {}) {
  const result = spawnSync('npx', ['wrangler', ...wranglerArgs, '--config', 'apps/api/wrangler.toml'], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, ...options,
  });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'Wrangler command failed');
  return result.stdout;
}

function hiddenPassword(question) {
  return new Promise((resolvePassword, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
      reject(new Error('Run this in an interactive terminal so the password can be typed without echo.'));
      return;
    }
    process.stdout.write(question);
    let value = '';
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') { cleanup(); process.stdout.write('\n'); reject(new Error('Cancelled.')); return; }
        if (char === '\r' || char === '\n') { cleanup(); process.stdout.write('\n'); resolvePassword(value); return; }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if ((char >= ' ' && char <= '~') || char.charCodeAt(0) > 127) value += char;
      }
    };
    const cleanup = () => { process.stdin.off('data', onData); process.stdin.setRawMode(false); process.stdin.pause(); };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

/** Same parameters as apps/api/src/security/password.ts. */
function hashPassword(password) {
  const salt = randomBytes(16);
  const digest = pbkdf2Sync(password, salt, 600_000, 32, 'sha256');
  return `pbkdf2-sha256$600000$${salt.toString('base64url')}$${digest.toString('base64url')}`;
}

function passwordWeakness(password) {
  if (password.length < 12) return 'Use at least 12 characters.';
  if (password.length > 128) return 'Use at most 128 characters.';
  if (/^(.)\1+$/u.test(password)) return 'Do not repeat a single character.';
  if (/^(password|qwerty|letmein|admin|welcome)/iu.test(password)) return 'Do not start with a common word.';
  const classes = [/[a-z]/u, /[A-Z]/u, /[0-9]/u, /[^A-Za-z0-9]/u].filter((re) => re.test(password)).length;
  if (classes < 3) return 'Mix upper case, lower case, numbers and a symbol.';
  return null;
}

const sqlQuote = (value) => `'${value.replaceAll("'", "''")}'`;

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

let tempDir;
try {
  const mode = remote ? '--remote' : '--local';

  if (remote) {
    if (!confirmed) {
      console.error('\nRefusing to write to the LIVE database without --confirm-production.');
      console.error('This script only inserts an admin user; it never changes existing rows.');
      console.error(`Target: ${EXPECTED_DATABASE_NAME} (${EXPECTED_DATABASE_ID})\n`);
      process.exit(1);
    }
    const typed = await ask(`Type the database id (${EXPECTED_DATABASE_ID}) to confirm the live target: `);
    if (typed !== EXPECTED_DATABASE_ID) {
      console.error('Database id did not match. Nothing was written.');
      process.exit(1);
    }
  }

  // 1. This must be a fresh email — never escalate an existing account.
  const existing = wrangler(['d1', 'execute', EXPECTED_DATABASE_NAME, mode, '--command',
    `SELECT email FROM users WHERE email = ${sqlQuote(email)}`, '--json']);
  const payload = JSON.parse(existing.slice(existing.indexOf('[')));
  if ((payload?.[0]?.results ?? []).length > 0) {
    throw new Error(`${email} already exists. Promote accounts through an authenticated admin flow instead.`);
  }

  // 2. Password from a hidden prompt (or an env var for automation).
  let password = process.env.MAHARANI_ADMIN_PASSWORD ?? null;
  if (password === null) {
    password = await hiddenPassword('New admin password (hidden): ');
    const again = await hiddenPassword('Type it again: ');
    if (password !== again) throw new Error('Passwords did not match.');
  }
  const weakness = passwordWeakness(password);
  if (weakness) throw new Error(weakness);

  // 3. Hash with the Worker's parameters, then forget the plaintext.
  const hash = hashPassword(password);
  password = '';

  const id = randomUUID();
  const now = Date.now();
  const statements = [
    `INSERT INTO users (id,email,password_hash,status,created_at,updated_at) VALUES (${sqlQuote(id)},${sqlQuote(email)},${sqlQuote(hash)},'active',${now},${now});`,
    `INSERT INTO admin_users (user_id,role,created_at) VALUES (${sqlQuote(id)},'admin',${now});`,
    `INSERT INTO audit_logs (id,actor_user_id,action,entity_type,entity_id,metadata_json,created_at) VALUES (${sqlQuote(randomUUID())},${sqlQuote(id)},'admin.bootstrap','user',${sqlQuote(id)},'{"source":"scripts/create-admin.mjs"}',${now});`,
  ].join('\n');

  tempDir = mkdtempSync(join(tmpdir(), 'maharani-admin-'));
  const sqlFile = join(tempDir, 'bootstrap.sql');
  writeFileSync(sqlFile, statements, { mode: 0o600, flag: 'wx' });
  wrangler(['d1', 'execute', EXPECTED_DATABASE_NAME, mode, '--file', sqlFile]);

  console.log(`\n✓ Administrator created: ${email}`);
  console.log(`  Target: ${remote ? 'LIVE database' : 'local emulator'} · role "admin" · ${remote ? 'sign in at /login' : 'sign in against your local dev server'}`);
  console.log('  The password was never stored, logged, or committed.');
} catch (error) {
  console.error(`\n✗ ${error instanceof Error ? error.message : 'Could not create the administrator.'}`);
  process.exitCode = 1;
} finally {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
}
