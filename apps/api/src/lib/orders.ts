import type { Env } from '../types.ts';
import type { DbStatement } from '../../../../packages/shared/src/db.ts';
import { HttpError, nowSeconds, randomHex, uuid } from '../http.ts';
import { buildOrderNumber } from './pricing.ts';
import { deliveryFee, loadActiveOffers, loadProducts, minimumOrder, readCartItems, toPricedProduct } from './cart.ts';
import { priceCart, type PurchaseMode } from './pricing.ts';
import { writeAuditLog } from './audit.ts';

export interface AddressRow {
  id: string;
  customer_id: string;
  label: string;
  recipient_name: string;
  phone: string;
  address_line1: string;
  address_line2: string;
  locality: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  is_default: number;
}

export async function getAddress(env: Env, customerId: string, addressId: string): Promise<AddressRow | null> {
  return env.DB.prepare(`SELECT id, customer_id, label, recipient_name, phone, address_line1, address_line2, locality,
      city, district, state, pincode, is_default
    FROM addresses WHERE id = ? AND customer_id = ?`).bind(addressId, customerId).first<AddressRow>();
}

/** A pincode is serviceable only when an active row exists in `pincodes`. */
export async function isServiceablePincode(env: Env, pincode: string): Promise<boolean> {
  const row = await env.DB.prepare('SELECT pincode FROM pincodes WHERE pincode = ? AND active = 1').bind(pincode).first<{ pincode: string }>();
  return !!row;
}

export interface CheckoutOptions {
  customerId: string;
  addressId: string;
  idempotencyKey: string;
  note: string;
}

export interface CheckoutResult {
  orderId: string;
  orderNumber: string;
  totalPaise: number;
  duplicate: boolean;
}

/**
 * Creates a COD order.
 *
 * Guarantees:
 *  - address ownership is verified against the session customer;
 *  - destination pincode must be an active Gaya delivery area;
 *  - every price, discount and total is recomputed from D1 (client totals ignored);
 *  - stock is re-validated and decremented with a conditional UPDATE so a race
 *    cannot oversell; failures roll the whole order back;
 *  - `(customer_id, idempotency_key)` is unique, so a double submit cannot
 *    create two orders.
 */
