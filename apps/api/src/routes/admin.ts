import type { Env } from '../types.ts';
import { fail, json, readPagination, uuid, nowSeconds, HttpError } from '../http.ts';
import type { Principal } from '../security/sessions.ts';
import { writeAuditLog } from '../lib/audit.ts';
import {
  createProduct, listProducts, getProductById, updateProduct, setProductStatus, adjustStock,
  productImages, type ProductInput,
} from '../lib/catalog.ts';
import { orderDetail, listCustomerOrders, restoreStock } from '../lib/orders.ts';
import { parseSettings, saveSettings } from '../lib/settings.ts';
import { productSchema, categorySchema, brandSchema, stockAdjustmentSchema, orderStatusSchema, bannerSchema, offerSchema, pincodeSchema, businessSettingsSchema, deliverySettingsSchema, orderSettingsSchema } from '../../../../packages/shared/src/schemas.ts';
import { setAccountStatus } from '../security/auth.ts';
import { isGayaPincode } from '../lib/delivery-areas.ts';
import { uploadProductImage, deleteProductImage } from './media-admin.ts';
import { slugify } from '../http.ts';
import { ORDER_STATUS_FLOW, type OrderStatus } from '../../../../packages/shared/src/index.ts';

const parseBody = async (request: Request) => {
  if (!request.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    throw new HttpError(415, 'Expected a JSON request body.');
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > 128 * 1024) throw new HttpError(413, 'Request body is too large.');
  try { return JSON.parse(text) as unknown; } catch { throw new HttpError(400, 'Invalid JSON request body.'); }
};

const validationFail = (issues: { path: (string | number)[]; message: string }[]): Response => {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const key = issue.path.join('.') || 'form';
    if (!fields[key]) fields[key] = issue.message;
  }
  return json({ error: 'Please correct the highlighted fields.', fields }, 422);
};

