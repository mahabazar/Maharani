#!/usr/bin/env node
/**
 * Pre-deploy configuration and security checks.
 *
 * Runs without Cloudflare credentials and fails closed. Every check prints
 * PASS/FAIL plus the reason, and the process exit code is non-zero if anything
 * failed — so it can gate a deploy.
 *
 *   node scripts/verify-production-config.mjs
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

const results = [];
const record = (ok, label, detail = '') => results.push({ ok, label, detail });

/* 1. Production Worker config ------------------------------------------- */
const webConfigPath = 'apps/web/wrangler.jsonc';
if (existsSync(webConfigPath)) {
  const raw = readFileSync(webConfigPath, 'utf8');
  const text = raw.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');
  record(/"name"\s*:\s*"maharani-web"/u.test(text), 'web Worker is named maharani-web');
  record(!text.includes('d1_databases'), 'web Worker has no direct D1 binding');
  record(/"services"[\s\S]*?"binding"\s*:\s*"API"[\s\S]*?"service"\s*:\s*"maharani"/u.test(text), 'web Worker binds the maharani API service');
  record(!/localhost|127\.0\.0\.1/u.test(text), 'no localhost in the web Worker config');
  record(/"compatibility_flags"[\s\S]*?nodejs_compat/u.test(text), 'nodejs_compat enabled for the adapter');
} else {
  record(false, 'apps/web/wrangler.jsonc exists');
}

/* 2. API Worker config is untouched / production-safe -------------------- */
const apiConfig = readFileSync('apps/api/wrangler.toml', 'utf8');
record(/database_name\s*=\s*"maharani"/u.test(apiConfig), 'API Worker targets the existing "maharani" D1 database');
record(/database_id\s*=\s*"[0-9a-f-]{36}"/u.test(apiConfig), 'API Worker keeps the real database id');
record(!/^name\s*=\s*"maharani"\s*$/mu.test(apiConfig), 'API Worker local name is not the production name (deploy would create, not overwrite)');

/* 3. No secrets or credentials in tracked files -------------------------- */
const SECRET_PATTERNS = [
  { label: 'Cloudflare API token', re: /\b[A-Za-z0-9_-]{40}\b/g, skip: true },
  { label: 'Resend key', re: /re_[A-Za-z0-9]{20,}/u },
  { label: 'private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/u },
  { label: 'hardcoded password assignment', re: /(password|secret|token)\s*[:=]\s*['"][^'"\s]{8,}['"]/iu, allow: /(placeholder|example|dummy|test|password!|changeme)/iu },
];

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (['node_modules', '.git', '.next', '.open-next', '.wrangler', '.recon', 'backups', 'dist', '.turbo'].includes(entry)) continue;
    const path = join(dir, entry);
    const info = statSync(path);
    if (info.isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mjs|js|json|jsonc|toml|md|ya?ml)$/u.test(entry)) out.push(path);
  }
  return out;
}

// The checker itself contains the patterns it looks for.
const files = walk('.').filter((path) => !path.includes('tests/') && !path.endsWith('verify-production-config.mjs'));
const leaks = [];
for (const file of files) {
  const text = readFileSync(file, 'utf8');
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.skip) continue;
    pattern.re.lastIndex = 0;
    const match = pattern.re.exec(text);
    if (match && !(pattern.allow && pattern.allow.test(match[0]))) {
      leaks.push(`${relative('.', file)} → ${pattern.label}`);
    }
  }
}
record(leaks.length === 0, 'no secrets committed', leaks.join('; '));

/* 4. Tracked env files ---------------------------------------------------- */
const git = spawnSync('git', ['ls-files'], { encoding: 'utf8' });
const tracked = (git.stdout ?? '').split('\n').filter(Boolean);
record(!tracked.some((file) => /(^|\/)\.env($|\.)(?!example)/u.test(file) || /(^|\/)\.dev\.vars($|\.)(?!example)/u.test(file)), 'no .env / .dev.vars files are tracked');

/* 4b. Secret boundaries -------------------------------------------------- */
const SECRET_ENV = ['TURSO_AUTH_TOKEN', 'CLOUDINARY_API_SECRET', 'CLOUDINARY_API_KEY', 'RESEND_API_KEY'];

// A NEXT_PUBLIC_ prefix inlines a value into the browser bundle. This is the
// one mistake that would leak a credential, so it is checked by name.
for (const name of SECRET_ENV) {
  record(!process.env[`NEXT_PUBLIC_${name}`], `secret ${name} is not browser-exposed (no NEXT_PUBLIC_ prefix)`);
}

