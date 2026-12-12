import type { Env } from '../types.ts';
import { fail, json, readPagination, uuid, nowSeconds, HttpError } from '../http.ts';
import { isServiceablePincode, listCustomerOrders, orderDetail, placeOrder, reorder, getAddress } from '../lib/orders.ts';
import { addToCart, clearCart, mergeGuestCart, removeCartItem, updateCartItem, viewCart } from '../lib/cart.ts';
import { addressSchema, cartAddSchema, cartUpdateSchema, checkoutSchema } from '../../../../packages/shared/src/schemas.ts';
import * as authNs from '../security/auth.ts';
import type { Principal } from '../security/sessions.ts';
import type { PurchaseMode } from '../lib/pricing.ts';

interface AddressBody {
  label: string; recipientName: string; phone: string; line1: string; line2: string;
  locality: string; pincode: string; isDefault: boolean;
}

export async function registerCustomerRoutes(
  request: Request,
  env: Env,
  url: URL,
  path: string,
  method: string,
  principal: Principal,
): Promise<Response> {
  /* ------------------------------ profile ------------------------------ */
  if (path === '/api/customer/profile') {
    if (method === 'GET') {
      const profile = await authNs.loadCustomerProfile(env, principal.id);
      return json({
        user: { id: principal.id, email: principal.email },
        profile: profile
          ? { businessName: profile.business_name ?? '', contactName: profile.contact_name, phone: profile.phone ?? '' }
          : null,
      });
    }
    if (method === 'PATCH') {
      return authNs.updateProfile(request, env, principal);
    }
  }

  if (path === '/api/customer/password' && method === 'POST') {
    return authNs.changePassword(request, env, principal);
  }

  /* ----------------------------- addresses ----------------------------- */
  if (path === '/api/customer/addresses') {
    if (method === 'GET') {
      const rows = await env.DB.prepare(`SELECT id, label, recipient_name, phone, address_line1, address_line2, locality,
          city, district, state, pincode, is_default
        FROM addresses WHERE customer_id = ? ORDER BY is_default DESC, created_at DESC`)
        .bind(principal.id).all<Record<string, unknown>>();
      return json({
        items: (rows.results ?? []).map((row) => ({
          id: row.id, label: row.label, recipientName: row.recipient_name, phone: row.phone,
          line1: row.address_line1, line2: row.address_line2, locality: row.locality,
          city: row.city, district: row.district, state: row.state, pincode: row.pincode,
          isDefault: row.is_default === 1,
        })),
      });
    }
    if (method === 'POST') {
      const input = addressSchema.parse(await readBody(request));
      if (!input.ok) return validationFail(input.issues);
      const data = input.value as AddressBody;
      const serviceable = await isServiceablePincode(env, data.pincode);
      if (!serviceable) {
        return json({ error: 'We do not deliver to this pincode yet.', fields: { pincode: 'Not a serviceable Gaya delivery area.' } }, 422);
      }
      const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM addresses WHERE customer_id = ?')
        .bind(principal.id).first<{ count: number }>();
      if ((count?.count ?? 0) >= 15) return fail('You can save up to 15 addresses.', 422);
      const makeDefault = data.isDefault || (count?.count ?? 0) === 0;
      const now = nowSeconds();
      const id = uuid();
      const statements = [];
      if (makeDefault) {
        statements.push(env.DB.prepare('UPDATE addresses SET is_default = 0 WHERE customer_id = ?').bind(principal.id));
      }
      statements.push(env.DB.prepare(`INSERT INTO addresses (id, customer_id, label, recipient_name, phone, address_line1, address_line2,
          locality, city, district, state, pincode, is_default, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Gaya', 'Gaya', 'Bihar', ?, ?, ?, ?)`)
        .bind(id, principal.id, data.label || 'Shop', data.recipientName, data.phone, data.line1, data.line2,
          data.locality, data.pincode, makeDefault ? 1 : 0, now, now));
      await env.DB.batch(statements);
      return json({ id, ok: true }, 201);
    }
  }

  const addressMatch = /^\/api\/customer\/addresses\/([^/]+)$/u.exec(path);
  if (addressMatch) {
    const addressId = decodeURIComponent(addressMatch[1]);
    const owned = await getAddress(env, principal.id, addressId);
    if (!owned) return fail('Address not found.', 404);
    if (method === 'PATCH') {
      const input = addressSchema.parse(await readBody(request));
      if (!input.ok) return validationFail(input.issues);
      const data = input.value as AddressBody;
      if (!await isServiceablePincode(env, data.pincode)) {
        return json({ error: 'We do not deliver to this pincode yet.', fields: { pincode: 'Not a serviceable Gaya delivery area.' } }, 422);
      }
      const now = nowSeconds();
      const statements = [env.DB.prepare(`UPDATE addresses SET label = ?, recipient_name = ?, phone = ?, address_line1 = ?,
          address_line2 = ?, locality = ?, pincode = ?, updated_at = ? WHERE id = ? AND customer_id = ?`)
        .bind(data.label || 'Shop', data.recipientName, data.phone, data.line1, data.line2, data.locality,
          data.pincode, now, addressId, principal.id)];
      if (data.isDefault) {
        statements.unshift(env.DB.prepare('UPDATE addresses SET is_default = 0 WHERE customer_id = ?').bind(principal.id));
        statements.push(env.DB.prepare('UPDATE addresses SET is_default = 1 WHERE id = ? AND customer_id = ?').bind(addressId, principal.id));
      }
      await env.DB.batch(statements);
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const used = await env.DB.prepare('SELECT COUNT(*) AS count FROM orders WHERE address_id = ?').bind(addressId).first<{ count: number }>();
      if ((used?.count ?? 0) > 0) {
        // Preserve order history: deactivate by clearing the default flag instead of deleting.
        await env.DB.prepare('UPDATE addresses SET is_default = 0, updated_at = ? WHERE id = ? AND customer_id = ?')
          .bind(nowSeconds(), addressId, principal.id).run();
        return json({ ok: true, retained: true, message: 'This address is linked to past orders, so it was unset as default instead of deleted.' });
      }
      await env.DB.prepare('DELETE FROM addresses WHERE id = ? AND customer_id = ?').bind(addressId, principal.id).run();
      return json({ ok: true });
    }
  }

  if (path === '/api/customer/addresses/freight' && method === 'GET') {
    const pincode = (url.searchParams.get('pincode') ?? '').trim();
    if (!/^[1-9][0-9]{5}$/u.test(pincode)) return fail('Enter a valid pincode.', 422);
    const serviceable = await isServiceablePincode(env, pincode);
    return json({ serviceable });
  }

  /* -------------------------------- cart ------------------------------- */
  if (path === '/api/customer/cart') {
    if (method === 'GET') {
      const pincode = url.searchParams.get('pincode');
      return json(await viewCart(env, principal.id, pincode));
    }
    if (method === 'POST') {
      const parsed = cartAddSchema.parse(await readBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      await addToCart(env, principal.id, data.productId, data.purchaseMode as PurchaseMode, data.quantity);
      return json(await viewCart(env, principal.id));
    }
    if (method === 'DELETE') {
      await clearCart(env, principal.id);
      return json({ ok: true });
    }
  }

  if (path === '/api/customer/cart/items' && method === 'POST') {
    const parsed = cartAddSchema.parse(await readBody(request));
    if (!parsed.ok) return validationFail(parsed.issues);
    const data = parsed.value;
    await addToCart(env, principal.id, data.productId, data.purchaseMode as PurchaseMode, data.quantity);
    return json(await viewCart(env, principal.id));
  }

  if (path === '/api/customer/cart/items' && method === 'PATCH') {
    const parsed = cartUpdateSchema.parse(await readBody(request));
    if (!parsed.ok) return validationFail(parsed.issues);
    const data = parsed.value;
    await updateCartItem(env, principal.id, data.productId, data.quantity, data.purchaseMode as PurchaseMode | undefined);
    return json(await viewCart(env, principal.id));
  }

  if (path === '/api/customer/cart/items' && method === 'DELETE') {
    const productId = url.searchParams.get('productId') ?? '';
    if (!productId) return fail('Missing product.', 422);
    await removeCartItem(env, principal.id, productId);
    return json(await viewCart(env, principal.id));
  }

  if (path === '/api/customer/cart/merge' && method === 'POST') {
    const payload = await readBody(request);
    const source = payload as { items?: unknown };
    if (!Array.isArray(source.items)) return fail('Nothing to merge.', 422);
    const items = (source.items as unknown[])
      .filter((item): item is { productId: string; quantity: number; purchaseMode: PurchaseMode } => {
        if (typeof item !== 'object' || item === null) return false;
        const candidate = item as Record<string, unknown>;
        return typeof candidate.productId === 'string' && Number.isInteger(candidate.quantity);
      })
      .slice(0, 100);
    await mergeGuestCart(env, principal.id, items);
    return json(await viewCart(env, principal.id));
  }

  /* ------------------------------ checkout ----------------------------- */
  if (path === '/api/customer/checkout/validate' && method === 'POST') {
    const payload = await readBody(request);
    const source = payload as { addressId?: unknown };
    if (typeof source.addressId !== 'string') return fail('Select a delivery address.', 422);
    const address = await getAddress(env, principal.id, source.addressId);
    if (!address) return fail('Address not found.', 404);
    const serviceable = await isServiceablePincode(env, address.pincode);
    const cart = await viewCart(env, principal.id, address.pincode);
    return json({ serviceable, cart });
  }

  if (path === '/api/customer/checkout' && method === 'POST') {
    const parsed = checkoutSchema.parse(await readBody(request));
    if (!parsed.ok) return validationFail(parsed.issues);
    const result = await placeOrder(env, {
      customerId: principal.id,
      addressId: parsed.value.addressId,
      idempotencyKey: parsed.value.idempotencyKey,
      note: parsed.value.note,
    });
    return json({ ...result }, result.duplicate ? 200 : 201);
  }

  /* ------------------------------- orders ------------------------------ */
  if (path === '/api/customer/orders' && method === 'GET') {
    const { pageSize, offset, page } = readPagination(url, 10, 40);
    const result = await listCustomerOrders(env, principal.id, pageSize, offset);
    return json({ ...result, page, pageSize });
  }

  const orderMatch = /^\/api\/customer\/orders\/([^/]+)$/u.exec(path);
  if (orderMatch && method === 'GET') {
    const detail = await orderDetail(env, decodeURIComponent(orderMatch[1]), principal.id);
    if (!detail) return fail('Order not found.', 404);
    return json(detail);
  }

  const reorderMatch = /^\/api\/customer\/orders\/([^/]+)\/reorder$/u.exec(path);
  if (reorderMatch && method === 'POST') {
    return json(await reorder(env, principal.id, decodeURIComponent(reorderMatch[1])));
  }

  const cancelMatch = /^\/api\/customer\/orders\/([^/]+)\/cancel$/u.exec(path);
  if (cancelMatch && method === 'POST') {
    return cancelCustomerOrder(env, principal.id, decodeURIComponent(cancelMatch[1]));
  }

  return fail('Not found.', 404);
}

async function cancelCustomerOrder(env: Env, customerId: string, orderId: string): Promise<Response> {
  const order = await env.DB.prepare('SELECT id, status FROM orders WHERE id = ? AND customer_id = ?')
    .bind(orderId, customerId).first<{ id: string; status: string }>();
  if (!order) return fail('Order not found.', 404);
  if (order.status !== 'pending') return fail('Only pending orders can be cancelled here. Please contact the store.', 422);
  const setting = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'orders'").first<{ value_json: string }>();
  if (setting) {
    try {
      const value = JSON.parse(setting.value_json) as { allowCustomerCancel?: boolean };
      if (value.allowCustomerCancel === false) return fail('Order cancellation must be requested from the store.', 422);
    } catch { /* fall through */ }
  }
  const { restoreStock } = await import('../lib/orders.ts');
  const now = nowSeconds();
  await env.DB.prepare("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'")
    .bind(now, orderId).run();
  await restoreStock(env, orderId, customerId);
  await env.DB.prepare('INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uuid(), orderId, 'pending', 'cancelled', customerId, 'Cancelled by customer', now).run();
  return json({ ok: true });
}

/* -------------------------------- helpers ------------------------------ */

/** Raw JSON body read; content-type and size are enforced before parsing. */
async function readBody(request: Request): Promise<unknown> {
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'Expected a JSON request body.');
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 32 * 1024) throw new HttpError(413, 'Request body is too large.');
  try { return JSON.parse(text) as unknown; } catch { throw new HttpError(400, 'Invalid JSON request body.'); }
}

function validationFail(issues: { path: (string | number)[]; message: string }[]): Response {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || 'form';
    if (!fields[key]) fields[key] = issue.message;
  }
  return json({ error: 'Please correct the highlighted fields.', fields }, 422);
}
