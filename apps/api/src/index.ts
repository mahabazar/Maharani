import type { Env } from './types.ts';
import { handleAuthRequest, requireAdmin, requirePrincipal } from './security/auth.ts';

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'same-origin',
  },
});

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/api/health') {
      return json({ status: 'ok', service: 'maharani-mart-api', phase: 'authentication' });
    }

    const authResponse = await handleAuthRequest(request, env, url.pathname);
    if (authResponse) return authResponse;

    if (url.pathname === '/api/customer' || url.pathname.startsWith('/api/customer/')) {
      const auth = await requirePrincipal(request, env);
      if (auth.response) return auth.response;
      if (auth.principal?.role !== 'customer') return json({ error: 'Forbidden' }, 403);
      return json({ error: 'Not implemented' }, 501);
    }

    if (url.pathname === '/api/admin' || url.pathname.startsWith('/api/admin/')) {
      const auth = await requireAdmin(request, env);
      if (auth.response) return auth.response;
      return json({ error: 'Not implemented' }, 501);
    }

    return json({ error: 'Not found' }, 404);
  },
} satisfies ExportedHandler<Env>;