// Credentials may only be read by server-side modules.
// Only the modules that *read and use* the credentials may name them; CLI
// scripts and the adapter may reference the variable names in messages.
const ALLOWED_SECRET_FILES = [
  join('apps', 'web', 'lib', 'api-runtime.ts'),
  join('apps', 'api', 'src', 'lib', 'cloudinary.ts'),
  join('apps', 'api', 'src', 'types.ts'),
  join('packages', 'shared', 'src', 'turso-db.ts'),
  join('packages', 'shared', 'src', 'api-app.ts'),
];
const isOperationalScript = (file) => file.startsWith(join('.', 'scripts')) || file.startsWith('scripts');
const secretFiles = walk('.').filter((file) => {
  if (file.includes('tests/') || file.endsWith('.md') || file.endsWith('.env.example')) return false;
  if (isOperationalScript(file)) return false; // local CLI tools never ship to the browser
  if (ALLOWED_SECRET_FILES.some((allowed) => file.endsWith(allowed))) return false;
  return /CLOUDINARY_API_SECRET|CLOUDINARY_API_KEY|TURSO_AUTH_TOKEN/u.test(readFileSync(file, 'utf8'));
});
record(secretFiles.length === 0, 'credentials referenced only in server-only modules', secretFiles.map((file) => relative('.', file)).join(', '));

// 'use client' files must not import the server runtime or the adapters.
const clientLeaks = [];
for (const file of walk('.')) {
  if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue;
  const text = readFileSync(file, 'utf8');
  if (!/^['"]use client['"]/mu.test(text)) continue;
  if (/api-runtime|lib\/cloudinary|turso-db|sqlite-db/u.test(text)) clientLeaks.push(relative('.', file));
}
record(clientLeaks.length === 0, 'no client component imports a server-only module', clientLeaks.join(', '));

// The public env example must never contain a value, only empty placeholders.
if (existsSync('.env.example')) {
  const example = readFileSync('.env.example', 'utf8');
  // Non-secret configuration (APP_ENV=local) is fine; a *credential* with a
  // value in the example file is a leak.
  const CREDENTIAL = /^(TURSO_AUTH_TOKEN|TURSO_DATABASE_URL|CLOUDINARY_[A-Z_]+|RESEND_API_KEY|MAIL_FROM)=/u;
  const filled = example
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => CREDENTIAL.test(line) && !/=$/u.test(line));
  record(filled.length === 0, '.env.example contains no real values', filled.join(' | '));
}

/* 4c. Deploy payload hygiene ---------------------------------------------- */
// The repository root is the Vercel deploy root, so local state must be excluded
// or it is uploaded with every deployment.
if (existsSync('.vercelignore')) {
  const ignore = readFileSync('.vercelignore', 'utf8');
  const missing = ['node_modules/', 'apps/web/.next/', '.data/', '.recon/', 'backups/', '*.sqlite']
    .filter((entry) => !ignore.split('\n').map((line) => line.trim()).includes(entry));
  record(missing.length === 0, '.vercelignore excludes build output, local state and backups', missing.join(', '));
} else {
  record(false, '.vercelignore exists', 'missing');
}

/* 5. Gaya-only delivery + COD-only invariants ---------------------------- */
const orders = readFileSync('apps/api/src/lib/orders.ts', 'utf8');
record(/payment_method,\s*[^)]*VALUES \([\s\S]*?'cod'/u.test(orders) || /'pending', 'cod'/u.test(orders), "orders are written with payment_method 'cod'");
record(/city, district, state[\s\S]*'Gaya', 'Gaya', 'Bihar'/u.test(readFileSync('apps/api/src/routes/customer.ts', 'utf8')) || /'Gaya', 'Gaya', 'Bihar'/u.test(readFileSync('apps/api/src/routes/customer.ts', 'utf8')), 'addresses are fixed to Gaya, Bihar');
record(/isServiceablePincode/u.test(orders), 'checkout requires a serviceable pincode');
const gatewayHits = files.filter((file) => /razorpay|stripe|payu|paytm|instamojo/iu.test(readFileSync(file, 'utf8')));
record(gatewayHits.length === 0, 'no payment gateway code present', gatewayHits.map((file) => relative('.', file)).join(', '));

/* 6. Admin surface is not publicly registrable --------------------------- */
const auth = readFileSync('apps/api/src/security/auth.ts', 'utf8');
record(!/register[\s\S]{0,400}admin_users/u.test(auth) || !/admin/i.test(auth.split('export async function register')[1]?.slice(0, 1200) ?? ''), 'public registration cannot create admins');
record(/requireAdmin/u.test(readFileSync('apps/api/src/index.ts', 'utf8')), 'admin API routes require the admin role');
const robots = readFileSync('apps/web/app/robots.ts', 'utf8');
record(/\/admin/u.test(robots), 'robots.txt disallows /admin');

/* 7. Adapter presence ----------------------------------------------------- */
record(existsSync('apps/web/open-next.config.ts'), 'apps/web/open-next.config.ts present (adapter root = apps/web)');
record(existsSync('apps/web/app/api/[...path]/route.ts'), 'service-binding proxy route present');

/* Report ---------------------------------------------------------------- */
const failed = results.filter((entry) => !entry.ok);
console.log('Production configuration checks\n');
for (const entry of results) {
  console.log(`${entry.ok ? '✓' : '✗'} ${entry.label}${entry.detail && !entry.ok ? `\n    ${entry.detail}` : ''}`);
}
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length > 0) {
  console.error('\nFix the ✗ items above before any deployment.');
  process.exit(1);
}
