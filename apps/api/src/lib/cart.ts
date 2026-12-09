import type { Env } from '../types.ts';
import type { DbStatement } from '../../../../packages/shared/src/db.ts';
import { nowSeconds, uuid, HttpError } from '../http.ts';
import { priceCart, type PricingOffer, type PricedProduct, type PurchaseMode } from './pricing.ts';
import { toProductCard } from './catalog.ts';
import type { ProductRow } from '../types.ts';

/** Loads currently active, in-window offers as pricing rules. */
export async function loadActiveOffers(env: Env, now = nowSeconds()): Promise<PricingOffer[]> {
  const rows = await env.DB.prepare(`
    SELECT id, name, offer_type, value, apply_to, target_id, min_quantity, carton_only, priority
    FROM offers
    WHERE active = 1
      AND (starts_at IS NULL OR starts_at <= ?)
      AND (ends_at IS NULL OR ends_at >= ?)
    ORDER BY priority DESC
  `).bind(now, now).all<{
    id: string; name: string; offer_type: 'percentage' | 'fixed'; value: number;
    apply_to: 'cart' | 'product' | 'brand' | 'category'; target_id: string | null;
    min_quantity: number; carton_only: number; priority: number;
  }>();
  return (rows.results ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    offerType: row.offer_type,
    value: row.value,
    applyTo: row.apply_to,
    targetId: row.target_id,
    minQuantity: row.min_quantity,
    cartonOnly: row.carton_only === 1,
    priority: row.priority,
  }));
}

export function toPricedProduct(row: ProductRow): PricedProduct {
  return {
    id: row.id,
    name: row.name,
    piecePricePaise: row.piece_price_paise,
    boxPricePaise: row.box_price_paise,
    boxUnits: row.box_units,
    cartonPricePaise: row.carton_price_paise,
    cartonUnits: row.carton_units,
    minimumQuantity: row.minimum_quantity,
    brandId: row.brand_id,
    categoryId: row.category_id,
  };
}

const CART_PRODUCT_SQL = `
  SELECT p.id, p.sku, p.name, p.slug, p.description, p.category_id, p.subcategory_id, p.brand_id,
    p.barcode, p.mrp_paise, p.piece_price_paise, p.box_price_paise, p.box_units,
    p.carton_price_paise, p.carton_units, p.minimum_quantity, p.status, p.unit_label,
    p.pack_size, p.is_featured, p.created_at, p.updated_at,
    COALESCE(i.available_quantity, 0) AS stock_quantity,
    COALESCE(i.low_stock_threshold, 0) AS low_stock_threshold,
    c.name AS category_name, c.slug AS category_slug,
    b.name AS brand_name, b.slug AS brand_slug,
    (SELECT pi.object_key FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.created_at LIMIT 1) AS image_key
  FROM products p
  LEFT JOIN inventory i ON i.product_id = p.id
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN brands b ON b.id = p.brand_id`;

export async function loadProducts(env: Env, ids: string[]): Promise<Map<string, ProductRow>> {
  if (ids.length === 0) return new Map();
  const unique = [...new Set(ids)].slice(0, 200);
  const placeholders = unique.map(() => '?').join(', ');
  const rows = await env.DB.prepare(`${CART_PRODUCT_SQL} WHERE p.id IN (${placeholders})`).bind(...unique).all<ProductRow>();
  return new Map((rows.results ?? []).map((row) => [row.id, row]));
}

async function ensureCart(env: Env, customerId: string): Promise<string> {
  const existing = await env.DB.prepare('SELECT id FROM carts WHERE customer_id = ?').bind(customerId).first<{ id: string }>();
  if (existing) return existing.id;
  const id = uuid();
  await env.DB.prepare('INSERT INTO carts (id, customer_id, updated_at) VALUES (?, ?, ?)')
    .bind(id, customerId, nowSeconds())
    .run();
  return id;
}

interface StoredCartItem {
  product_id: string;
  quantity: number;
  purchase_mode: PurchaseMode;
}

export async function readCartItems(env: Env, customerId: string): Promise<StoredCartItem[]> {
  const rows = await env.DB.prepare(`
    SELECT ci.product_id, ci.quantity, ci.purchase_mode
    FROM cart_items ci JOIN carts c ON c.id = ci.cart_id
    WHERE c.customer_id = ?
    ORDER BY ci.created_at ASC, ci.product_id ASC
  `).bind(customerId).all<StoredCartItem>();
  return rows.results ?? [];
}

