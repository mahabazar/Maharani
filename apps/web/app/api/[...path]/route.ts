/**
 * Mount point for the Maharani API inside Next.js.
 *
 * On Cloudflare this file proxied to a separate API Worker. On Vercel the API
 * handler runs in this same process (see lib/api-runtime.ts), so this route is a
 * thin adapter: it converts a Next.js route handler call into a plain `Request`,
 * hands it to the existing `apps/api` handler, and returns the `Response`.
 *
 * Why the handler is mounted here rather than at `/api/*` in the API app:
 *   • the storefront already calls relative `/api/...` URLs, so every existing
 *     fetch and the whole same-origin CSRF model keep working unchanged;
 *   • cookies stay first-party and HttpOnly, never cross-site.
 *
 * Fixed: this route is deliberately disabled during `next build` prerendering by
 * being `force-dynamic` — it must never run at build time, where TURSO_* secrets
 * may be absent and a database must not be contacted.
 */
import { apiFetch } from '../../../lib/api-runtime';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Hop-by-hop headers that must not be forwarded (RFC 9110 §7.6.1). */
const STRIPPED_REQUEST_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length',
]);

/** `fetch`/undici adds its own framing headers; the response carries its own. */
const STRIPPED_RESPONSE_HEADERS = new Set([
  'content-encoding', 'content-length', 'transfer-encoding', 'connection', 'keep-alive',
]);

async function proxy(request: Request, context: { params: Promise<{ path?: string[] }> }): Promise<Response> {
  const { path } = await context.params;
  const incoming = new URL(request.url);
  const target = `/api/${(path ?? []).map(encodeURIComponent).join('/')}${incoming.search}`;

  const headers = new Headers();
  request.headers.forEach((value, key) => {
    if (!STRIPPED_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  // The API's CSRF guard compares Origin against the request. Behind a proxy the
  // Origin can be dropped, so re-attach it from the incoming request.
  if (!headers.has('origin')) headers.set('origin', incoming.origin);

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let response: Response;
  try {
    response = await apiFetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
    });
  } catch (error) {
    // Never leak database errors or connection strings to the browser.
    console.error('[api] request failed', request.method, target, error instanceof Error ? error.message : 'unknown error');
    return Response.json({ error: 'The shop is temporarily unavailable. Please try again.' }, { status: 503 });
  }

  const outHeaders = new Headers();
  response.headers.forEach((value, key) => {
    if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) outHeaders.set(key, value);
  });
  // API responses are per-session and must never be cached by a CDN.
  outHeaders.set('cache-control', 'no-store');

  if (response.status === 204 || response.status === 304) {
    return new Response(null, { status: response.status, headers: outHeaders });
  }
  return new Response(await response.arrayBuffer(), { status: response.status, headers: outHeaders });
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE, proxy as HEAD, proxy as OPTIONS };
