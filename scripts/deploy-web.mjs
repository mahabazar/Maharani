#!/usr/bin/env node
/**
 * Guarded deployment entry point for the STOREFRONT Worker (`maharani-web`).
 *
 *   node scripts/deploy-web.mjs                      # build + dry run (no upload)
 *   node scripts/deploy-web.mjs --deploy --approve   # real upload
 *
 * Refusals (all hard errors, no override):
 *   • config name is anything other than "maharani-web"
 *   • config contains a d1_databases binding (the API Worker owns the database)
 *   • production config still points at localhost
 *   • --deploy without --approve
 *
 * The API Worker (`maharani`) is never built or deployed from this script.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const EXPECTED_NAME = 'maharani-web';
const FORBIDDEN_API_NAME = '"maharani"';
const CONFIG = 'apps/web/wrangler.jsonc';

const args = process.argv.slice(2);
const deploy = args.includes('--deploy');
const approve = args.includes('--approve');

function fail(message) {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

const configText = readFileSync(resolve(CONFIG), 'utf8');
// Strip comments so the guard cannot be fooled by documentation text.
const stripped = configText.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/^\s*\/\/.*$/gmu, '');

const nameMatch = /"name"\s*:\s*"([^"]+)"/u.exec(stripped);
if (!nameMatch) fail(`No "name" found in ${CONFIG}.`);
if (nameMatch[1] !== EXPECTED_NAME) {
  fail(`Refusing to deploy: ${CONFIG} names the Worker "${nameMatch[1]}", expected "${EXPECTED_NAME}".\n  This guard exists so the storefront deploy can never overwrite the API Worker.`);
}
if (stripped.includes('d1_databases')) fail('Refusing to deploy: the storefront config must not bind D1 directly.');
if (!stripped.includes('"API"') || !stripped.includes(FORBIDDEN_API_NAME.slice(1, -1))) {
  fail('Refusing to deploy: the "API" service binding to the maharani Worker is missing.');
}
if (/localhost|127\.0\.0\.1/u.test(stripped)) fail('Refusing to deploy: localhost found in the production Worker config.');
if (deploy && !approve) fail('Refusing to deploy without --approve (explicit production approval required).');

/** All wrangler/opennext commands run from apps/web (the adapter's project root). */
const APP_DIR = resolve('apps/web');
const wranglerArgs = ['deploy', '--config', 'wrangler.jsonc'];

function run(command, commandArgs, options = {}) {
  console.log(`\n$ ${command} ${commandArgs.join(' ')}`);
  const result = spawnSync(command, commandArgs, { stdio: 'inherit', ...options });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

console.log('Guards passed: name=maharani-web, no D1 binding, API service binding present, no localhost.');

// 1. Next production build (fails if the app is broken).
run('npx', ['next', 'build'], { cwd: APP_DIR, env: { ...process.env, NODE_ENV: 'production' } });

// 2. Translate the build for Workers.
run('npx', ['opennextjs-cloudflare', 'build'], { cwd: APP_DIR });

if (!existsSync(resolve('apps/web/.open-next/worker.js'))) fail('OpenNext did not produce apps/web/.open-next/worker.js.');

// 3. Always dry-run first so the upload size/limits are visible.
run('npx', ['wrangler', ...wranglerArgs, '--dry-run'], { cwd: APP_DIR });
console.log('\nDry run complete — nothing was uploaded.');

if (!deploy) {
  console.log('Re-run with --deploy --approve to publish maharani-web.');
  process.exit(0);
}

// 4. Real deploy (storefront only).
run('npx', ['wrangler', ...wranglerArgs], { cwd: APP_DIR });
console.log('\nDeployed maharani-web. The maharani API Worker was not touched.');