export interface CartView {
  lines: unknown[];
  issues: string[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  itemCount: number;
  cartOfferName: string | null;
  minimumOrderPaise: number;
  meetsMinimumOrder: boolean;
}

/**
 * Recompute a cart entirely from database state. `minimumOrderPaise` is the
 * strictest (highest) requirement across the given delivery pincode and the
 * global delivery settings.
 */
export async function viewCart(env: Env, customerId: string, pincode?: string | null): Promise<CartView> {
  const items = await readCartItems(env, customerId);
  if (items.length === 0) {
    const minimumOrderPaise = await minimumOrder(env, pincode);
    return {
      lines: [], issues: [], subtotalPaise: 0, discountPaise: 0, totalPaise: 0,
      itemCount: 0, cartOfferName: null, minimumOrderPaise, meetsMinimumOrder: false,
    };
  }
  const products = await loadProducts(env, items.map((item) => item.product_id));
  const offers = await loadActiveOffers(env);
  const issues: string[] = [];
  const inputLines = [];

  for (const item of items) {
    const product = products.get(item.product_id);
    if (!product || product.status !== 'active') {
      issues.push('An item in your cart is no longer available and will be removed.');
      continue;
    }
    const stock = product.stock_quantity ?? 0;
    const units = item.purchase_mode === 'carton'
      ? (product.carton_units ?? 1) * item.quantity
      : item.purchase_mode === 'box' ? (product.box_units ?? 1) * item.quantity : item.quantity;
    if (stock < units) {
      issues.push(`${product.name}: only ${stock} pieces available. Reduce the quantity to continue.`);
    }
    inputLines.push({ product: toPricedProduct(product), purchaseMode: item.purchase_mode, quantity: item.quantity });
  }

  const priced = priceCart(inputLines, offers);
  issues.push(...priced.issues);

  const lines = priced.lines.map((line) => {
    const product = products.get(line.productId)!;
    return {
      ...line,
      card: toProductCard(product),
      name: product.name,
      slug: product.slug,
      sku: product.sku,
      stockQuantity: product.stock_quantity ?? 0,
      imageKey: product.image_key,
    };
  });

  const minimumOrderPaise = await minimumOrder(env, pincode);
  return {
    lines,
    issues: [...new Set(issues)],
    subtotalPaise: priced.subtotalPaise,
    discountPaise: priced.discountPaise,
    totalPaise: priced.totalPaise,
    itemCount: priced.lines.reduce((sum, line) => sum + line.quantity, 0),
    cartOfferName: priced.cartOfferName,
    minimumOrderPaise,
    meetsMinimumOrder: priced.totalPaise >= minimumOrderPaise && priced.totalPaise > 0,
  };
}

export async function minimumOrder(env: Env, pincode?: string | null): Promise<number> {
  let minimum = 0;
  const setting = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'delivery'").first<{ value_json: string }>();
  if (setting) {
    try {
      const value = JSON.parse(setting.value_json) as { minimumOrderPaise?: number };
      if (Number.isFinite(value.minimumOrderPaise)) minimum = Math.max(minimum, Number(value.minimumOrderPaise));
    } catch { /* ignore malformed settings */ }
  }
  if (pincode) {
    const row = await env.DB.prepare('SELECT minimum_order_paise, delivery_fee_paise FROM pincodes WHERE pincode = ? AND active = 1')
      .bind(pincode).first<{ minimum_order_paise: number; delivery_fee_paise: number }>();
    if (row) minimum = Math.max(minimum, row.minimum_order_paise);
  }
  return minimum;
}

export async function deliveryFee(env: Env, pincode: string, subtotalPaise: number): Promise<number> {
  const row = await env.DB.prepare('SELECT delivery_fee_paise FROM pincodes WHERE pincode = ? AND active = 1')
    .bind(pincode).first<{ delivery_fee_paise: number }>();
  let fee = row?.delivery_fee_paise ?? 0;
  const setting = await env.DB.prepare("SELECT value_json FROM settings WHERE key = 'delivery'").first<{ value_json: string }>();
  if (setting) {
    try {
      const value = JSON.parse(setting.value_json) as { freeAbovePaise?: number; defaultFeePaise?: number };
      if (fee === 0 && Number.isFinite(value.defaultFeePaise)) fee = Number(value.defaultFeePaise);
      if (Number.isFinite(value.freeAbovePaise) && value.freeAbovePaise! > 0 && subtotalPaise >= value.freeAbovePaise!) fee = 0;
    } catch { /* ignore malformed settings */ }
  }
  return Math.max(0, fee);
}

/** Adds or increments a cart line. Enforces MOQ and stock before writing. */
export async function addToCart(env: Env, customerId: string, productId: string, mode: PurchaseMode, quantity: number): Promise<void> {
  const products = await loadProducts(env, [productId]);
  const product = products.get(productId);
  if (!product || product.status !== 'active') throw new HttpError(404, 'This product is not available.');
  const perLot = mode === 'carton' ? product.carton_units : mode === 'box' ? product.box_units : 1;
  const lotPrice = mode === 'carton' ? product.carton_price_paise : mode === 'box' ? product.box_price_paise : product.piece_price_paise;
  if (!perLot || !lotPrice) throw new HttpError(422, 'That purchase option is not available for this product.');
  const units = quantity * perLot;
  if (units < product.minimum_quantity) {
    throw new HttpError(422, `${product.name} needs at least ${product.minimum_quantity} pieces.`, { quantity: `Minimum order is ${product.minimum_quantity} pieces.` });
  }
  const stock = product.stock_quantity ?? 0;
  if (units > stock) {
    throw new HttpError(422, `Only ${stock} pieces are in stock.`, { quantity: `Only ${stock} pieces available.` });
  }

  const cartId = await ensureCart(env, customerId);
  await env.DB.prepare(`
    INSERT INTO cart_items (cart_id, product_id, quantity, purchase_mode, updated_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = excluded.quantity, purchase_mode = excluded.purchase_mode, updated_at = excluded.updated_at
  `).bind(cartId, productId, quantity, mode, nowSeconds(), nowSeconds()).run();
  await env.DB.prepare('UPDATE carts SET updated_at = ? WHERE id = ?').bind(nowSeconds(), cartId).run();
}

export async function updateCartItem(env: Env, customerId: string, productId: string, quantity: number, mode?: PurchaseMode): Promise<void> {
  const cart = await env.DB.prepare('SELECT id FROM carts WHERE customer_id = ?').bind(customerId).first<{ id: string }>();
  if (!cart) return;
  if (quantity === 0) {
    await env.DB.prepare('DELETE FROM cart_items WHERE cart_id = ? AND product_id = ?').bind(cart.id, productId).run();
    return;
  }
  const products = await loadProducts(env, [productId]);
  const product = products.get(productId);
  if (!product) throw new HttpError(404, 'This product is no longer available.');
  const nextMode = mode ?? (await env.DB.prepare('SELECT purchase_mode FROM cart_items WHERE cart_id = ? AND product_id = ?')
    .bind(cart.id, productId).first<{ purchase_mode: PurchaseMode }>())?.purchase_mode ?? 'piece';
  const perLot = nextMode === 'carton' ? product.carton_units : nextMode === 'box' ? product.box_units : 1;
  if (!perLot) throw new HttpError(422, 'That purchase option is not available for this product.');
  const units = quantity * perLot;
  if (units < product.minimum_quantity) {
    throw new HttpError(422, `Minimum order for ${product.name} is ${product.minimum_quantity} pieces.`, { quantity: `Minimum ${product.minimum_quantity} pieces.` });
  }
  if (units > (product.stock_quantity ?? 0)) {
    throw new HttpError(422, `Only ${product.stock_quantity ?? 0} pieces are in stock.`, { quantity: 'Exceeds available stock.' });
  }
  await env.DB.prepare('UPDATE cart_items SET quantity = ?, purchase_mode = ?, updated_at = ? WHERE cart_id = ? AND product_id = ?')
    .bind(quantity, nextMode, nowSeconds(), cart.id, productId).run();
}

export async function removeCartItem(env: Env, customerId: string, productId: string): Promise<void> {
  await env.DB.prepare(`DELETE FROM cart_items WHERE product_id = ? AND cart_id IN (SELECT id FROM carts WHERE customer_id = ?)`)
    .bind(productId, customerId).run();
}

export async function clearCart(env: Env, customerId: string): Promise<void> {
  await env.DB.prepare('DELETE FROM cart_items WHERE cart_id IN (SELECT id FROM carts WHERE customer_id = ?)')
    .bind(customerId).run();
}

/** Merge a guest cart into the customer cart after sign-in. */
export async function mergeGuestCart(env: Env, customerId: string, items: { productId: string; quantity: number; purchaseMode: PurchaseMode }[]): Promise<void> {
  const cartId = await ensureCart(env, customerId);
  const now = nowSeconds();
  const statements: DbStatement[] = [];
  for (const item of items.slice(0, 100)) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) continue;
    const mode: PurchaseMode = ['piece', 'box', 'carton'].includes(item.purchaseMode) ? item.purchaseMode : 'piece';
    statements.push(env.DB.prepare(`
      INSERT INTO cart_items (cart_id, product_id, quantity, purchase_mode, updated_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = MAX(cart_items.quantity, excluded.quantity), purchase_mode = excluded.purchase_mode, updated_at = excluded.updated_at
    `).bind(cartId, item.productId, item.quantity, mode, now, now));
  }
  if (statements.length > 0) await env.DB.batch(statements);
}