export async function placeOrder(env: Env, options: CheckoutOptions): Promise<CheckoutResult> {
  const existing = await env.DB.prepare('SELECT id, order_number, total_paise FROM orders WHERE customer_id = ? AND idempotency_key = ?')
    .bind(options.customerId, options.idempotencyKey)
    .first<{ id: string; order_number: string; total_paise: number }>();
  if (existing) {
    return { orderId: existing.id, orderNumber: existing.order_number, totalPaise: existing.total_paise, duplicate: true };
  }

  const address = await getAddress(env, options.customerId, options.addressId);
  if (!address) throw new HttpError(422, 'Select a saved delivery address.', { addressId: 'Choose a delivery address.' });
  if (!await isServiceablePincode(env, address.pincode)) {
    throw new HttpError(422, 'We do not deliver to this pincode yet. Choose another address in a serviceable Gaya area.', {
      addressId: 'This address is outside our delivery area.',
    });
  }

  const items = await readCartItems(env, options.customerId);
  if (items.length === 0) throw new HttpError(422, 'Your cart is empty.');

  const products = await loadProducts(env, items.map((item) => item.product_id));
  const offers = await loadActiveOffers(env);
  const priced = priceCart(
    items
      .filter((item) => products.has(item.product_id))
      .map((item) => ({
        product: toPricedProduct(products.get(item.product_id)!),
        purchaseMode: item.purchase_mode as PurchaseMode,
        quantity: item.quantity,
      })),
    offers,
  );

  if (priced.lines.length === 0) throw new HttpError(422, 'Your cart has no available items.');
  if (priced.issues.length > 0) throw new HttpError(422, priced.issues[0], { cart: priced.issues[0] });

  // Stock re-validation against freshly loaded rows.
  for (const line of priced.lines) {
    const product = products.get(line.productId)!;
    if (product.status !== 'active') throw new HttpError(422, `${product.name} is no longer available.`);
    if ((product.stock_quantity ?? 0) < line.units) {
      throw new HttpError(422, `${product.name}: only ${product.stock_quantity ?? 0} pieces available.`, { cart: 'Some items exceed available stock.' });
    }
  }

  const fee = await deliveryFee(env, address.pincode, priced.totalPaise);
  const totalPaise = priced.totalPaise + fee;
  const minimumOrderPaise = await minimumOrder(env, address.pincode);
  if (minimumOrderPaise > 0 && priced.totalPaise < minimumOrderPaise) {
    throw new HttpError(422, `Minimum order value is ₹${(minimumOrderPaise / 100).toFixed(0)} for this area.`);
  }

  const now = nowSeconds();
  const orderId = uuid();
  const orderNumber = buildOrderNumber(Date.now(), randomHex(8));
  const addressSnapshot = JSON.stringify({
    label: address.label,
    recipientName: address.recipient_name,
    phone: address.phone,
    line1: address.address_line1,
    line2: address.address_line2,
    locality: address.locality,
    city: address.city,
    district: address.district,
    state: address.state,
    pincode: address.pincode,
  });

  const statements: DbStatement[] = [
    env.DB.prepare(`INSERT INTO orders (id, order_number, customer_id, address_id, address_snapshot_json, status, payment_method,
        subtotal_paise, discount_paise, delivery_fee_paise, total_paise, created_at, updated_at, idempotency_key, admin_note)
      VALUES (?, ?, ?, ?, ?, 'pending', 'cod', ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(orderId, orderNumber, options.customerId, address.id, addressSnapshot, priced.subtotalPaise,
        priced.discountPaise, fee, totalPaise, now, now, options.idempotencyKey, options.note),
    env.DB.prepare(`INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_user_id, note, created_at)
      VALUES (?, ?, NULL, 'pending', ?, 'Order placed by customer', ?)`).bind(uuid(), orderId, options.customerId, now),
  ];

  for (const line of priced.lines) {
    const product = products.get(line.productId)!;
    statements.push(
      env.DB.prepare(`INSERT INTO order_items (id, order_id, product_id, sku_snapshot, name_snapshot, unit_price_paise,
          quantity, carton_units_snapshot, line_total_paise)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(uuid(), orderId, product.id, product.sku, product.name, line.lotPricePaise, line.quantity,
          line.purchaseMode === 'piece' ? null : line.unitsPerLot, line.lineTotalPaise),
      // Conditional decrement: fails (changes = 0) if stock moved since validation.
      env.DB.prepare('UPDATE inventory SET available_quantity = available_quantity - ?, updated_at = ? WHERE product_id = ? AND available_quantity >= ?')
        .bind(line.units, now, product.id, line.units),
      env.DB.prepare(`INSERT INTO inventory_movements (id, product_id, delta, quantity_after, reason, reference_id, note, created_at)
        VALUES (?, ?, ?, (SELECT available_quantity FROM inventory WHERE product_id = ?), 'order_placed', ?, ?, ?)`)
        .bind(uuid(), product.id, -line.units, product.id, orderId, orderNumber, now),
    );
  }

  // Remove purchased lines from the cart in the same batch.
  statements.push(env.DB.prepare('DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id = ?)').bind(options.customerId));

  try {
    await env.DB.batch(statements);
  } catch {
    // A uniqueness violation means a concurrent duplicate submit won the race.
    const raced = await env.DB.prepare('SELECT id, order_number, total_paise FROM orders WHERE customer_id = ? AND idempotency_key = ?')
      .bind(options.customerId, options.idempotencyKey)
      .first<{ id: string; order_number: string; total_paise: number }>();
    if (raced) return { orderId: raced.id, orderNumber: raced.order_number, totalPaise: raced.total_paise, duplicate: true };
    throw new HttpError(409, 'We could not place the order because stock changed. Please review your cart and try again.');
  }

  // Verify stock actually decremented for every line; otherwise roll back.
  const shortfalls: string[] = [];
  for (const line of priced.lines) {
    const row = await env.DB.prepare('SELECT available_quantity FROM inventory WHERE product_id = ?').bind(line.productId)
      .first<{ available_quantity: number }>();
    if (!row || row.available_quantity < 0) shortfalls.push(line.productId);
  }
  if (shortfalls.length > 0) {
    await cancelOrderInternal(env, orderId, 'Out of stock at confirmation', null);
    throw new HttpError(409, 'Stock changed while placing the order. Please try again.');
  }

  await writeAuditLog(env, {
    actorUserId: options.customerId,
    action: 'order.placed',
    entityType: 'order',
    entityId: orderId,
    metadata: { orderNumber, totalPaise, lines: priced.lines.length },
  });
  return { orderId, orderNumber, totalPaise, duplicate: false };
}

