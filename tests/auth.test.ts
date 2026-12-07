import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../apps/api/src/index.ts';
import { hashPassword, verifyPassword } from '../apps/api/src/security/password.ts';
import { createSession, getPrincipal, SESSION_COOKIE, SESSION_TTL_SECONDS } from '../apps/api/src/security/sessions.ts';
import { hasAdminSession } from '../apps/web/lib/admin-access.ts';
import { SqliteD1 } from './support/sqlite-d1.ts';

const ORIGIN = 'https://mart.example.test';

/** Boots an isolated in-memory D1 with the real, ordered migrations applied. */
function makeEnv() {
  const db = SqliteD1.migrated();
  const env = { DB: db as unknown, APP_ENV: 'production', APP_ORIGIN: ORIGIN };
  const request = (path: string, init: RequestInit = {}) =>
    worker.fetch(new Request(`${ORIGIN}${path}`, init), env as never);
  return { db, env, request };
}

const adminId = 'user-admin';
const customerId = 'user-customer';
const adminEmail = 'owner@example.test';
const adminPassword = 'LocalAdmin!Password2026';
const customerPassword = 'LocalCustomer!Pass2026';

let db: SqliteD1;
let env: ReturnType<typeof makeEnv>['env'];
let request: ReturnType<typeof makeEnv>['request'];

test('authentication fixture setup uses the real migration schema', async () => {
  const harness = makeEnv();
  db = harness.db;
  env = harness.env;
  request = harness.request;
  const now = Math.floor(Date.now() / 1000);
  const adminHash = await hashPassword(adminPassword);
  const customerHash = await hashPassword(customerPassword);
  db.exec(`INSERT INTO users (id, email, password_hash, status, created_at, updated_at)
    VALUES ('${adminId}', '${adminEmail}', '${adminHash}', 'active', ${now}, ${now}),
           ('${customerId}', 'shop@example.test', '${customerHash}', 'active', ${now}, ${now})`);
  db.exec(`INSERT INTO admin_users (user_id, role, created_at) VALUES ('${adminId}', 'admin', ${now})`);
  db.exec(`INSERT INTO customers (user_id, business_name, contact_name, phone, created_at, updated_at)
    VALUES ('${customerId}', 'Shop', 'Ramesh', '9876543210', ${now}, ${now})`);
});

test('passwords are stored as salted PBKDF2 hashes, never plaintext', async () => {
  const row = db.get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', adminId);
  assert.ok(row);
  assert.match(row.password_hash, /^pbkdf2-sha256\$600000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/u);
  assert.ok(!row.password_hash.includes(adminPassword));
  assert.equal(await verifyPassword(adminPassword, row.password_hash), true);
  assert.equal(await verifyPassword('wrong-password', row.password_hash), false);
  // Two hashes of the same password must differ (unique salt).
  const second = await hashPassword(adminPassword);
  assert.notEqual(second, row.password_hash);
});

