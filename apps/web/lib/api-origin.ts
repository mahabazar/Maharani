/**
 * Resolves how the web tier reaches the `maharani` API Worker.
 *
 * Three modes, decided once per process:
 *
 *  1. `binding`   – production on Cloudflare. Requests go through the
 *                   `API` service binding (`services` in wrangler.jsonc), so the
 *                   API Worker has no public URL and traffic never leaves
 *                   Cloudflare's network.
 *  2. `http`      – local development and tests. Talks to `MAHARANI_API_ORIGIN`
 *                   (default http://127.0.0.1:8787).
 *  3. `misconfigured` – production build without a usable transport. API calls
 *                   fail closed with a clear error instead of silently pointing
 *                   at localhost.
 *
 * There is deliberately NO `http://127.0.0.1` fallback outside development:
 * a production bundle must never be able to call a developer machine.
 */
import { getCloudflareContext } from '@opennextjs/cloudflare';

export type ApiTransport = 'binding' | 'http';

export interface ApiResolution {
  transport: ApiTransport;
  /** Base URL for `http` transport; empty for the binding. */
  origin: string;
  /** Human-readable reason, surfaced in error messages and health checks. */
  reason: string;
}

interface ApiServiceBinding {
  fetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

const isProduction = process.env.NODE_ENV === 'production';
const configuredOrigin = (process.env.MAHARANI_API_ORIGIN ?? '').trim().replace(/\/+$/u, '');

/** Local development default. Never used when NODE_ENV === 'production'. */
const DEVELOPMENT_ORIGIN = 'http://127.0.0.1:8787';

/** Read the service binding without pulling in the whole CloudflareContext type. */
function serviceBinding(): ApiServiceBinding | null {
  try {
    const env = getCloudflareContext({ async: false }).env as unknown as { API?: ApiServiceBinding };
    const binding = env.API;
    return binding && typeof binding.fetch === 'function' ? binding : null;
  } catch {
    // Thrown during `next build`, in tests, or when the adapter is not active.
    return null;
  }
}

export function resolveApi(): ApiResolution {
  if (!isProduction) {
    return {
      transport: 'http',
      origin: configuredOrigin || DEVELOPMENT_ORIGIN,
      reason: configuredOrigin ? 'development: MAHARANI_API_ORIGIN' : 'development: local default',
    };
  }

  const binding = serviceBinding();
  if (binding) {
    return { transport: 'binding', origin: '', reason: 'production: API service binding' };
  }

  // Optional escape hatch for a staging deploy that reaches the API over HTTPS
  // (for example a workers.dev hostname). Must be https.
  if (configuredOrigin.startsWith('https://')) {
    return { transport: 'http', origin: configuredOrigin, reason: 'production: HTTPS MAHARANI_API_ORIGIN' };
  }

  return {
    transport: 'http',
    origin: '',
    reason: 'production: no API transport configured (expected the API service binding)',
  };
}

/**
 * Perform a request against the configured API transport.
 * Throws a descriptive error when production has no transport, so pages fail
 * loudly (500 + logged reason) rather than pretending the catalogue is empty.
 */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const resolution = resolveApi();
  if (resolution.transport === 'binding') {
    const binding = serviceBinding();
    if (!binding) throw new Error('API service binding disappeared between checks.');
    return binding.fetch(`https://api.internal${path}`, init);
  }
  if (!resolution.origin) {
    throw new Error(`Maharani API is unreachable: ${resolution.reason}. Bind the "API" service in apps/web/wrangler.jsonc.`);
  }
  return fetch(`${resolution.origin}${path}`, init);
}

/** Base URL used by Next.js `rewrites` for the browser-facing `/api/*` proxy. */
export function proxyTarget(): string {
  if (isProduction) {
    // In production the browser talks to route handlers that use apiFetch();
    // rewrites exist only for local development.
    return '';
  }
  return configuredOrigin || DEVELOPMENT_ORIGIN;
}
