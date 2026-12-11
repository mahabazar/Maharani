import type { Env, ProductRow } from '../types.ts';
import { nowSeconds, randomHex, uuid, slugify, HttpError } from '../http.ts';

export interface ProductInput {
  name: string;
  sku: string;
  slug?: string;
  description: string;
  brandId: string | null;
  categoryId: string | null;
  subcategoryId: string | null;
  barcode: string | null;
  unitLabel: string;
  packSize: string;
  mrpPaise: number;
  piecePricePaise: number;
  boxPricePaise: number | null;
  boxUnits: number | null;
  cartonPricePaise: number | null;
  cartonUnits: number | null;
  minimumQuantity: number;
  stockQuantity: number;
  lowStockThreshold: number;
  status: 'active' | 'inactive' | 'draft';
  isFeatured: boolean;
}

/* ---------------------------- shared SQL --------------------------------- */

const PRODUCT_SELECT = `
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

export function toProductCard(row: ProductRow) {
  const stock = row.stock_quantity ?? 0;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    sku: row.sku,
    unitLabel: row.unit_label,
    packSize: row.pack_size,
    mrpPaise: row.mrp_paise,
    piecePricePaise: row.piece_price_paise,
    boxPricePaise: row.box_price_paise,
    boxUnits: row.box_units,
    cartonPricePaise: row.carton_price_paise,
    cartonUnits: row.carton_units,
    minimumQuantity: row.minimum_quantity,
    stockQuantity: stock,
    inStock: stock > 0,
    lowStock: stock > 0 && stock <= (row.low_stock_threshold ?? 0),
    isFeatured: row.is_featured === 1,
    brand: row.brand_name ? { id: row.brand_id ?? '', name: row.brand_name, slug: row.brand_slug ?? '' } : null,
    category: row.category_name ? { id: row.category_id ?? '', name: row.category_name, slug: row.category_slug ?? '' } : null,
    image: row.image_key ? { id: row.image_key, objectKey: row.image_key, altText: row.name } : null,
  };
}

export interface ProductListFilters {
  q?: string;
  category?: string;
  brand?: string;
  status?: string;
  featured?: boolean;
  inStock?: boolean;
  sort?: string;
  limit: number;
  offset: number;
  includeInactive?: boolean;
}

/** Builds a parameterized WHERE clause. Never interpolates user input. */
function buildFilters(filters: ProductListFilters): { where: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  if (!filters.includeInactive) {
    clauses.push("p.status = 'active'");
  } else if (filters.status) {
    clauses.push('p.status = ?');
    params.push(filters.status);
  }
  if (filters.category) {
    clauses.push('(p.category_id = ? OR c.slug = ? OR c.parent_id = (SELECT id FROM categories WHERE slug = ?))');
    params.push(filters.category, filters.category, filters.category);
  }
  if (filters.brand) {
    clauses.push('(p.brand_id = ? OR b.slug = ?)');
    params.push(filters.brand, filters.brand);
  }
  if (filters.featured) clauses.push('p.is_featured = 1');
  if (filters.inStock) clauses.push('COALESCE(i.available_quantity, 0) > 0');
  if (filters.q) {
    // Substring match over the precomputed search_text column, which keeps
    // 2,000+ product search predictable on D1 without scanning descriptions.
    clauses.push('(p.search_text LIKE ? OR UPPER(p.sku) LIKE ?)');
    const term = `%${filters.q.toLowerCase().replace(/[%_]/gu, ' ')}%`;
    params.push(term, `%${filters.q.toUpperCase().replace(/[%_]/gu, ' ')}%`);
  }
  return { where: clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '', params };
}

function orderBy(sort?: string, includeInactive = false): string {
  switch (sort) {
    case 'price_asc': return ' ORDER BY p.piece_price_paise ASC, p.name ASC';
    case 'price_desc': return ' ORDER BY p.piece_price_paise DESC, p.name ASC';
    case 'name_asc': return ' ORDER BY p.name ASC, p.id ASC';
    case 'name_desc': return ' ORDER BY p.name DESC, p.id ASC';
    case 'newest': return ' ORDER BY p.created_at DESC, p.id DESC';
    default:
      return includeInactive
        ? ' ORDER BY p.updated_at DESC, p.id DESC'
        : ' ORDER BY p.is_featured DESC, p.updated_at DESC, p.id DESC';
  }
}

export async function listProducts(env: Env, filters: ProductListFilters) {
  const { where, params } = buildFilters(filters);
  const rows = await env.DB.prepare(`${PRODUCT_SELECT}${where}${orderBy(filters.sort, filters.includeInactive)} LIMIT ? OFFSET ?`)
    .bind(...params, filters.limit, filters.offset)
    .all<ProductRow>();
  const total = await env.DB.prepare(`SELECT COUNT(*) AS count FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      LEFT JOIN inventory i ON i.product_id = p.id${where}`)
    .bind(...params)
    .first<{ count: number }>();
  return { items: (rows.results ?? []).map(toProductCard), total: total?.count ?? 0 };
}

export async function getProductBySlug(env: Env, slug: string, includeInactive = false) {
  const row = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.slug = ?${includeInactive ? '' : " AND p.status = 'active'"}`)
    .bind(slug)
    .first<ProductRow>();
  if (!row) return null;
  return row;
}