export async function registerAdminRoutes(
  request: Request,
  env: Env,
  url: URL,
  path: string,
  method: string,
  principal: Principal,
): Promise<Response> {
  /* ------------------------------ dashboard ---------------------------- */
  if (path === '/api/admin/dashboard' && method === 'GET') {
    return json(await dashboard(env));
  }

  /* ------------------------------- products ---------------------------- */
  if (path === '/api/admin/products') {
    if (method === 'GET') {
      const { page, pageSize, offset } = readPagination(url, 20, 60);
      const { items, total } = await listProducts(env, {
        q: url.searchParams.get('q')?.trim() || undefined,
        category: url.searchParams.get('category')?.trim() || undefined,
        brand: url.searchParams.get('brand')?.trim() || undefined,
        status: url.searchParams.get('status')?.trim() || undefined,
        sort: url.searchParams.get('sort') ?? undefined,
        limit: pageSize,
        offset,
        includeInactive: true,
      });
      return json({ items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) });
    }
    if (method === 'POST') {
      const parsed = productSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const created = await createProduct(env, parsed.value as unknown as ProductInput);
      await writeAuditLog(env, { actorUserId: principal.id, action: 'product.created', entityType: 'product', entityId: created.id, metadata: { name: (parsed.value as ProductInput).name } });
      return json(created, 201);
    }
  }

  const productAdminMatch = /^\/api\/admin\/products\/([^/]+)$/u.exec(path);
  if (productAdminMatch) {
    const id = decodeURIComponent(productAdminMatch[1]);
    if (method === 'GET') {
      const row = await getProductById(env, id);
      if (!row) return fail('Product not found.', 404);
      const images = await productImages(env, id);
      return json({ ...row, images });
    }
    if (method === 'PATCH') {
      const parsed = productSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const updated = await updateProduct(env, id, parsed.value as unknown as ProductInput);
      await writeAuditLog(env, { actorUserId: principal.id, action: 'product.updated', entityType: 'product', entityId: id });
      return json(updated);
    }
    if (method === 'DELETE') {
      await setProductStatus(env, id, 'inactive');
      await writeAuditLog(env, { actorUserId: principal.id, action: 'product.deactivated', entityType: 'product', entityId: id });
      return json({ ok: true });
    }
  }

  const productStatusMatch = /^\/api\/admin\/products\/([^/]+)\/status$/u.exec(path);
  if (productStatusMatch && method === 'POST') {
    const payload = await parseBody(request) as { status?: string };
    if (!['active', 'inactive', 'draft'].includes(payload.status ?? '')) return fail('Invalid status.', 422);
    await setProductStatus(env, decodeURIComponent(productStatusMatch[1]), payload.status as 'active' | 'inactive' | 'draft');
    await writeAuditLog(env, { actorUserId: principal.id, action: `product.${payload.status}`, entityType: 'product', entityId: decodeURIComponent(productStatusMatch[1]) });
    return json({ ok: true });
  }

  const stockMatch = /^\/api\/admin\/products\/([^/]+)\/stock$/u.exec(path);
  if (stockMatch && method === 'POST') {
    const parsed = stockAdjustmentSchema.parse(await parseBody(request));
    if (!parsed.ok) return validationFail(parsed.issues);
    const next = await adjustStock(env, decodeURIComponent(stockMatch[1]), parsed.value.delta, parsed.value.reason, parsed.value.note, principal.id);
    await writeAuditLog(env, {
      actorUserId: principal.id, action: 'inventory.adjusted', entityType: 'product',
      entityId: decodeURIComponent(stockMatch[1]), metadata: { delta: parsed.value.delta, next },
    });
    return json({ ok: true, quantity: next });
  }

  /* ------------------------------- orders ------------------------------ */
  if (path === '/api/admin/orders' && method === 'GET') {
    const { page, pageSize, offset } = readPagination(url, 20, 60);
    const status = url.searchParams.get('status')?.trim() || null;
    const q = url.searchParams.get('q')?.trim() || null;
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (status) { clauses.push('o.status = ?'); params.push(status); }
    if (q) {
      clauses.push('(o.order_number LIKE ? OR u.email LIKE ? OR cu.contact_name LIKE ? OR cu.phone LIKE ?)');
      for (const term of [`%${q}%`, `%${q.toLowerCase()}%`, `%${q}%`, `%${q}%`]) params.push(term);
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    const rows = await env.DB.prepare(`SELECT o.id, o.order_number, o.status, o.total_paise, o.created_at, o.payment_method,
        cu.contact_name, cu.phone,
        (SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE order_id = o.id) AS item_count
      FROM orders o JOIN users u ON u.id = o.customer_id LEFT JOIN customers cu ON cu.user_id = o.customer_id
      ${where} ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?`)
      .bind(...params, pageSize, offset).all<Record<string, unknown>>();
    const total = await env.DB.prepare(`SELECT COUNT(*) AS count FROM orders o JOIN users u ON u.id = o.customer_id
      LEFT JOIN customers cu ON cu.user_id = o.customer_id${where}`).bind(...params).first<{ count: number }>();
    return json({
      items: (rows.results ?? []).map((row) => ({
        id: row.id, orderNumber: row.order_number, status: row.status, totalPaise: row.total_paise,
        createdAt: row.created_at, paymentMethod: row.payment_method, itemCount: row.item_count,
        customerName: row.contact_name, customerPhone: row.phone,
      })),
      page, pageSize, total: total?.count ?? 0, totalPages: Math.max(1, Math.ceil((total?.count ?? 0) / pageSize)),
    });
  }

  const adminOrderMatch = /^\/api\/admin\/orders\/([^/]+)$/u.exec(path);
  if (adminOrderMatch && method === 'GET') {
    const detail = await orderDetail(env, decodeURIComponent(adminOrderMatch[1]));
    if (!detail) return fail('Order not found.', 404);
    return json(detail);
  }

  const orderStatusMatch = /^\/api\/admin\/orders\/([^/]+)\/status$/u.exec(path);
  if (orderStatusMatch && method === 'POST') {
    const parsed = orderStatusSchema.parse(await parseBody(request));
    if (!parsed.ok) return validationFail(parsed.issues);
    return updateOrderStatus(env, principal, decodeURIComponent(orderStatusMatch[1]), parsed.value.status as OrderStatus, parsed.value.note, parsed.value.courierReference);
  }

  /* ------------------------------ customers ---------------------------- */
  if (path === '/api/admin/customers' && method === 'GET') {
    const { page, pageSize, offset } = readPagination(url, 20, 60);
    const q = url.searchParams.get('q')?.trim() || null;
    const where = q ? ' WHERE (u.email LIKE ? OR cu.contact_name LIKE ? OR cu.phone LIKE ? OR cu.business_name LIKE ?)' : '';
    const params = q ? [`%${q.toLowerCase()}%`, `%${q}%`, `%${q}%`, `%${q}%`] : [];
    const rows = await env.DB.prepare(`SELECT u.id, u.email, u.status, u.created_at, cu.business_name, cu.contact_name, cu.phone,
        (SELECT COUNT(*) FROM orders o WHERE o.customer_id = u.id) AS order_count,
        (SELECT COALESCE(SUM(o.total_paise), 0) FROM orders o WHERE o.customer_id = u.id AND o.status <> 'cancelled') AS lifetime_paise
      FROM customers cu JOIN users u ON u.id = cu.user_id${where}
      ORDER BY u.created_at DESC LIMIT ? OFFSET ?`).bind(...params, pageSize, offset).all<Record<string, unknown>>();
    const total = await env.DB.prepare(`SELECT COUNT(*) AS count FROM customers cu JOIN users u ON u.id = cu.user_id${where}`)
      .bind(...params).first<{ count: number }>();
    return json({
      items: (rows.results ?? []).map((row) => ({
        id: row.id, email: row.email, status: row.status, createdAt: row.created_at,
        businessName: row.business_name, contactName: row.contact_name, phone: row.phone,
        orderCount: row.order_count, lifetimePaise: row.lifetime_paise,
      })),
      page, pageSize, total: total?.count ?? 0, totalPages: Math.max(1, Math.ceil((total?.count ?? 0) / pageSize)),
    });
  }

  const customerMatch = /^\/api\/admin\/customers\/([^/]+)$/u.exec(path);
  if (customerMatch && method === 'GET') {
    const id = decodeURIComponent(customerMatch[1]);
    const customer = await env.DB.prepare(`SELECT u.id, u.email, u.status, u.created_at, cu.business_name, cu.contact_name, cu.phone
      FROM users u LEFT JOIN customers cu ON cu.user_id = u.id WHERE u.id = ?`).bind(id).first<Record<string, unknown>>();
    if (!customer) return fail('Customer not found.', 404);
    const addresses = await env.DB.prepare(`SELECT id, label, recipient_name, phone, address_line1, address_line2, locality, pincode, is_default
      FROM addresses WHERE customer_id = ? ORDER BY is_default DESC, created_at DESC`).bind(id).all<Record<string, unknown>>();
    const orders = await listCustomerOrders(env, id, 20, 0);
    return json({
      customer: {
        id: customer.id, email: customer.email, status: customer.status, createdAt: customer.created_at,
        businessName: customer.business_name, contactName: customer.contact_name, phone: customer.phone,
      },
      addresses: (addresses.results ?? []).map((row) => ({
        id: row.id, label: row.label, recipientName: row.recipient_name, phone: row.phone,
        line1: row.address_line1, line2: row.address_line2, locality: row.locality, pincode: row.pincode, isDefault: row.is_default === 1,
      })),
      orders: orders.items,
    });
  }

  const customerStatusMatch = /^\/api\/admin\/customers\/([^/]+)\/status$/u.exec(path);
  if (customerStatusMatch && method === 'POST') {
    const payload = await parseBody(request) as { status?: string };
    if (!['active', 'disabled'].includes(payload.status ?? '')) return fail('Invalid status.', 422);
    return setAccountStatus(env, principal, decodeURIComponent(customerStatusMatch[1]), payload.status as 'active' | 'disabled');
  }

  /* ----------------------------- categories ---------------------------- */
  if (path === '/api/admin/categories') {
    if (method === 'GET') {
      const rows = await env.DB.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count
        FROM categories c ORDER BY c.sort_order, c.name`).all<Record<string, unknown>>();
      return json({ items: rows.results ?? [] });
    }
    if (method === 'POST') {
      const parsed = categorySchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      const id = uuid();
      const now = nowSeconds();
      const slug = await uniqueSlug(env, 'categories', (data.slug || slugify(data.name)) || `category-${id.slice(0, 6)}`);
      await env.DB.prepare(`INSERT INTO categories (id, parent_id, name, slug, description, status, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, data.parentId ?? null, data.name, slug, data.description, data.status, data.sortOrder, now, now).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'category.created', entityType: 'category', entityId: id, metadata: { name: data.name } });
      return json({ id, slug }, 201);
    }
  }

  const categoryMatch = /^\/api\/admin\/categories\/([^/]+)$/u.exec(path);
  if (categoryMatch) {
    const id = decodeURIComponent(categoryMatch[1]);
    if (method === 'PATCH') {
      const parsed = categorySchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      if (data.parentId === id) return fail('A category cannot be its own parent.', 422);
      await env.DB.prepare(`UPDATE categories SET name = ?, description = ?, parent_id = ?, status = ?, sort_order = ?, updated_at = ? WHERE id = ?`)
        .bind(data.name, data.description, data.parentId ?? null, data.status, data.sortOrder, nowSeconds(), id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'category.updated', entityType: 'category', entityId: id });
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const products = await env.DB.prepare('SELECT COUNT(*) AS count FROM products WHERE category_id = ?').bind(id).first<{ count: number }>();
      const children = await env.DB.prepare('SELECT COUNT(*) AS count FROM categories WHERE parent_id = ?').bind(id).first<{ count: number }>();
      if ((products?.count ?? 0) > 0 || (children?.count ?? 0) > 0) {
        await env.DB.prepare("UPDATE categories SET status = 'inactive', updated_at = ? WHERE id = ?").bind(nowSeconds(), id).run();
        await writeAuditLog(env, { actorUserId: principal.id, action: 'category.deactivated', entityType: 'category', entityId: id });
        return json({ ok: true, retained: true, message: 'Category is in use, so it was deactivated instead of deleted.' });
      }
      await env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'category.deleted', entityType: 'category', entityId: id });
      return json({ ok: true });
    }
  }

  /* -------------------------------- brands ----------------------------- */
  if (path === '/api/admin/brands') {
    if (method === 'GET') {
      const rows = await env.DB.prepare(`SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id) AS product_count
        FROM brands b ORDER BY b.sort_order, b.name`).all<Record<string, unknown>>();
      return json({ items: rows.results ?? [] });
    }
    if (method === 'POST') {
      const parsed = brandSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      const id = uuid();
      const now = nowSeconds();
      const slug = await uniqueSlug(env, 'brands', (data.slug || slugify(data.name)) || `brand-${id.slice(0, 6)}`);
      await env.DB.prepare(`INSERT INTO brands (id, name, slug, description, status, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, data.name, slug, data.description, data.status, data.sortOrder, now, now).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'brand.created', entityType: 'brand', entityId: id, metadata: { name: data.name } });
      return json({ id, slug }, 201);
    }
  }

  const brandMatch = /^\/api\/admin\/brands\/([^/]+)$/u.exec(path);
  if (brandMatch) {
    const id = decodeURIComponent(brandMatch[1]);
    if (method === 'PATCH') {
      const parsed = brandSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      await env.DB.prepare('UPDATE brands SET name = ?, description = ?, status = ?, sort_order = ?, updated_at = ? WHERE id = ?')
        .bind(data.name, data.description, data.status, data.sortOrder, nowSeconds(), id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'brand.updated', entityType: 'brand', entityId: id });
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const products = await env.DB.prepare('SELECT COUNT(*) AS count FROM products WHERE brand_id = ?').bind(id).first<{ count: number }>();
      if ((products?.count ?? 0) > 0) {
        await env.DB.prepare("UPDATE brands SET status = 'inactive', updated_at = ? WHERE id = ?").bind(nowSeconds(), id).run();
        return json({ ok: true, retained: true, message: 'Brand is in use, so it was deactivated instead of deleted.' });
      }
      await env.DB.prepare('DELETE FROM brands WHERE id = ?').bind(id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'brand.deleted', entityType: 'brand', entityId: id });
      return json({ ok: true });
    }
  }

  /* ------------------------------ inventory ---------------------------- */
  if (path === '/api/admin/inventory' && method === 'GET') {
    const { page, pageSize, offset } = readPagination(url, 20, 60);
    const lowOnly = url.searchParams.get('low') === '1';
    const rows = await env.DB.prepare(`SELECT p.id, p.name, p.sku, p.status, i.available_quantity, i.low_stock_threshold, i.updated_at
      FROM products p LEFT JOIN inventory i ON i.product_id = p.id
      ${lowOnly ? 'WHERE COALESCE(i.available_quantity, 0) <= COALESCE(i.low_stock_threshold, 0)' : ''}
      ORDER BY COALESCE(i.available_quantity, 0) ASC, p.name ASC LIMIT ? OFFSET ?`).bind(pageSize, offset).all<Record<string, unknown>>();
    const total = await env.DB.prepare(`SELECT COUNT(*) AS count FROM products p LEFT JOIN inventory i ON i.product_id = p.id
      ${lowOnly ? 'WHERE COALESCE(i.available_quantity, 0) <= COALESCE(i.low_stock_threshold, 0)' : ''}`).first<{ count: number }>();
    return json({ items: rows.results ?? [], page, pageSize, total: total?.count ?? 0, totalPages: Math.max(1, Math.ceil((total?.count ?? 0) / pageSize)) });
  }

  /* --------------------------- product images -------------------------- */
  // Upload is reached through the admin router, so requireAdmin() and the
  // same-origin (CSRF) guard have already run.
  const imageUploadMatch = /^\/api\/admin\/products\/([^/]+)\/images$/u.exec(path);
  if (imageUploadMatch && method === 'POST') {
    return uploadProductImage(env, principal, decodeURIComponent(imageUploadMatch[1]), request);
  }

  const imageDeleteMatch = /^\/api\/admin\/products\/([^/]+)\/images\/([^/]+)$/u.exec(path);
  if (imageDeleteMatch && method === 'DELETE') {
    return deleteProductImage(env, principal, decodeURIComponent(imageDeleteMatch[1]), decodeURIComponent(imageDeleteMatch[2]));
  }

  const inventoryHistoryMatch = /^\/api\/admin\/products\/([^/]+)\/inventory-history$/u.exec(path);
  if (inventoryHistoryMatch && method === 'GET') {
    const rows = await env.DB.prepare(`SELECT delta, quantity_after, reason, note, created_at FROM inventory_movements
      WHERE product_id = ? ORDER BY created_at DESC LIMIT 100`).bind(decodeURIComponent(inventoryHistoryMatch[1])).all<Record<string, unknown>>();
    return json({ items: rows.results ?? [] });
  }

  /* ------------------------------- offers ------------------------------ */
  if (path === '/api/admin/offers') {
    if (method === 'GET') {
      const rows = await env.DB.prepare('SELECT * FROM offers ORDER BY priority DESC, created_at DESC').all<Record<string, unknown>>();
      return json({ items: rows.results ?? [] });
    }
    if (method === 'POST') {
      const parsed = offerSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      return saveOffer(env, principal, uuid(), parsed.value as never, false);
    }
  }

  const offerMatch = /^\/api\/admin\/offers\/([^/]+)$/u.exec(path);
  if (offerMatch) {
    const id = decodeURIComponent(offerMatch[1]);
    if (method === 'PATCH') {
      const parsed = offerSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      return saveOffer(env, principal, id, parsed.value as never, true);
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM offers WHERE id = ?').bind(id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'offer.deleted', entityType: 'offer', entityId: id });
      return json({ ok: true });
    }
  }

  /* ------------------------------- banners ----------------------------- */
  if (path === '/api/admin/banners') {
    if (method === 'GET') {
      const rows = await env.DB.prepare('SELECT * FROM banners ORDER BY sort_order, created_at DESC').all<Record<string, unknown>>();
      return json({ items: rows.results ?? [] });
    }
    if (method === 'POST') {
      const parsed = bannerSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      const id = uuid();
      const now = nowSeconds();
      await env.DB.prepare(`INSERT INTO banners (id, title, object_key, destination_path, active, starts_at, ends_at, sort_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, data.title, data.objectKey ?? '', data.destinationPath || null, data.active ? 1 : 0, data.startsAt, data.endsAt, data.sortOrder, now, now).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'banner.created', entityType: 'banner', entityId: id });
      return json({ id }, 201);
    }
  }

  const bannerMatch = /^\/api\/admin\/banners\/([^/]+)$/u.exec(path);
  if (bannerMatch) {
    const id = decodeURIComponent(bannerMatch[1]);
    if (method === 'PATCH') {
      const parsed = bannerSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      await env.DB.prepare(`UPDATE banners SET title = ?, object_key = COALESCE(NULLIF(?, ''), object_key), destination_path = ?,
          active = ?, starts_at = ?, ends_at = ?, sort_order = ?, updated_at = ? WHERE id = ?`)
        .bind(data.title, data.objectKey ?? '', data.destinationPath || null, data.active ? 1 : 0, data.startsAt, data.endsAt, data.sortOrder, nowSeconds(), id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'banner.updated', entityType: 'banner', entityId: id });
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM banners WHERE id = ?').bind(id).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'banner.deleted', entityType: 'banner', entityId: id });
      return json({ ok: true });
    }
  }

  /* ------------------------------ delivery ----------------------------- */
  if (path === '/api/admin/pincodes') {
    if (method === 'GET') {
      const rows = await env.DB.prepare('SELECT * FROM pincodes ORDER BY area_name').all<Record<string, unknown>>();
      return json({ items: rows.results ?? [] });
    }
    if (method === 'POST') {
      const parsed = pincodeSchema.parse(await parseBody(request));
      if (!parsed.ok) return validationFail(parsed.issues);
      const data = parsed.value;
      // Hard guard: no pincode outside Gaya can be activated, whatever the UI sends.
      const area = isGayaPincode(data.pincode);
      if (!area.ok) {
        return json({ error: area.reason, fields: { pincode: area.reason } }, 422);
      }
      await env.DB.prepare(`INSERT INTO pincodes (pincode, area_name, active, delivery_fee_paise, minimum_order_paise, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(pincode) DO UPDATE SET area_name = excluded.area_name, active = excluded.active,
          delivery_fee_paise = excluded.delivery_fee_paise, minimum_order_paise = excluded.minimum_order_paise, updated_at = excluded.updated_at`)
        .bind(data.pincode, data.areaName, data.active ? 1 : 0, data.deliveryFeePaise, data.minimumOrderPaise, nowSeconds()).run();
      await writeAuditLog(env, { actorUserId: principal.id, action: 'pincode.saved', entityType: 'pincode', entityId: data.pincode });
      return json({ ok: true }, 201);
    }
  }

  const pincodeMatch = /^\/api\/admin\/pincodes\/([^/]+)$/u.exec(path);
  if (pincodeMatch && method === 'DELETE') {
    await env.DB.prepare('DELETE FROM pincodes WHERE pincode = ?').bind(decodeURIComponent(pincodeMatch[1])).run();
    await writeAuditLog(env, { actorUserId: principal.id, action: 'pincode.deleted', entityType: 'pincode', entityId: decodeURIComponent(pincodeMatch[1]) });
    return json({ ok: true });
  }

  /* ------------------------------- reports ----------------------------- */
  if (path === '/api/admin/reports' && method === 'GET') return json(await buildReports(env, url));

  /* ------------------------------- settings ---------------------------- */
  if (path === '/api/admin/settings') {
    if (method === 'GET') return json(await parseSettings(env));
    if (method === 'PATCH') {
      const payload = await parseBody(request) as { key?: string; value?: unknown };
      if (!payload.key || !['business', 'delivery', 'orders'].includes(payload.key)) return fail('Unknown settings group.', 422);
      const schema = payload.key === 'business' ? businessSettingsSchema : payload.key === 'delivery' ? deliverySettingsSchema : orderSettingsSchema;
      const parsed = schema.parse(payload.value);
      if (!parsed.ok) return validationFail(parsed.issues);
      await saveSettings(env, payload.key, parsed.value as Record<string, unknown>);
      await writeAuditLog(env, { actorUserId: principal.id, action: 'settings.updated', entityType: 'settings', entityId: payload.key });
      return json({ ok: true });
    }
  }

  /* -------------------------------- audit ------------------------------ */
  if (path === '/api/admin/audit' && method === 'GET') {
    const { pageSize, offset, page } = readPagination(url, 30, 100);
    const rows = await env.DB.prepare(`SELECT a.action, a.entity_type, a.entity_id, a.metadata_json, a.created_at, u.email
      FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id ORDER BY a.created_at DESC LIMIT ? OFFSET ?`)
      .bind(pageSize, offset).all<Record<string, unknown>>();
    return json({ items: rows.results ?? [], page, pageSize });
  }

  return fail('Not found.', 404);
}

