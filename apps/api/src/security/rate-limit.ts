import type { Env } from '../types.ts';
import { clientIp } from '../http.ts';

const WINDOW_MS = 15 * 60 * 1000;
export const DUMMY_HASH = 'pbkdf2-sha256$600000$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

export async function keyDigest(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)));
  let binary = '';
  for (const byte of digest) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/**
 * D1-backed fixed-window limiter. The stored key is a digest, so no raw email
 * or IP address is persisted. Windows reset automatically once elapsed.
 */
export async function consumeRateLimit(
  request: Request,
  env: Env,
  scope: string,
  identity: string,
  limit: number,
  windowMs = WINDOW_MS,
): Promise<RateLimitResult> {
  const now = Date.now();
  const key = await keyDigest(`${scope}\u0000${identity}\u0000${clientIp(request)}`);
  await env.DB.prepare(`INSERT INTO auth_attempts (key_hash, window_started_at, attempts, updated_at)
    VALUES (?, ?, 1, ?) ON CONFLICT(key_hash) DO UPDATE SET
    attempts = CASE WHEN window_started_at <= ? THEN 1 ELSE attempts + 1 END,
    window_started_at = CASE WHEN window_started_at <= ? THEN excluded.window_started_at ELSE window_started_at END,
    updated_at = excluded.updated_at`)
    .bind(key, now, now, now - windowMs, now - windowMs).run();
  const bucket = await env.DB.prepare('SELECT attempts, window_started_at FROM auth_attempts WHERE key_hash = ?')
    .bind(key)
    .first<{ attempts: number; window_started_at: number }>();
  if (!bucket) return { allowed: true, retryAfterSeconds: 0 };
  const elapsed = now - bucket.window_started_at;
  const retryAfterSeconds = Math.max(0, Math.ceil((windowMs - elapsed) / 1000));
  return { allowed: bucket.attempts <= limit, retryAfterSeconds };
}

export async function clearRateLimit(request: Request, env: Env, scope: string, identity: string): Promise<void> {
  const key = await keyDigest(`${scope}\u0000${identity}\u0000${clientIp(request)}`);
  await env.DB.prepare('DELETE FROM auth_attempts WHERE key_hash = ?').bind(key).run();
}

/** Best-effort cleanup of expired throttle windows. */
export async function pruneRateLimits(env: Env, olderThanMs = 24 * 60 * 60 * 1000): Promise<void> {
  await env.DB.prepare('DELETE FROM auth_attempts WHERE updated_at < ?').bind(Date.now() - olderThanMs).run();
}
