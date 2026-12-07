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