export async function getProductById(env: Env, id: string) {
  return env.DB.prepare(`${PRODUCT_SELECT} WHERE p.id = ?`).bind(id).first<ProductRow>();
}

export async function productImages(env: Env, productId: string) {
  // `secure_url` is stored at upload time (migration 0004), so rendering never
  // has to build a CDN URL or reach a third party at request time.
  const rows = await env.DB.prepare(`SELECT id, object_key, alt_text, secure_url, width, height
      FROM product_images WHERE product_id = ? ORDER BY sort_order, created_at`)
    .bind(productId)
    .all<{ id: string; object_key: string; alt_text: string; secure_url: string | null; width: number | null; height: number | null }>();
  return (rows.results ?? []).map((row) => ({
    id: row.id,
    objectKey: row.object_key,
    altText: row.alt_text,
    url: row.secure_url,
    width: row.width,
    height: row.height,
  }));
}

export async function relatedProducts(env: Env, row: ProductRow, limit = 6) {
  if (!row.category_id) return [];
  const rows = await env.DB.prepare(`${PRODUCT_SELECT} WHERE p.category_id = ? AND p.id <> ? AND p.status = 'active' ORDER BY p.updated_at DESC LIMIT ?`)
    .bind(row.category_id, row.id, limit)
    .all<ProductRow>();
  return (rows.results ?? []).map(toProductCard);
}

/* ------------------------- write-side maintenance ------------------------ */

export function buildSearchText(input: Pick<ProductInput, 'name' | 'sku' | 'packSize' | 'barcode' | 'description'>, brandName?: string | null, categoryName?: string | null): string {
  return [input.name, input.sku, input.packSize, input.barcode ?? '', brandName ?? '', categoryName ?? '', input.description]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .slice(0, 2000);
}

async function lookupNames(env: Env, input: ProductInput) {
  const brand = input.brandId
    ? await env.DB.prepare('SELECT name FROM brands WHERE id = ?').bind(input.brandId).first<{ name: string }>()
    : null;
  const category = input.categoryId
    ? await env.DB.prepare('SELECT name FROM categories WHERE id = ?').bind(input.categoryId).first<{ name: string }>()
    : null;
  return { brandName: brand?.name ?? null, categoryName: category?.name ?? null };
}

async function validateRelations(env: Env, input: ProductInput): Promise<void> {
  if (input.brandId) {
    const brand = await env.DB.prepare('SELECT id FROM brands WHERE id = ?').bind(input.brandId).first<{ id: string }>();
    if (!brand) throw new HttpError(422, 'Selected brand no longer exists.', { brandId: 'Select a valid brand.' });
  }
  if (input.categoryId) {
    const category = await env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(input.categoryId).first<{ id: string }>();
    if (!category) throw new HttpError(422, 'Selected category no longer exists.', { categoryId: 'Select a valid category.' });
  }
  if (input.subcategoryId) {
    const sub = await env.DB.prepare('SELECT id, parent_id FROM categories WHERE id = ?').bind(input.subcategoryId).first<{ id: string; parent_id: string | null }>();
    if (!sub) throw new HttpError(422, 'Selected subcategory no longer exists.', { subcategoryId: 'Select a valid subcategory.' });
    if (sub.parent_id !== input.categoryId) {
      throw new HttpError(422, 'The subcategory does not belong to the selected category.', { subcategoryId: 'Choose a matching subcategory.' });
    }
  }
  if (input.barcode) {
    const clash = await env.DB.prepare('SELECT id FROM products WHERE barcode = ?').bind(input.barcode).first<{ id: string }>();
    if (clash) throw new HttpError(409, 'Another product already uses this barcode.', { barcode: 'Barcode already in use.' });
  }
}

async function uniqueSlug(env: Env, base: string, excludeId?: string): Promise<string> {
  const root = slugify(base) || `product-${randomHex(4)}`;
  let candidate = root;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const clash = await env.DB.prepare('SELECT id FROM products WHERE slug = ? AND id <> ?')
      .bind(candidate, excludeId ?? '')
      .first<{ id: string }>();
    if (!clash) return candidate;
    candidate = `${root}-${randomHex(2)}`;
  }
  throw new HttpError(409, 'Could not generate a unique product slug.', { name: 'Use a different product name.' });
}

