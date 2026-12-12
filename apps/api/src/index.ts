import type { Env } from './types.ts';
import type { ApiHandler } from '../../../packages/shared/src/api-app.ts';
import { fail, json, HttpError, readJson, readPagination, sameOrigin } from './http.ts';
import { requireAdmin, requireCustomer, requirePrincipal, guardMutation } from './security/auth.ts';
import * as auth from './security/auth.ts';
import { listBrands, listCategories, listProductCards, productDetail, searchSuggestions, storefrontSummary } from './routes/catalog.ts';
import { registerCustomerRoutes } from './routes/customer.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import { serveMedia } from './routes/media.ts';
import { parseSettings } from './lib/settings.ts';
import { getProductById, toProductCard } from './lib/catalog.ts';
import type { Schema } from './http.ts';

/** Read a validated body, translating validation failures into a 422 response. */
async function body<T>(request: Request, schema: Schema<T>): Promise<T> {
  return readJson(request, schema);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/u, '') || '/';
    const method = request.method.toUpperCase();

    try {
      if (method === 'OPTIONS') return new Response(null, { status: 204, headers: { allow: 'GET, POST, PATCH, DELETE, OPTIONS' } });

      // ---- health -------------------------------------------------------
      if (path === '/api/health' && method === 'GET') {
        return json({ status: 'ok', service: 'maharani-mart-api', phase: 'storefront' });
      }

      // ---- auth ---------------------------------------------------------
      if (path === '/api/auth/login' && method === 'POST') return await auth.login(request, env);
      if (path === '/api/auth/register' && method === 'POST') return await auth.register(request, env);
      if (path === '/api/auth/logout' && method === 'POST') return await auth.logout(request, env);
      if (path === '/api/auth/me' && method === 'GET') return await auth.me(request, env);

      // ---- public catalog ----------------------------------------------
      if (method === 'GET') {
        const mediaMatch = /^\/api\/media\/(.+)$/u.exec(path);
        if (mediaMatch) return await serveMedia(request, env, decodeURIComponent(mediaMatch[1]));
        if (path === '/api/categories') return await listCategories(env);
        if (path === '/api/brands') return await listBrands(env);
        if (path === '/api/products') return await listProductCards(env, url);
        if (path === '/api/storefront') return await storefrontSummary(env);
        if (path === '/api/store/info') {
          // Public branding/contact block only. Never exposes operational settings.
          const settings = await parseSettings(env);
          return json({ ...settings.business, delivery: settings.delivery });
        }
        if (path === '/api/search/suggest') return await searchSuggestions(env, url);
        if (path === '/api/delivery/check') {
          const pincode = (url.searchParams.get('pincode') ?? '').trim();
          if (!/^[1-9][0-9]{5}$/u.test(pincode)) return fail('Enter a valid 6-digit pincode.', 422);
          const row = await env.DB.prepare('SELECT area_name, minimum_order_paise, delivery_fee_paise FROM pincodes WHERE pincode = ? AND active = 1')
            .bind(pincode).first<{ area_name: string; minimum_order_paise: number; delivery_fee_paise: number }>();
          return json({ serviceable: !!row, areaName: row?.area_name ?? null, minimumOrderPaise: row?.minimum_order_paise ?? 0, deliveryFeePaise: row?.delivery_fee_paise ?? 0 });
        }
        const byIdMatch = /^\/api\/products\/by-id\/([^/]+)$/u.exec(path);
        if (byIdMatch) {
          const row = await getProductById(env, decodeURIComponent(byIdMatch[1]));
          if (!row || row.status !== 'active') return fail('Product not found.', 404);
          return json(toProductCard(row));
        }
        const productMatch = /^\/api\/products\/([^/]+)$/u.exec(path);
        if (productMatch) return await productDetail(env, decodeURIComponent(productMatch[1]));
      }

      // ---- customer + admin protected routes ----------------------------
      if (path.startsWith('/api/customer')) {
        const guard = guardMutation(request, env);
        if (guard) return guard;
        const authResult = await requireCustomer(request, env);
        if (authResult.response) return authResult.response;
        return await registerCustomerRoutes(request, env, url, path, method, authResult.principal!);
      }

      if (path.startsWith('/api/admin')) {
        const guard = guardMutation(request, env);
        if (guard) return guard;
        const authResult = await requireAdmin(request, env);
        if (authResult.response) return authResult.response;
        return await registerAdminRoutes(request, env, url, path, method, authResult.principal!);
      }

      return fail('Not found.', 404);
    } catch (error) {
      if (error instanceof HttpError) {
        return json(error.fields ? { error: error.message, fields: error.fields } : { error: error.message }, error.status);
      }
      // Never leak stack traces, SQL or binding errors to clients.
      console.error('unhandled_api_error', error instanceof Error ? error.message : 'unknown');
      return fail('Something went wrong. Please try again.', 500);
    }
  },
} satisfies ApiHandler<Env>;

export { body, requireCustomer, requireAdmin, requirePrincipal, sameOrigin, readPagination };