/* ------------------------------- helpers -------------------------------- */

async function uniqueSlug(env: Env, table: 'categories' | 'brands', base: string): Promise<string> {
  const root = slugify(base) || `${table}-${uuid().slice(0, 6)}`;
  let candidate = root;
  for (let attempt = 0; attempt < 15; attempt += 1) {
    const clash = await env.DB.prepare(`SELECT id FROM ${table} WHERE slug = ?`).bind(candidate).first<{ id: string }>();
    if (!clash) return candidate;
    candidate = `${root}-${attempt + 2}`;
  }
  return `${root}-${uuid().slice(0, 6)}`;
}

async function dashboard(env: Env) {
  const counts = await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM orders) AS total_orders,
      (SELECT COUNT(*) FROM orders WHERE status = 'pending') AS pending,
      (SELECT COUNT(*) FROM orders WHERE status = 'confirmed') AS confirmed,
      (SELECT COUNT(*) FROM orders WHERE status = 'processing') AS processing,
      (SELECT COUNT(*) FROM orders WHERE status = 'dispatched') AS dispatched,
      (SELECT COUNT(*) FROM orders WHERE status = 'delivered') AS delivered,
      (SELECT COUNT(*) FROM orders WHERE status = 'cancelled') AS cancelled,
      (SELECT COUNT(*) FROM customers) AS customers,
      (SELECT COUNT(*) FROM products) AS products,
      (SELECT COUNT(*) FROM products WHERE status = 'active') AS active_products,
      (SELECT COUNT(*) FROM products p JOIN inventory i ON i.product_id = p.id WHERE i.available_quantity <= i.low_stock_threshold) AS low_stock,
      (SELECT COUNT(*) FROM pincodes WHERE active = 1) AS pincodes,
      (SELECT COALESCE(SUM(total_paise), 0) FROM orders WHERE status <> 'cancelled') AS revenue,
      (SELECT COALESCE(SUM(total_paise), 0) FROM orders WHERE status = 'delivered') AS delivered_revenue
    `).first<Record<string, number>>();

  const recentOrders = await env.DB.prepare(`SELECT o.id, o.order_number, o.status, o.total_paise, o.created_at,
      cu.contact_name, cu.phone
    FROM orders o LEFT JOIN customers cu ON cu.user_id = o.customer_id
    ORDER BY o.created_at DESC LIMIT 8`).all<Record<string, unknown>>();

  const lowStock = await env.DB.prepare(`SELECT p.id, p.name, p.sku, i.available_quantity, i.low_stock_threshold
    FROM products p JOIN inventory i ON i.product_id = p.id
    WHERE i.available_quantity <= i.low_stock_threshold ORDER BY i.available_quantity ASC LIMIT 8`).all<Record<string, unknown>>();

  const daily = await env.DB.prepare(`SELECT date(created_at, 'unixepoch') AS day, COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_paise ELSE 0 END), 0) AS revenue
    FROM orders WHERE created_at >= ? GROUP BY day ORDER BY day DESC LIMIT 14`)
    .bind(nowSeconds() - 14 * 86400).all<Record<string, unknown>>();

  return { counts: counts ?? {}, recentOrders: recentOrders.results ?? [], lowStock: lowStock.results ?? [], daily: (daily.results ?? []).reverse() };
}

async function updateOrderStatus(env: Env, principal: Principal, orderId: string, status: OrderStatus, note: string, courierReference?: string): Promise<Response> {
  const order = await env.DB.prepare('SELECT id, status, order_number FROM orders WHERE id = ?').bind(orderId).first<{ id: string; status: OrderStatus; order_number: string }>();
  if (!order) return fail('Order not found.', 404);
  if (order.status === status) return json({ ok: true, unchanged: true });
  const allowed = ORDER_STATUS_FLOW[order.status] ?? [];
  if (!allowed.includes(status)) {
    return fail(`Cannot move an order from ${order.status} to ${status}.`, 422);
  }
  const now = nowSeconds();
  const statements = [
    env.DB.prepare('UPDATE orders SET status = ?, updated_at = ?, courier_reference = COALESCE(?, courier_reference) WHERE id = ?')
      .bind(status, now, courierReference ?? null, orderId),
    env.DB.prepare('INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uuid(), orderId, order.status, status, principal.id, note, now),
  ];
  await env.DB.batch(statements);
  if (status === 'cancelled') await restoreStock(env, orderId, principal.id);
  await writeAuditLog(env, {
    actorUserId: principal.id, action: 'order.status_changed', entityType: 'order', entityId: orderId,
    metadata: { from: order.status, to: status, orderNumber: order.order_number },
  });
  return json({ ok: true, status });
}

async function saveOffer(env: Env, principal: Principal, id: string, data: {
  name: string; title: string; offerType: 'percentage' | 'fixed'; value: number;
  applyTo: 'cart' | 'product' | 'brand' | 'category'; targetId: string | null;
  minQuantity: number; cartonOnly: boolean; priority: number; active: boolean;
  startsAt: number | null; endsAt: number | null;
}, exists: boolean): Promise<Response> {
  if (data.offerType === 'percentage' && data.value > 5000) {
    return fail('A percentage offer cannot exceed 50%.', 422, { value: 'Maximum 50%.' });
  }
  if (data.applyTo !== 'cart' && !data.targetId) {
    return fail('Choose the product, brand or category this offer applies to.', 422, { targetId: 'Required.' });
  }
  if (data.startsAt && data.endsAt && data.endsAt <= data.startsAt) {
    return fail('The offer end date must be after the start date.', 422, { endsAt: 'Must be after the start date.' });
  }
  const now = nowSeconds();
  if (exists) {
    const result = await env.DB.prepare(`UPDATE offers SET name = ?, title = ?, offer_type = ?, value = ?, apply_to = ?, target_id = ?,
        min_quantity = ?, carton_only = ?, priority = ?, active = ?, starts_at = ?, ends_at = ?, updated_at = ? WHERE id = ?`)
      .bind(data.name, data.title, data.offerType, data.value, data.applyTo, data.targetId, data.minQuantity,
        data.cartonOnly ? 1 : 0, data.priority, data.active ? 1 : 0, data.startsAt, data.endsAt, now, id).run();
    if (!result.meta.changes) return fail('Offer not found.', 404);
  } else {
    await env.DB.prepare(`INSERT INTO offers (id, name, title, offer_type, value, active, starts_at, ends_at, rules_json,
        created_at, updated_at, apply_to, target_id, min_quantity, carton_only, priority)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, data.name, data.title, data.offerType, data.value, data.active ? 1 : 0, data.startsAt, data.endsAt,
        now, now, data.applyTo, data.targetId, data.minQuantity, data.cartonOnly ? 1 : 0, data.priority).run();
  }
  await writeAuditLog(env, { actorUserId: principal.id, action: exists ? 'offer.updated' : 'offer.created', entityType: 'offer', entityId: id });
  return json({ id }, exists ? 200 : 201);
}

