import type { Env } from '../types.ts';
import { fail, json, readJson, sameOrigin, uuid, nowSeconds, type Schema } from '../http.ts';
import { verifyPassword, hashPassword } from './password.ts';
import {
  createSession,
  getPrincipal,
  revokeSession,
  sessionCookie,
  clearedSessionCookie,
  cookieSecurity,
  type Principal,
} from './sessions.ts';
import { clearRateLimit, consumeRateLimit, DUMMY_HASH } from './rate-limit.ts';
import { loginSchema, registerSchema, changePasswordSchema, profileSchema } from '../../../../packages/shared/src/schemas.ts';
import { writeAuditLog } from '../lib/audit.ts';

const secure = (env: Env) => cookieSecurity(env);

export async function login(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request, env)) return fail('Request origin rejected.', 403);
  const input = await readJson(request, loginSchema as unknown as Schema<{ email: string; password: string }>);
  const limit = await consumeRateLimit(request, env, 'login', input.email, 8);
  if (!limit.allowed) {
    return json({ error: 'Too many sign-in attempts. Try again later.' }, 429, { 'retry-after': String(limit.retryAfterSeconds) });
  }

  const user = await env.DB.prepare(`SELECT u.id, u.password_hash,
      EXISTS (SELECT 1 FROM admin_users a WHERE a.user_id = u.id) AS is_admin
    FROM users u
    WHERE u.email = ? AND u.status = 'active'
      AND (EXISTS (SELECT 1 FROM admin_users a WHERE a.user_id = u.id)
        OR EXISTS (SELECT 1 FROM customers c WHERE c.user_id = u.id))`)
    .bind(input.email)
    .first<{ id: string; password_hash: string; is_admin: number }>();

  const passwordOkay = await verifyPassword(input.password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !passwordOkay) return fail('Email or password is incorrect.', 401);

  await clearRateLimit(request, env, 'login', input.email);
  const token = await createSession(env, user.id, Date.now());
  await writeAuditLog(env, { actorUserId: user.id, action: 'auth.login', entityType: 'user', entityId: user.id });
  return json(
    { user: { id: user.id, email: input.email, role: user.is_admin ? 'admin' : 'customer' } },
    200,
    { 'set-cookie': sessionCookie(token, secure(env)) },
  );
}

export async function register(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request, env)) return fail('Request origin rejected.', 403);
  const input = await readJson(request, registerSchema as unknown as Schema<{
    email: string; password: string; contactName: string; businessName: string; phone: string;
  }>);
  const limit = await consumeRateLimit(request, env, 'register', input.email, 5);
  if (!limit.allowed) return json({ error: 'Too many attempts. Try again later.' }, 429, { 'retry-after': String(limit.retryAfterSeconds) });

  const existing = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(input.email).first<{ id: string }>();
  if (existing) return fail('An account with this email already exists. Please sign in instead.', 409, { email: 'Email already registered.' });

  const hash = await hashPassword(input.password);
  const id = uuid();
  const now = nowSeconds();
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO users (id, email, password_hash, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, input.email, hash, 'active', now, now),
      env.DB.prepare('INSERT INTO customers (user_id, business_name, contact_name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, input.businessName || null, input.contactName, input.phone, now, now),
    ]);
  } catch {
    return fail('Could not create the account. Please try again.', 409, { email: 'Email already registered.' });
  }

  const token = await createSession(env, id, Date.now());
  await writeAuditLog(env, { actorUserId: id, action: 'auth.register', entityType: 'customer', entityId: id });
  return json(
    { user: { id, email: input.email, role: 'customer' } },
    201,
    { 'set-cookie': sessionCookie(token, secure(env)) },
  );
}

export async function logout(request: Request, env: Env): Promise<Response> {
  if (!sameOrigin(request, env)) return fail('Request origin rejected.', 403);
  await revokeSession(request, env);
  return json({ ok: true }, 200, { 'set-cookie': clearedSessionCookie(secure(env)) });
}

