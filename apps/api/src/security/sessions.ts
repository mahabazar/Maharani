import type { Env } from '../types.ts';

export const SESSION_COOKIE = 'maharani_session';
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const encoder = new TextEncoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

export async function digestToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(token));
  return toBase64Url(new Uint8Array(digest));
}

export function readCookie(request: Request, name: string): string | null {
  const cookieHeader = request.headers.get('Cookie') ?? '';
  for (const pair of cookieHeader.split(';')) {
    const index = pair.indexOf('=');
    if (index > 0 && pair.slice(0, index).trim() === name) {
      try { return decodeURIComponent(pair.slice(index + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

/**
 * `Secure` is applied whenever the deployment is not plain-HTTP local
 * development. The Worker cannot see the browser scheme behind the proxy, so
 * callers pass `env.APP_ENV` and production origins are always HTTPS.
 */
export function sessionCookie(token: string, secure: boolean): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_SECONDS}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function clearedSessionCookie(secure: boolean): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

export function cookieSecurity(env: Env): boolean {
  return (env.APP_ENV ?? 'local') !== 'local';
}

/** Revoke every other session for a user (used after password changes). */
export async function revokeAllSessions(env: Env, userId: string, exceptSessionId?: string): Promise<void> {
  if (exceptSessionId) {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').bind(userId, exceptSessionId).run();
  } else {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  }
}

/** Housekeeping: remove expired sessions. Safe to call opportunistically. */
export async function pruneExpiredSessions(env: Env, now = Date.now()): Promise<void> {
  await env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now).run();
}


export async function createSession(env: Env, userId: string, now = Date.now()): Promise<string> {
  const token = toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
  const tokenHash = await digestToken(token);
  const id = crypto.randomUUID();
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  await env.DB.prepare('INSERT INTO sessions (id, token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, tokenHash, userId, now, expiresAt, now).run();
  return token;
}

export interface Principal {
  id: string;
  email: string;
  role: 'admin' | 'customer';
  adminRole: string | null;
  sessionId: string;
  expiresAt: number;
}

export async function getPrincipal(request: Request, env: Env, now = Date.now()): Promise<Principal | null> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const tokenHash = await digestToken(token);
  const record = await env.DB.prepare(`
    SELECT s.id AS session_id, s.expires_at, u.id, u.email,
      (SELECT a.role FROM admin_users a WHERE a.user_id = u.id) AS admin_role,
      EXISTS(SELECT 1 FROM customers c WHERE c.user_id = u.id) AS is_customer
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'
  `).bind(tokenHash, now).first<{ session_id: string; expires_at: number; id: string; email: string; admin_role: string | null; is_customer: number }>();
  if (!record || (!record.admin_role && !record.is_customer)) return null;
  return {
    id: record.id,
    email: record.email,
    role: record.admin_role ? 'admin' : 'customer',
    adminRole: record.admin_role,
    sessionId: record.session_id,
    expiresAt: record.expires_at,
  };
}

export async function revokeSession(request: Request, env: Env): Promise<void> {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token || token.length > 100) return;
  await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await digestToken(token)).run();
}