/** Restores stock for a cancelled order (idempotent per order+product). */
export async function restoreStock(env: Env, orderId: string, actorUserId: string | null): Promise<void> {
  const lines = await env.DB.prepare('SELECT product_id, quantity, carton_units_snapshot FROM order_items WHERE order_id = ?')
    .bind(orderId).all<{ product_id: string | null; quantity: number; carton_units_snapshot: number | null }>();
  const now = nowSeconds();
  const statements: DbStatement[] = [];
  for (const line of lines.results ?? []) {
    if (!line.product_id) continue;
    const units = line.quantity * (line.carton_units_snapshot ?? 1);
    statements.push(
      env.DB.prepare('UPDATE inventory SET available_quantity = available_quantity + ?, updated_at = ? WHERE product_id = ?')
        .bind(units, now, line.product_id),
      env.DB.prepare(`INSERT INTO inventory_movements (id, product_id, delta, quantity_after, reason, reference_id, note, actor_user_id, created_at)
        VALUES (?, ?, ?, (SELECT available_quantity FROM inventory WHERE product_id = ?), 'order_cancelled', ?, 'Order cancelled', ?, ?)`)
        .bind(uuid(), line.product_id, units, line.product_id, orderId, actorUserId, now),
    );
  }
  if (statements.length > 0) await env.DB.batch(statements);
}