export async function me(request: Request, env: Env): Promise<Response> {
  const principal = await getPrincipal(request, env);
  if (!principal) return fail('Unauthenticated.', 401);
  const profile = principal.role === 'customer' ? await loadCustomerProfile(env, principal.id) : null;
  return json({
    user: { id: principal.id, email: principal.email, role: principal.role, adminRole: principal.adminRole, profile },
    expiresAt: principal.expiresAt,
  });
}

export async function loadCustomerProfile(env: Env, userId: string) {
  return env.DB.prepare('SELECT business_name, contact_name, phone FROM customers WHERE user_id = ?')
    .bind(userId)
    .first<{ business_name: string | null; contact_name: string; phone: string | null }>();
}

export async function updateProfile(request: Request, env: Env, principal: Principal): Promise<Response> {
  const input = await readJson(request, profileSchema as unknown as Schema<{ contactName: string; businessName: string; phone: string }>);
  await env.DB.prepare('UPDATE customers SET business_name = ?, contact_name = ?, phone = ?, updated_at = ? WHERE user_id = ?')
    .bind(input.businessName || null, input.contactName, input.phone, nowSeconds(), principal.id).run();
  return json({ ok: true });
}

export async function changePassword(request: Request, env: Env, principal: Principal): Promise<Response> {
  const input = await readJson(request, changePasswordSchema as unknown as Schema<{ currentPassword: string; newPassword: string }>);
  const user = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(principal.id).first<{ password_hash: string }>();
  if (!user) return fail('Account not found.', 404);
  const ok = await verifyPassword(input.currentPassword, user.password_hash);
  if (!ok) return fail('Your current password is incorrect.', 400, { currentPassword: 'Incorrect password.' });
  if (await verifyPassword(input.newPassword, user.password_hash)) {
    return fail('Choose a password different from your current one.', 400, { newPassword: 'Choose a different password.' });
  }
  const hash = await hashPassword(input.newPassword);
  await env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').bind(hash, nowSeconds(), principal.id).run();
  await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').bind(principal.id, principal.sessionId).run();
  await writeAuditLog(env, { actorUserId: principal.id, action: 'auth.password_changed', entityType: 'user', entityId: principal.id });
  return json({ ok: true });
}

/** Admin "enable / disable" account control (soft, reversible). */
export async function setAccountStatus(env: Env, actor: Principal, userId: string, status: 'active' | 'disabled'): Promise<Response> {
  const target = await env.DB.prepare('SELECT id FROM users WHERE id = ?').bind(userId).first<{ id: string }>();
  if (!target) return fail('Account not found.', 404);
  if (target.id === actor.id) return fail('You cannot disable your own account.', 400);
  await env.DB.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').bind(status, nowSeconds(), userId).run();
  if (status === 'disabled') await env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  await writeAuditLog(env, { actorUserId: actor.id, action: `customer.${status}`, entityType: 'user', entityId: userId });
  return json({ ok: true, status });
}

/* ------------------------------- guards --------------------------------- */

export interface GuardResult {
  principal: Principal | null;
  response?: Response;
}

export async function requirePrincipal(request: Request, env: Env): Promise<GuardResult> {
  const principal = await getPrincipal(request, env);
  if (!principal) return { principal: null, response: fail('Please sign in to continue.', 401) };
  return { principal };
}

export async function requireCustomer(request: Request, env: Env): Promise<GuardResult> {
  const auth = await requirePrincipal(request, env);
  if (auth.response) return auth;
  if (auth.principal?.role !== 'customer') {
    return { principal: null, response: fail('This area is for customer accounts.', 403) };
  }
  return auth;
}

export async function requireAdmin(request: Request, env: Env): Promise<GuardResult> {
  const auth = await requirePrincipal(request, env);
  if (auth.response) return auth;
  if (auth.principal?.role !== 'admin') {
    return { principal: null, response: fail('Administrator access required.', 403) };
  }
  return auth;
}

/** Router guard: enforces same-origin on every mutating method. */
export function guardMutation(request: Request, env: Env): Response | null {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null;
  if (!sameOrigin(request, env)) return fail('Request origin rejected.', 403);
  return null;
}
