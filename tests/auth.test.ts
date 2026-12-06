import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../apps/api/src/index.ts';
import { hashPassword } from '../apps/api/src/security/password.ts';
import { createSession, getPrincipal, SESSION_COOKIE, SESSION_TTL_SECONDS } from '../apps/api/src/security/sessions.ts';
import { hasAdminSession } from '../apps/web/lib/admin-access.ts';

interface User { id: string; email: string; password_hash: string; status: string; role: 'admin' | 'customer' }
interface Session { id: string; token_hash: string; user_id: string; created_at: number; expires_at: number; last_seen_at: number }

class MemoryD1 {
  users = new Map<string, User>();
  sessions = new Map<string, Session>();
  attempts = new Map<string, { count: number; started: number }>();

  prepare(sql: string) {
    let values: unknown[] = [];
    const statement = {
      bind: (...bound: unknown[]) => { values = bound; return statement; },
      first: async <T>() => this.first<T>(sql, values),
      run: async () => this.run(sql, values),
    };
    return statement;
  }

  private async first<T>(sql: string, values: unknown[]): Promise<T | null> {
    if (sql.includes('FROM auth_attempts WHERE key_hash')) {
      const bucket = this.attempts.get(String(values[0]));
      return (bucket ? { attempts: bucket.count } : null) as T | null;
    }
    if (sql.includes('SELECT u.id, u.password_hash')) {
      const email = String(values[0]).toLowerCase();
      const user = [...this.users.values()].find((candidate) => candidate.email.toLowerCase() === email && candidate.status === 'active');
      return (user ? { id: user.id, password_hash: user.password_hash, is_admin: user.role === 'admin' ? 1 : 0 } : null) as T | null;
    }
    if (sql.includes('FROM sessions s JOIN users u')) {
      const [tokenHash, now] = values as [string, number];
      const session = [...this.sessions.values()].find((candidate) => candidate.token_hash === tokenHash && candidate.expires_at > now);
      const user = session ? this.users.get(session.user_id) : undefined;
      if (!session || !user || user.status !== 'active') return null;
      return { session_id: session.id, expires_at: session.expires_at, id: user.id, email: user.email, admin_role: user.role === 'admin' ? 'admin' : null, is_customer: user.role === 'customer' ? 1 : 0 } as T;
    }
    return null;
  }

  private async run(sql: string, values: unknown[]) {
    if (sql.includes('INSERT INTO auth_attempts')) {
      const [key, now] = values as [string, number, number, number, number];
      const current = this.attempts.get(key);
      this.attempts.set(key, !current || current.started <= Number(values[3]) ? { count: 1, started: now } : { count: current.count + 1, started: current.started });
    } else if (sql.includes('INSERT INTO sessions')) {
      const [id, token_hash, user_id, created_at, expires_at, last_seen_at] = values as [string, string, string, number, number, number];
      this.sessions.set(id, { id, token_hash, user_id, created_at, expires_at, last_seen_at });
    } else if (sql.includes('DELETE FROM sessions')) {
      const hash = String(values[0]);
      for (const [id, session] of this.sessions) if (session.token_hash === hash) this.sessions.delete(id);
    } else if (sql.includes('DELETE FROM auth_attempts')) {
      this.attempts.delete(String(values[0]));
    }
    return { success: true };
  }
}

const now = Date.now();
const fixture = { id: 'user-a', email: 'owner@example.test', password_hash: '', status: 'active', role: 'admin' as const };
const customerFixture = { id: 'user-c', email: 'shop@example.test', password_hash: '', status: 'active', role: 'customer' as const };
const makeEnv = (db: MemoryD1) => ({ DB: db as unknown as D1Database, APP_ENV: 'local', APP_ORIGIN: 'https://mart.example.test' });
const makeRequest = (path: string, init: RequestInit = {}) => new Request(`https://mart.example.test${path}`, init);

let adminHash: string;
let customerHash: string;
let db: MemoryD1;
let env: ReturnType<typeof makeEnv>;

test('authentication fixture setup', async () => {
  adminHash = await hashPassword('LocalAdmin!Password2026');
  customerHash = await hashPassword('LocalCustomer!Pass2026');
  db = new MemoryD1();
  db.users.set(fixture.id, { ...fixture, password_hash: adminHash });
  db.users.set(customerFixture.id, { ...customerFixture, password_hash: customerHash });
  env = makeEnv(db);
});

