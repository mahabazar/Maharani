import type { Env } from '../types.ts';
import { verifyPassword } from './password.ts';
import { createSession, getPrincipal, revokeSession, sessionCookie, clearedSessionCookie } from './sessions.ts';

const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const DUMMY_HASH = 'pbkdf2-sha256$600000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

const json = (body: unknown, status = 200, headers?: HeadersInit): Response => {
  const output = new Headers(headers);
  output.set('content-type', 'application/json; charset=utf-8');
  output.set('cache-control', 'no-store');
  output.set('x-content-type-options', 'nosniff');
  return new Response(JSON.stringify(body), { status, headers: output });
};

function sameOriginMutation(request: Request, env: Env): boolean {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  let parsed: URL;
  try { parsed = new URL(origin); } catch { return false; }
  const allowed = env.APP_ORIGIN ?? new URL(request.url).origin;
  return parsed.origin === allowed;
}

async function keyDigest(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  let binary = '';
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

async function consumeLoginAttempt(request: Request, env: Env, email: string, now: number): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  const key = await keyDigest(`${email}\u0000${ip}`);
  await env.DB.prepare(`INSERT INTO auth_attempts (key_hash, window_started_at, attempts, updated_at)
    VALUES (?, ?, 1, ?) ON CONFLICT(key_hash) DO UPDATE SET
    attempts = CASE WHEN window_started_at <= ? THEN 1 ELSE attempts + 1 END,
    window_started_at = CASE WHEN window_started_at <= ? THEN excluded.window_started_at ELSE window_started_at END,
    updated_at = excluded.updated_at`)
    .bind(key, now, now, now - WINDOW_MS, now - WINDOW_MS).run();
  const bucket = await env.DB.prepare('SELECT attempts FROM auth_attempts WHERE key_hash = ?').bind(key).first<{ attempts: number }>();
  return (bucket?.attempts ?? MAX_ATTEMPTS + 1) <= MAX_ATTEMPTS;
}

async function login(request: Request, env: Env): Promise<Response> {
  if (!sameOriginMutation(request, env)) return json({ error: 'Request origin rejected' }, 403);
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) return json({ error: 'Expected JSON' }, 415);
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > 4096) return json({ error: 'Request too large' }, 413);

  let body: { email?: unknown; password?: unknown };
  try {
    const text = await request.text();
    if (new TextEncoder().encode(text).byteLength > 4096) return json({ error: 'Request too large' }, 413);
    body = JSON.parse(text) as typeof body;
  } catch { return json({ error: 'Invalid request' }, 400); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_PATTERN.test(email) || email.length > 254 || password.length < 1 || password.length > 128) return json({ error: 'Invalid email or password' }, 400);

  const now = Date.now();
  if (!await consumeLoginAttempt(request, env, email, now)) return json({ error: 'Too many login attempts. Try again later.' }, 429, { 'retry-after': '900' });

  const user = await env.DB.prepare(`SELECT u.id, u.password_hash,
      EXISTS (SELECT 1 FROM admin_users a WHERE a.user_id = u.id) AS is_admin
    FROM users u
    WHERE u.email = ? COLLATE NOCASE AND u.status = 'active'
      AND (EXISTS (SELECT 1 FROM admin_users a WHERE a.user_id = u.id)
        OR EXISTS (SELECT 1 FROM customers c WHERE c.user_id = u.id))`)
    .bind(email).first<{ id: string; password_hash: string; is_admin: number }>();
  const passwordOkay = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !passwordOkay) return json({ error: 'Email or password is incorrect' }, 401);

  const token = await createSession(env, user.id, now);
  await env.DB.prepare('DELETE FROM auth_attempts WHERE key_hash = ?').bind(await keyDigest(`${email}\u0000${request.headers.get('CF-Connecting-IP') ?? 'local'}`)).run();
  return json({ user: { id: user.id, role: user.is_admin ? 'admin' : 'customer' } }, 200, { 'set-cookie': sessionCookie(token, true) });
}

async function logout(request: Request, env: Env): Promise<Response> {
  if (!sameOriginMutation(request, env)) return json({ error: 'Request origin rejected' }, 403);
  await revokeSession(request, env);
  return json({ ok: true }, 200, { 'set-cookie': clearedSessionCookie(true) });
}

export async function handleAuthRequest(request: Request, env: Env, pathname: string): Promise<Response | null> {
  if (pathname === '/api/auth/login' && request.method === 'POST') return login(request, env);
  if (pathname === '/api/auth/logout' && request.method === 'POST') return logout(request, env);
  if (pathname === '/api/auth/me' && request.method === 'GET') {
    const principal = await getPrincipal(request, env);
    if (!principal) return json({ error: 'Unauthenticated' }, 401);
    return json({ user: { id: principal.id, email: principal.email, role: principal.role }, expiresAt: principal.expiresAt });
  }
  return null;
}

export async function requirePrincipal(request: Request, env: Env): Promise<{ principal: Awaited<ReturnType<typeof getPrincipal>>; response?: Response }> {
  const principal = await getPrincipal(request, env);
  if (!principal) return { principal: null, response: json({ error: 'Unauthenticated' }, 401) };
  return { principal };
}

export async function requireAdmin(request: Request, env: Env): Promise<{ principal: NonNullable<Awaited<ReturnType<typeof getPrincipal>>> | null; response?: Response }> {
  const auth = await requirePrincipal(request, env);
  if (auth.response) return { principal: null, response: auth.response };
  if (auth.principal?.role !== 'admin') return { principal: null, response: json({ error: 'Forbidden' }, 403) };
  return { principal: auth.principal };
}
