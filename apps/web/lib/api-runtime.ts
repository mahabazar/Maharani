/**
 * Server-side wiring between the Next.js app and the API handler.
 *
 * Previously the web tier reached a separate API Worker: locally over HTTP, and
 * in production through a Cloudflare service binding (see the deleted
 * lib/api-origin.ts). On Vercel there is no Worker binding — the API handler
 * (`apps/api/src/index.ts`, unchanged) is simply called in-process.
 *
 * Two transports remain, chosen once per process:
 *   1. `in-process`  – default. Same Node process, no network hop, no cookies to
 *                      rewrite, and the CSRF Origin header arrives intact.
 *   2. `http`        – escape hatch for running the API on its own port during
 *                      local development (MAHARANI_API_ORIGIN).
 *
 * This module is server-only. It reads TURSO_AUTH_TOKEN, so importing it from a
 * client component would leak server config into the browser bundle — Next.js
 * enforces that boundary for `next/headers` consumers, and this file is only
 * imported by route handlers, server components and server actions.
 */
import worker from '../../../apps/api/src/index.ts';
import type { Env } from '../../../apps/api/src/types.ts';
import type { Db } from '../../../packages/shared/src/db.ts';
import { TursoDb } from '../../../packages/shared/src/turso-db.ts';
import { openLocalDatabase } from './local-db.ts';

export type ApiTransport = 'in-process' | 'http';

export interface ApiResolution {
  transport: ApiTransport;
  /** Base URL for the `http` transport; empty for in-process. */
  origin: string;
  /** Human-readable reason, surfaced in health checks and error messages. */
  reason: string;
}

const configuredOrigin = (process.env.MAHARANI_API_ORIGIN ?? '').trim().replace(/\/+$/u, '');

export function resolveApi(): ApiResolution {
  if (configuredOrigin) {
    return { transport: 'http', origin: configuredOrigin, reason: 'MAHARANI_API_ORIGIN is set' };
  }
  return { transport: 'in-process', origin: '', reason: 'in-process API handler' };
}

/* -------------------------------------------------------------------------- */
/* database                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * One connection per process. Vercel reuses a warm function instance across
 * requests, so constructing this lazily and caching it avoids a per-request
 * client and per-request TLS handshake.
 */
let cachedDb: Db | null = null;

export function getDb(): Db {
  if (cachedDb) return cachedDb;

  const url = (process.env.TURSO_DATABASE_URL ?? '').trim();
  const authToken = (process.env.TURSO_AUTH_TOKEN ?? '').trim();

  if (url) {
    if (!authToken) {
      throw new Error('TURSO_DATABASE_URL is set but TURSO_AUTH_TOKEN is missing.');
    }
    cachedDb = new TursoDb({ url, authToken });
    return cachedDb;
  }

  // No Turso URL configured: fall back to a local SQLite file for development
  // only. Guarded so a misconfigured production deploy fails loudly instead of
  // quietly serving an empty database from a container filesystem.
  if (process.env.NODE_ENV === 'production' && process.env.APP_ENV === 'production') {
    throw new Error('TURSO_DATABASE_URL is required in production. Refusing to start with a local database.');
  }
  cachedDb = openLocalDatabase();
  return cachedDb;
}

/** Build the `Env` object the API handler expects. */
export function getEnv(): Env {
  return {
    DB: getDb(),
    // R2 is no longer used; images go to Cloudinary. Kept undefined so the old
    // binding path cannot be reached by accident.
    MEDIA: undefined,
    // Server-only credentials. Read here, passed to the API in-process, and
    // never returned to the browser or serialised into a page.
    CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
    CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
    CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
    APP_ENV: process.env.APP_ENV ?? (process.env.NODE_ENV === 'production' ? 'production' : 'local'),
    APP_ORIGIN: process.env.APP_ORIGIN,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    MAIL_FROM: process.env.MAIL_FROM,
  };
}

/* -------------------------------------------------------------------------- */
/* request dispatch                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Call the API with a path (`/api/...`) and a standard `RequestInit`.
 * Returns a real `Response`, exactly like the old `apiFetch`.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const resolution = resolveApi();

  if (resolution.transport === 'http') {
    return fetch(`${resolution.origin}${path}`, init);
  }

  // Build an absolute Request the handler can parse. The origin is deliberately
  // a placeholder: the handler only uses it for the same-origin (CSRF) check,
  // which prefers the Origin header, and that header is carried over verbatim.
  const url = new URL(path, 'https://maharani.internal');
  const request = new Request(url, init);
  return worker.fetch(request, getEnv());
}

/** Only used by diagnostics. */
export function apiHealth(): ApiResolution {
  return resolveApi();
}