test('login accepts valid email/password and sets secure HttpOnly SameSite cookie', async () => {
  const response = await worker.fetch(makeRequest('/api/auth/login', {
    method: 'POST', headers: { Origin: env.APP_ORIGIN!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'OWNER@example.test', password: 'LocalAdmin!Password2026' }),
  }), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { user: { id: fixture.id, role: 'admin' } });
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=`));
  assert.match(cookie, /HttpOnly/u);
  assert.match(cookie, /Secure/u);
  assert.match(cookie, /SameSite=Lax/u);
  assert.equal(db.sessions.size, 1);
});

test('login rejects wrong passwords and rejects cross-origin attempts', async () => {
  const wrong = await worker.fetch(makeRequest('/api/auth/login', {
    method: 'POST', headers: { Origin: env.APP_ORIGIN!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: fixture.email, password: 'not-the-password' }),
  }), env);
  assert.equal(wrong.status, 401);
  assert.equal((await wrong.json() as { error: string }).error, 'Email or password is incorrect');
  const crossOrigin = await worker.fetch(makeRequest('/api/auth/login', {
    method: 'POST', headers: { Origin: 'https://attacker.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: fixture.email, password: 'LocalAdmin!Password2026' }),
  }), env);
  assert.equal(crossOrigin.status, 403);
});

test('logout revokes session and clears cookie', async () => {
  const login = await worker.fetch(makeRequest('/api/auth/login', {
    method: 'POST', headers: { Origin: env.APP_ORIGIN!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: fixture.email, password: 'LocalAdmin!Password2026' }),
  }), env);
  const tokenCookie = login.headers.get('set-cookie')!.split(';')[0];
  const logout = await worker.fetch(makeRequest('/api/auth/logout', {
    method: 'POST', headers: { Origin: env.APP_ORIGIN!, Cookie: tokenCookie },
  }), env);
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get('set-cookie') ?? '', /Max-Age=0/u);
  const session = await worker.fetch(makeRequest('/api/auth/me', { headers: { Cookie: tokenCookie } }), env);
  assert.equal(session.status, 401);
});

test('expired session is not accepted', async () => {
  const token = await createSession(env, fixture.id, now - (SESSION_TTL_SECONDS + 10) * 1000);
  const request = makeRequest('/api/auth/me', { headers: { Cookie: `${SESSION_COOKIE}=${token}` } });
  assert.equal(await getPrincipal(request, env, now), null);
});

test('admin APIs deny anonymous and customer sessions but permit admin role to reach route', async () => {
  const anonymous = await worker.fetch(makeRequest('/api/admin/products'), env);
  assert.equal(anonymous.status, 401);

  const customerToken = await createSession(env, customerFixture.id);
  const customer = await worker.fetch(makeRequest('/api/admin/products', { headers: { Cookie: `${SESSION_COOKIE}=${customerToken}` } }), env);
  assert.equal(customer.status, 403);

  const adminToken = await createSession(env, fixture.id);
  const admin = await worker.fetch(makeRequest('/api/admin/products', { headers: { Cookie: `${SESSION_COOKIE}=${adminToken}` } }), env);
  assert.equal(admin.status, 501, 'authenticated admin passes authorization; endpoint remains unimplemented in this phase');
});

test('server-side admin page authorization fails closed for unauthenticated, customer, and unavailable API', async () => {
  const unauthorized = await hasAdminSession('', async () => new Response(null, { status: 401 }), 'https://mart.example.test');
  assert.equal(unauthorized, false);
  const customer = await hasAdminSession('maharani_session=customer', async () => Response.json({ user: { role: 'customer' } }), 'https://mart.example.test');
  assert.equal(customer, false);
  const unavailable = await hasAdminSession('maharani_session=x', async () => { throw new Error('offline'); }, 'https://mart.example.test');
  assert.equal(unavailable, false);
  const admin = await hasAdminSession('maharani_session=admin', async () => Response.json({ user: { role: 'admin' } }), 'https://mart.example.test');
  assert.equal(admin, true);
});