async function buildReports(env: Env, url: URL) {
  const days = Math.min(Math.max(Number(url.searchParams.get('days') ?? '30') || 30, 1), 365);
  const since = nowSeconds() - days * 86400;
  const summary = await env.DB.prepare(`SELECT COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_paise ELSE 0 END), 0) AS revenue,
      COALESCE(AVG(CASE WHEN status <> 'cancelled' THEN total_paise END), 0) AS average_order,
      COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled
    FROM orders WHERE created_at >= ?`).bind(since).first<Record<string, number>>();

  const daily = await env.DB.prepare(`SELECT date(created_at, 'unixepoch') AS day, COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN status <> 'cancelled' THEN total_paise ELSE 0 END), 0) AS revenue
    FROM orders WHERE created_at >= ? GROUP BY day ORDER BY day`).bind(since).all<Record<string, unknown>>();

  const topProducts = await env.DB.prepare(`SELECT oi.name_snapshot AS name, oi.sku_snapshot AS sku,
      SUM(oi.quantity) AS units, SUM(oi.line_total_paise) AS revenue
    FROM order_items oi JOIN orders o ON o.id = oi.order_id
    WHERE o.created_at >= ? AND o.status <> 'cancelled'
    GROUP BY oi.product_id ORDER BY revenue DESC LIMIT 20`).bind(since).all<Record<string, unknown>>();

  const topCustomers = await env.DB.prepare(`SELECT cu.contact_name, cu.business_name, cu.phone, u.email,
      COUNT(o.id) AS orders, COALESCE(SUM(o.total_paise), 0) AS spent
    FROM orders o JOIN customers cu ON cu.user_id = o.customer_id JOIN users u ON u.id = o.customer_id
    WHERE o.created_at >= ? AND o.status <> 'cancelled'
    GROUP BY o.customer_id ORDER BY spent DESC LIMIT 20`).bind(since).all<Record<string, unknown>>();

  const inventoryReport = await env.DB.prepare(`SELECT p.name, p.sku, i.available_quantity, i.low_stock_threshold,
      COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id = oi.order_id
        WHERE oi.product_id = p.id AND o.created_at >= ? AND o.status <> 'cancelled'), 0) AS sold_units
    FROM products p LEFT JOIN inventory i ON i.product_id = p.id
    ORDER BY sold_units DESC LIMIT 100`).bind(since).all<Record<string, unknown>>();

  const statusBreakdown = await env.DB.prepare(`SELECT status, COUNT(*) AS count FROM orders WHERE created_at >= ? GROUP BY status`)
    .bind(since).all<Record<string, unknown>>();

  return {
    days,
    summary: summary ?? {},
    daily: daily.results ?? [],
    topProducts: topProducts.results ?? [],
    topCustomers: topCustomers.results ?? [],
    inventory: inventoryReport.results ?? [],
    statusBreakdown: statusBreakdown.results ?? [],
  };
}

export { parseBody, validationFail };