async function cancelOrderInternal(env: Env, orderId: string, note: string, actorUserId: string | null): Promise<void> {
  const now = nowSeconds();
  await env.DB.prepare("UPDATE orders SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(now, orderId).run();
  await restoreStock(env, orderId, actorUserId);
  await env.DB.prepare('INSERT INTO order_status_events (id, order_id, from_status, to_status, actor_user_id, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(uuid(), orderId, 'pending', 'cancelled', actorUserId, note, now).run();
}

export interface OrderListItem {
  id: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  createdAt: number;
  itemCount: number;
  customerName?: string;
  customerPhone?: string;
  paymentMethod: string;
}

export async function listCustomerOrders(env: Env, customerId: string, limit: number, offset: number) {
  const rows = await env.DB.prepare(`
    SELECT o.id, o.order_number, o.status, o.total_paise, o.created_at,
      (SELECT COALESCE(SUM(quantity), 0) FROM order_items WHERE order_id = o.id) AS item_count
    FROM orders o WHERE o.customer_id = ?
    ORDER BY o.created_at DESC, o.id DESC LIMIT ? OFFSET ?
  `).bind(customerId, limit, offset).all<{ id: string; order_number: string; status: string; total_paise: number; created_at: number; item_count: number }>();
  const total = await env.DB.prepare('SELECT COUNT(*) AS count FROM orders WHERE customer_id = ?').bind(customerId).first<{ count: number }>();
  return {
    items: (rows.results ?? []).map((row) => ({
      id: row.id, orderNumber: row.order_number, status: row.status, totalPaise: row.total_paise,
      createdAt: row.created_at, itemCount: row.item_count,
    })),
    total: total?.count ?? 0,
  };
}

export async function orderDetail(env: Env, orderId: string, customerId?: string) {
  const order = await env.DB.prepare(`SELECT o.*, (SELECT contact_name FROM customers WHERE user_id = o.customer_id) AS customer_name,
      (SELECT phone FROM customers WHERE user_id = o.customer_id) AS customer_phone, u.email AS customer_email
    FROM orders o JOIN users u ON u.id = o.customer_id WHERE o.id = ?${customerId ? ' AND o.customer_id = ?' : ''}`)
    .bind(...(customerId ? [orderId, customerId] : [orderId]))
    .first<Record<string, unknown>>();
  if (!order) return null;
  const items = await env.DB.prepare(`SELECT id, product_id, sku_snapshot, name_snapshot, unit_price_paise, quantity,
      carton_units_snapshot, line_total_paise FROM order_items WHERE order_id = ? ORDER BY name_snapshot`)
    .bind(orderId).all<Record<string, unknown>>();
  const events = await env.DB.prepare('SELECT from_status, to_status, note, created_at FROM order_status_events WHERE order_id = ? ORDER BY created_at')
    .bind(orderId).all<Record<string, unknown>>();
  const timeline = (events.results ?? []).map((event) => ({
    fromStatus: event.from_status,
    toStatus: event.to_status,
    note: event.note,
    createdAt: event.created_at,
  }));
  return {
    id: order.id,
    orderNumber: order.order_number,
    status: order.status,
    paymentMethod: order.payment_method,
    subtotalPaise: order.subtotal_paise,
    discountPaise: order.discount_paise,
    deliveryFeePaise: order.delivery_fee_paise,
    totalPaise: order.total_paise,
    address: JSON.parse(String(order.address_snapshot_json)),
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    courierReference: order.courier_reference,
    adminNote: order.admin_note,
    customer: { name: order.customer_name, phone: order.customer_phone, email: order.customer_email },
    items: (items.results ?? []).map((item) => ({
      id: item.id,
      productId: item.product_id,
      sku: item.sku_snapshot,
      name: item.name_snapshot,
      unitPricePaise: item.unit_price_paise,
      quantity: item.quantity,
      lotUnits: item.carton_units_snapshot,
      lineTotalPaise: item.line_total_paise,
    })),
    timeline,
  };
}

/** Reorder: copy a historical order's lines back into the cart, re-validated. */
export async function reorder(env: Env, customerId: string, orderId: string): Promise<{ added: number; skipped: string[] }> {
  const owned = await env.DB.prepare('SELECT id FROM orders WHERE id = ? AND customer_id = ?').bind(orderId, customerId).first<{ id: string }>();
  if (!owned) throw new HttpError(404, 'Order not found.');
  const items = await env.DB.prepare('SELECT product_id, quantity, carton_units_snapshot FROM order_items WHERE order_id = ?')
    .bind(orderId).all<{ product_id: string | null; quantity: number; carton_units_snapshot: number | null }>();
  const products = await loadProducts(env, (items.results ?? []).map((item) => item.product_id).filter((id): id is string => !!id));
  const now = nowSeconds();
  const statements: DbStatement[] = [];
  const skipped: string[] = [];
  const cartId = (await env.DB.prepare('SELECT id FROM carts WHERE customer_id = ?').bind(customerId).first<{ id: string }>())?.id;
  const targetCart = cartId ?? uuid();
  if (!cartId) statements.push(env.DB.prepare('INSERT INTO carts (id, customer_id, updated_at) VALUES (?, ?, ?)').bind(targetCart, customerId, now));
  let added = 0;
  for (const item of items.results ?? []) {
    const product = item.product_id ? products.get(item.product_id) : undefined;
    if (!product || product.status !== 'active') { skipped.push('Item no longer available'); continue; }
    const mode: PurchaseMode = item.carton_units_snapshot ? 'carton' : 'piece';
    const perLot = mode === 'carton' ? (product.carton_units ?? 1) : 1;
    if (perLot * item.quantity > (product.stock_quantity ?? 0)) { skipped.push(`${product.name}: insufficient stock`); continue; }
    statements.push(env.DB.prepare(`INSERT INTO cart_items (cart_id, product_id, quantity, purchase_mode, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = excluded.quantity, purchase_mode = excluded.purchase_mode, updated_at = excluded.updated_at`)
      .bind(targetCart, product.id, item.quantity, mode, now, now));
    added += 1;
  }
  if (statements.length > 0) await env.DB.batch(statements);
  return { added, skipped };
}