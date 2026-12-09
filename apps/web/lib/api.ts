import { cookies } from 'next/headers';
import { apiFetch, resolveApi } from './api-runtime';

/**
 * Server-only API client.
 *
 * All catalogue/account reads happen during server rendering, so the browser
 * never needs to know how the web tier reaches the API. On Vercel the API
 * handler runs in this same process (see lib/api-runtime.ts); setting
 * MAHARANI_API_ORIGIN switches to an out-of-process HTTP call for development.
 */
export { resolveApi } from './api-runtime';

/** Base URL when running the API over HTTP; empty for the in-process handler. */
export const apiOrigin = resolveApi().origin;

export class ApiUnavailableError extends Error {
  constructor(path: string, cause?: unknown) {
    super(`Maharani API unavailable for ${path}`);
    this.name = 'ApiUnavailableError';
    if (cause instanceof Error) this.cause = cause;
  }
}

export interface ServerUser {
  id: string;
  email: string;
  role: 'admin' | 'customer';
  adminRole?: string | null;
  profile?: { business_name: string | null; contact_name: string; phone: string | null } | null;
}

async function cookieHeader(): Promise<string> {
  try {
    return (await cookies()).toString();
  } catch {
    return '';
  }
}

/**
 * GET from the Worker during SSR. Returns `null` on a non-2xx response so pages
 * can render genuine empty states, and throws only when the API is unreachable.
 */
export async function apiGet<T>(path: string, options: { auth?: boolean; revalidate?: number } = {}): Promise<T | null> {
  const headers: Record<string, string> = {};
  if (options.auth !== false) {
    const cookie = await cookieHeader();
    if (cookie) headers.cookie = cookie;
  }
  let response: Response;
  try {
    response = await apiFetch(path, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
  } catch (error) {
    throw new ApiUnavailableError(path, error);
  }
  if (!response.ok) return null;
  return await response.json() as T;
}

/** Soft variant: never throws, returns null when the API is down. */
export async function apiGetSafe<T>(path: string, options: { auth?: boolean } = {}): Promise<T | null> {
  try {
    return await apiGet<T>(path, options);
  } catch {
    return null;
  }
}

export async function getCurrentUser(): Promise<ServerUser | null> {
  const data = await apiGetSafe<{ user: ServerUser }>('/api/auth/me');
  return data?.user ?? null;
}

/** Forwarded Cookie header value for server actions. */
export async function currentCookieHeader(): Promise<string> {
  return cookieHeader();
}

export interface CartSummary {
  itemCount: number;
  totalPaise: number;
}

/** Lightweight badge data for the header. Never blocks rendering. */
export async function getCartSummary(): Promise<CartSummary> {
  const data = await apiGetSafe<{ itemCount: number; totalPaise: number }>('/api/customer/cart');
  return { itemCount: data?.itemCount ?? 0, totalPaise: data?.totalPaise ?? 0 };
}

export function isApiUnavailable(error: unknown): boolean {
  return error instanceof ApiUnavailableError;
}
