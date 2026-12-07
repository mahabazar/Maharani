import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID, pbkdf2Sync } from 'node:crypto';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const email = (process.argv[2] ?? '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email) || email.length > 254) {
  console.error('Usage: npm run admin:create-local -- admin@example.com');
  process.exit(2);
}

function wrangler(args) {
  const result = spawnSync('npx', ['wrangler', ...args, '--config', 'apps/api/wrangler.toml'], { cwd: root, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || 'Wrangler command failed');
  return result.stdout;
}

/**
 * Non-interactive password source for automated local setup only.
 * The password is read from an environment variable (never from argv, so it
 * cannot leak into shell history or process listings) and this path is
 * hard-restricted to Wrangler `--local`.
 */
function envPassword() {
  const value = process.env.MAHARANI_LOCAL_ADMIN_PASSWORD ?? '';
  if (!value) return null;
  return value;
}

function hiddenPassword() {
  return new Promise((resolvePassword, reject) => {
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') {
      reject(new Error('Run this command in an interactive terminal so the password can be entered without echo.'));
      return;
    }
    process.stdout.write('New admin password (12–128 characters, input hidden): ');
    let value = '';
    const onData = (chunk) => {
      for (const char of chunk.toString('utf8')) {
        if (char === '\u0003') { cleanup(); process.stdout.write('\n'); reject(new Error('Cancelled.')); return; }
        if (char === '\r' || char === '\n') { cleanup(); process.stdout.write('\n'); resolvePassword(value); return; }
        if (char === '\u007f' || char === '\b') value = value.slice(0, -1);
        else if (char >= ' ' && char <= '~' || char.charCodeAt(0) > 127) value += char;
      }
    };
    const cleanup = () => { process.stdin.off('data', onData); process.stdin.setRawMode(false); process.stdin.pause(); };
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', onData);
  });
}

const sqlQuote = (value) => `'${value.replaceAll("'", "''")}'`;
let tempDir;
try {
  // All commands explicitly use --local. This script has no remote mode.
  const output = wrangler(['d1', 'execute', 'maharani', '--local', '--command', 'SELECT COUNT(*) AS count FROM admin_users', '--json']);
  const jsonStart = output.indexOf('[');
  const parsed = JSON.parse(output.slice(jsonStart));
  const adminCount = Number(parsed?.[0]?.results?.[0]?.count);
  if (!Number.isFinite(adminCount)) throw new Error('Could not verify local D1 admin state; apply migrations first.');
  if (adminCount > 0) throw new Error('A local admin already exists. Use an authenticated admin-management flow instead.');

  let password = envPassword();
  if (password === null) password = await hiddenPassword();
  if (password.length < 12 || password.length > 128) throw new Error('Password must be 12–128 characters.');
  const salt = randomBytes(16);
  const digest = pbkdf2Sync(password, salt, 600_000, 32, 'sha256');
  password = '';
  const b64url = (value) => value.toString('base64url');
  const hash = `pbkdf2-sha256$600000$${b64url(salt)}$${b64url(digest)}`;
  const id = randomUUID();
  const now = Date.now();
  const statements = `INSERT INTO users (id,email,password_hash,status,created_at,updated_at) VALUES (${sqlQuote(id)},${sqlQuote(email)},${sqlQuote(hash)},'active',${now},${now});\nINSERT INTO admin_users (user_id,role,created_at) VALUES (${sqlQuote(id)},'admin',${now});\n`;
  tempDir = mkdtempSync(join(tmpdir(), 'maharani-admin-'));
  const sqlFile = join(tempDir, 'bootstrap.sql');
  writeFileSync(sqlFile, statements, { mode: 0o600, flag: 'wx' });
  wrangler(['d1', 'execute', 'maharani', '--local', '--file', sqlFile]);
  console.log(`Created initial local administrator for ${email}. No password was written to the repository.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Could not create local administrator.');
  process.exitCode = 1;
} finally {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
}
