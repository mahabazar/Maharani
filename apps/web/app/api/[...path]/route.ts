/**
 * Browser-facing proxy from the storefront to the `maharani` API Worker.
 *
 * Why this exists (instead of Next.js `rewrites`):
 *   • In production the API Worker has no public URL — it is reachable only
 *     through the `API` service binding. A rewrite can only target a URL,
 *     so the proxy has to be code that runs inside the web Worker.
 *   • Cookies stay first-party: the browser only ever talks to the site's own
 *     /api/* path, so session cookies are HttpOnly, SameSite=Lax and never
 *     exposed cross-site.
 *
 * Locally, `next.config.ts` still installs an equivalent rewrite, so `next dev`
 * behaves the same without spinning up the adapter. This handler is a no-op
 * there because the rewrite matches first.
 */
import { apiFetch } from '../../../lib/api-origin';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Hop-by-hop headers that must not be forwarded (RFC 9110 §7.6.1). */
const STRIPPED_REQUEST_HEADERS = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade', 'host', 'content-length',
]);

/** The Worker already sets its own cookies/CORS; drop the ones fetch adds. */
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
  // Service bindings drop the browser's Origin; re-attach it so the API's
  // same-origin/CSRF guard sees the real site origin rather than failing closed.
  if (!headers.has('origin')) headers.set('origin', incoming.origin);

  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  let response: Response;
  try {
    response = await apiFetch(target, {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: 'manual',
    });
  } catch {
    return Response.json({ error: 'The shop is temporarily unavailable. Please try again.' }, { status: 503 });
  }

  const outHeaders = new Headers();
  response.headers.forEach((value, key) => {
    if (!STRIPPED_RESPONSE_HEADERS.has(key.toLowerCase())) outHeaders.set(key, value);
  });
  // API responses are per-session and must never be cached by a CDN.
  outHeaders.set('cache-control', 'no-store');

  // 304/204 must not carry a body.
  if (response.status === 204 || response.status === 304) {
    return new Response(null, { status: response.status, headers: outHeaders });
  }
  return new Response(await response.arrayBuffer(), { status: response.status, headers: outHeaders });
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT, proxy as DELETE, proxy as HEAD, proxy as OPTIONS };