export async function createProduct(env: Env, input: ProductInput): Promise<{ id: string; slug: string }> {
  await validateRelations(env, input);
  const skuClash = await env.DB.prepare('SELECT id FROM products WHERE sku = ? COLLATE NOCASE').bind(input.sku).first<{ id: string }>();
  if (skuClash) throw new HttpError(409, 'Another product already uses this SKU.', { sku: 'SKU already in use.' });
  const slug = await uniqueSlug(env, input.slug || input.name);
  const { brandName, categoryName } = await lookupNames(env, input);
  const searchText = buildSearchText(input, brandName, categoryName);
  const id = uuid();
  const now = nowSeconds();

  await env.DB.batch([
    env.DB.prepare(`INSERT INTO products (id, sku, name, slug, description, category_id, subcategory_id, brand_id, barcode,
        mrp_paise, piece_price_paise, box_price_paise, box_units, carton_price_paise, carton_units, minimum_quantity,
        status, unit_label, pack_size, is_featured, search_text, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, input.sku, input.name, slug, input.description, input.categoryId, input.subcategoryId, input.brandId,
        input.barcode, input.mrpPaise, input.piecePricePaise, input.boxPricePaise, input.boxUnits,
        input.cartonPricePaise, input.cartonUnits, input.minimumQuantity, input.status, input.unitLabel,
        input.packSize, input.isFeatured ? 1 : 0, searchText, now, now),
    env.DB.prepare('INSERT INTO inventory (product_id, available_quantity, low_stock_threshold, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(product_id) DO UPDATE SET available_quantity = excluded.available_quantity, low_stock_threshold = excluded.low_stock_threshold, updated_at = excluded.updated_at')
      .bind(id, input.stockQuantity, input.lowStockThreshold, now),
    env.DB.prepare('INSERT INTO inventory_movements (id, product_id, delta, quantity_after, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uuid(), id, input.stockQuantity, input.stockQuantity, 'received', 'Opening stock', now),
  ]);
  return { id, slug };
}

export async function updateProduct(env: Env, id: string, input: ProductInput): Promise<{ id: string; slug: string }> {
  const existing = await getProductById(env, id);
  if (!existing) throw new HttpError(404, 'Product not found.');
  await validateRelations(env, input);
  const skuClash = await env.DB.prepare('SELECT id FROM products WHERE sku = ? COLLATE NOCASE AND id <> ?').bind(input.sku, id).first<{ id: string }>();
  if (skuClash) throw new HttpError(409, 'Another product already uses this SKU.', { sku: 'SKU already in use.' });
  const slug = input.slug && slugify(input.slug) !== existing.slug ? await uniqueSlug(env, input.slug, id) : existing.slug;
  const { brandName, categoryName } = await lookupNames(env, input);
  const searchText = buildSearchText(input, brandName, categoryName);
  const now = nowSeconds();
  const stockDelta = input.stockQuantity - (existing.stock_quantity ?? 0);

  const statements = [
    env.DB.prepare(`UPDATE products SET sku = ?, name = ?, slug = ?, description = ?, category_id = ?, subcategory_id = ?,
        brand_id = ?, barcode = ?, mrp_paise = ?, piece_price_paise = ?, box_price_paise = ?, box_units = ?,
        carton_price_paise = ?, carton_units = ?, minimum_quantity = ?, status = ?, unit_label = ?, pack_size = ?,
        is_featured = ?, search_text = ?, updated_at = ?
      WHERE id = ?`)
      .bind(input.sku, input.name, slug, input.description, input.categoryId, input.subcategoryId, input.brandId,
        input.barcode, input.mrpPaise, input.piecePricePaise, input.boxPricePaise, input.boxUnits,
        input.cartonPricePaise, input.cartonUnits, input.minimumQuantity, input.status, input.unitLabel,
        input.packSize, input.isFeatured ? 1 : 0, searchText, now, id),
    env.DB.prepare('UPDATE inventory SET available_quantity = ?, low_stock_threshold = ?, updated_at = ? WHERE product_id = ?')
      .bind(input.stockQuantity, input.lowStockThreshold, now, id),
  ];
  if (stockDelta !== 0) {
    statements.push(env.DB.prepare('INSERT INTO inventory_movements (id, product_id, delta, quantity_after, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(uuid(), id, stockDelta, input.stockQuantity, 'adjustment', 'Product edit', now));
  }
  await env.DB.batch(statements);
  return { id, slug };
}

/** Soft delete: catalog entities are deactivated, never hard-deleted. */
export async function setProductStatus(env: Env, id: string, status: 'active' | 'inactive' | 'draft'): Promise<void> {
  const result = await env.DB.prepare('UPDATE products SET status = ?, updated_at = ? WHERE id = ?').bind(status, nowSeconds(), id).run();
  if (!result.meta.changes) throw new HttpError(404, 'Product not found.');
}

export async function adjustStock(env: Env, productId: string, delta: number, reason: string, note: string, actorUserId: string) {
  const current = await env.DB.prepare('SELECT available_quantity FROM inventory WHERE product_id = ?').bind(productId).first<{ available_quantity: number }>();
  if (!current) throw new HttpError(404, 'Inventory record not found for this product.');
  const next = current.available_quantity + delta;
  if (next < 0) throw new HttpError(422, 'Stock cannot go below zero.', { delta: 'Adjustment exceeds available stock.' });
  const now = nowSeconds();
  await env.DB.batch([
    env.DB.prepare('UPDATE inventory SET available_quantity = ?, updated_at = ? WHERE product_id = ?').bind(next, now, productId),
    env.DB.prepare('INSERT INTO inventory_movements (id, product_id, delta, quantity_after, reason, note, actor_user_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(uuid(), productId, delta, next, reason, note, actorUserId, now),
  ]);
  return next;
}