test('login accepts valid credentials and sets a Secure HttpOnly SameSite cookie', async () => {
  const response = await request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'OWNER@example.test', password: adminPassword }),
  });
  assert.equal(response.status, 200);
  const body = await response.json() as { user: { id: string; role: string } };
  assert.equal(body.user.id, adminId);
  assert.equal(body.user.role, 'admin');
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=`));
  assert.match(cookie, /HttpOnly/u);
  assert.match(cookie, /Secure/u);
  assert.match(cookie, /SameSite=Lax/u);
  assert.doesNotMatch(cookie, /Max-Age=0/u);
  // Only a digest is stored.
  const sessions = db.all<{ token_hash: string }>('SELECT token_hash FROM sessions');
  assert.equal(sessions.length, 1);
  assert.ok(!cookie.includes(sessions[0].token_hash));
});

test('login rejects wrong passwords, unknown users and cross-origin attempts', async () => {
  const wrong = await request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: 'not-the-password' }),
  });
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json() as { error: string }).error, 'Email or password is incorrect.');

  const unknown = await request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'nobody@example.test', password: 'whatever-password' }),
  });
  assert.equal(unknown.status, 401);
  assert.equal((await unknown.json() as { error: string }).error, 'Email or password is incorrect.',
    'unknown users and bad passwords must be indistinguishable');

  const crossOrigin = await request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: 'https://attacker.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  assert.equal(crossOrigin.status, 403);
  assert.equal(crossOrigin.headers.get('set-cookie'), null);
});

test('login requires JSON and rejects oversized bodies', async () => {
  const wrongType = await request('/api/auth/login', {
    method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'text/plain' }, body: 'email=a',
  });
  assert.equal(wrongType.status, 415);
  const huge = await request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: 'x'.repeat(5000) }),
  });
  assert.ok([413, 422].includes(huge.status), `expected a rejection, got ${huge.status}`);
});

test('logout revokes the session server-side and clears the cookie', async () => {
  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: adminEmail, password: adminPassword }),
  });
  const tokenCookie = login.headers.get('set-cookie')!.split(';')[0];
  const before = await request('/api/auth/me', { headers: { Cookie: tokenCookie } });
  assert.equal(before.status, 200);

  const logout = await request('/api/auth/logout', {
    method: 'POST', headers: { Origin: ORIGIN, Cookie: tokenCookie },
  });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/u);

  const after = await request('/api/auth/me', { headers: { Cookie: tokenCookie } });
  assert.equal(after.status, 401, 'the old cookie must not work after logout');
});

test('expired and forged sessions are rejected', async () => {
  const expired = await createSession(env as never, adminId, Date.now() - (SESSION_TTL_SECONDS + 10) * 1000);
  const expiredRequest = new Request(`${ORIGIN}/api/auth/me`, { headers: { Cookie: `${SESSION_COOKIE}=${expired}` } });
  assert.equal(await getPrincipal(expiredRequest, env as never), null);

  const forged = await request('/api/auth/me', { headers: { Cookie: `${SESSION_COOKIE}=not-a-real-token` } });
  assert.equal(forged.status, 401);
});

test('a disabled account cannot use an existing session', async () => {
  const token = await createSession(env as never, customerId);
  const cookie = `${SESSION_COOKIE}=${token}`;
  assert.equal((await request('/api/auth/me', { headers: { Cookie: cookie } })).status, 200);
  db.exec(`UPDATE users SET status = 'disabled' WHERE id = '${customerId}'`);
  assert.equal((await request('/api/auth/me', { headers: { Cookie: cookie } })).status, 401);
  db.exec(`UPDATE users SET status = 'active' WHERE id = '${customerId}'`);
});

test('admin APIs deny anonymous and customer sessions; failures leak nothing', async () => {
  const anonymous = await request('/api/admin/dashboard');
  assert.equal(anonymous.status, 401);

  const customerToken = await createSession(env as never, customerId);
  const customer = await request('/api/admin/dashboard', { headers: { Cookie: `${SESSION_COOKIE}=${customerToken}` } });
  assert.equal(customer.status, 403);
  const body = await customer.json() as { error: string };
  assert.doesNotMatch(body.error, /sql|d1|select|table|stack/iu);

  const adminToken = await createSession(env as never, adminId);
  const admin = await request('/api/admin/dashboard', { headers: { Cookie: `${SESSION_COOKIE}=${adminToken}` } });
  assert.equal(admin.status, 200, 'authenticated admin reaches the dashboard');
});

test('there is no public admin registration route', async () => {
  for (const path of ['/api/admin/register', '/api/admin/signup', '/api/auth/admin-register']) {
    const response = await request(path, {
      method: 'POST',
      headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'attacker@example.test', password: 'AttackerPass!2026' }),
    });
    assert.ok(response.status === 404 || response.status === 401 || response.status === 403,
      `${path} must not create admin accounts (got ${response.status})`);
  }
  const admins = db.get<{ count: number }>('SELECT COUNT(*) AS count FROM admin_users');
  assert.equal(admins?.count, 1);
});

test('customer registration never grants an admin role', async () => {
  const response = await request('/api/auth/register', {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'newcustomer@example.test', password: 'NewCustomerPass!2026',
      contactName: 'New Shop', businessName: 'New Traders', phone: '9000000001',
      role: 'admin', isAdmin: true,
    }),
  });
  assert.equal(response.status, 201);
  const created = db.get<{ role: string }>(
    'SELECT role FROM admin_users WHERE user_id = (SELECT id FROM users WHERE email = ?)', 'newcustomer@example.test');
  assert.equal(created, null, 'extra role fields from the client must be ignored');
});

test('server-side admin page authorization fails closed', async () => {
  const unauthorized = await hasAdminSession('', async () => new Response(null, { status: 401 }), ORIGIN);
  assert.equal(unauthorized, false);
  const customer = await hasAdminSession('maharani_session=customer', async () => Response.json({ user: { role: 'customer' } }), ORIGIN);
  assert.equal(customer, false);
  const unavailable = await hasAdminSession('maharani_session=x', async () => { throw new Error('offline'); }, ORIGIN);
  assert.equal(unavailable, false);
  const admin = await hasAdminSession('maharani_session=admin', async () => Response.json({ user: { role: 'admin' } }), ORIGIN);
  assert.equal(admin, true);
});

test('audit log records authentication events without secrets', async () => {
  const rows = db.all<{ action: string; metadata_json: string }>('SELECT action, metadata_json FROM audit_logs');
  assert.ok(rows.some((row) => row.action === 'auth.login'));
  for (const row of rows) {
    assert.doesNotMatch(row.metadata_json, /password|pbkdf2|hash|token/iu);
  }
});

test.after(() => db?.close());
