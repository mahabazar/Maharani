import type { Env, ProductRow } from '../types.ts';
import { fail, json, readPagination } from '../http.ts';
import {
  getProductBySlug,
  listProducts,
  productImages,
  relatedProducts,
  toProductCard,
} from '../lib/catalog.ts';
import { nowSeconds } from '../http.ts';

interface CategoryRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  parent_id: string | null;
  image_object_key: string | null;
  sort_order: number;
}

interface BrandRow {
  id: string;
  name: string;
  slug: string;
  logo_object_key: string | null;
  description: string;
}

/** Active categories with product counts, nested as parent -> children. */
export async function listCategories(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(`
    SELECT c.id, c.name, c.slug, c.description, c.parent_id, c.image_object_key, c.sort_order,
      (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'active') AS product_count
    FROM categories c
    WHERE c.status = 'active'
    ORDER BY c.sort_order ASC, c.name ASC
  `).all<CategoryRow & { product_count: number }>();

  const all = (rows.results ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    parentId: row.parent_id,
    imageKey: row.image_object_key,
    sortOrder: row.sort_order,
    productCount: row.product_count,
    children: [] as unknown[],
  }));
  const byId = new Map(all.map((category) => [category.id, category]));
  const roots: typeof all = [];
  for (const category of all) {
    if (category.parentId && byId.has(category.parentId)) byId.get(category.parentId)!.children.push(category);
    else roots.push(category);
  }
  return json({ items: roots, flat: all });
}

export async function listBrands(env: Env): Promise<Response> {
  const rows = await env.DB.prepare(`
    SELECT b.id, b.name, b.slug, b.logo_object_key, b.description,
      (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id AND p.status = 'active') AS product_count
    FROM brands b
    WHERE b.status = 'active'
    ORDER BY b.sort_order ASC, b.name ASC
  `).all<BrandRow & { product_count: number }>();
  return json({
    items: (rows.results ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      slug: row.slug,
      logoKey: row.logo_object_key,
      description: row.description,
      productCount: row.product_count,
    })),
  });
}

export async function listProductCards(env: Env, url: URL, options: { includeInactive?: boolean; status?: string } = {}): Promise<Response> {
  const { page, pageSize, offset } = readPagination(url, 24, 60);
  const filters = {
    q: url.searchParams.get('q')?.trim().slice(0, 80) || undefined,
    category: url.searchParams.get('category')?.trim().slice(0, 80) || undefined,
    brand: url.searchParams.get('brand')?.trim().slice(0, 80) || undefined,
    sort: url.searchParams.get('sort') ?? undefined,
    featured: url.searchParams.get('featured') === '1',
    inStock: url.searchParams.get('inStock') === '1',
    status: options.status,
    includeInactive: options.includeInactive,
    limit: pageSize,
    offset,
  };
  const { items, total } = await listProducts(env, filters);
  return json({ items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) });
}

export async function productDetail(env: Env, slug: string): Promise<Response> {
  const row = await getProductBySlug(env, slug);
  if (!row) return fail('Product not found.', 404);
  const [images, related, offers] = await Promise.all([
    productImages(env, row.id),
    relatedProducts(env, row),
    activeOffersFor(env, row),
  ]);
  return json({
    ...toProductCard(row as ProductRow),
    description: row.description,
    barcode: row.barcode,
    status: row.status,
    images,
    offers,
    related,
  });
}

/** Offers that could apply to a product (product/brand/category/targetless). */
async function activeOffersFor(env: Env, row: ProductRow) {
  const now = nowSeconds();
  const result = await env.DB.prepare(`
    SELECT id, name, title, offer_type, value, apply_to, target_id, min_quantity, carton_only, starts_at, ends_at
    FROM offers
    WHERE active = 1
      AND (starts_at IS NULL OR starts_at <= ?)
      AND (ends_at IS NULL OR ends_at >= ?)
      AND (
        (apply_to = 'product' AND target_id = ?)
        OR (apply_to = 'brand' AND target_id = ?)
        OR (apply_to = 'category' AND target_id = ?)
      )
  `).bind(now, now, row.id, row.brand_id ?? '', row.category_id ?? '')
    .all<{
      id: string; name: string; title: string; offer_type: 'percentage' | 'fixed'; value: number;
      apply_to: 'cart' | 'product' | 'brand' | 'category'; target_id: string | null;
      min_quantity: number; carton_only: number; starts_at: number | null; ends_at: number | null;
    }>();
  return (result.results ?? []).map((offer) => ({
    id: offer.id,
    name: offer.name,
    title: offer.title,
    offerType: offer.offer_type,
    value: offer.value,
    applyTo: offer.apply_to,
    targetId: offer.target_id,
    minQuantity: offer.min_quantity,
    cartonOnly: offer.carton_only === 1,
    startsAt: offer.starts_at,
    endsAt: offer.ends_at,
  }));
}

/** Home page payload: categories, brands, featured and best sellers (real data only). */
export async function storefrontSummary(env: Env): Promise<Response> {
  const [featured, bestSellers, counts] = await Promise.all([
    env.DB.prepare(`SELECT p.id, p.sku, p.name, p.slug, p.description, p.category_id, p.subcategory_id, p.brand_id,
        p.barcode, p.mrp_paise, p.piece_price_paise, p.box_price_paise, p.box_units, p.carton_price_paise,
        p.carton_units, p.minimum_quantity, p.status, p.unit_label, p.pack_size, p.is_featured, p.created_at, p.updated_at,
        COALESCE(i.available_quantity, 0) AS stock_quantity, COALESCE(i.low_stock_threshold, 0) AS low_stock_threshold,
        c.name AS category_name, c.slug AS category_slug, b.name AS brand_name, b.slug AS brand_slug,
        (SELECT pi.object_key FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.created_at LIMIT 1) AS image_key
      FROM products p
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.status = 'active' AND p.is_featured = 1
      ORDER BY p.updated_at DESC LIMIT 8`).all<ProductRow>(),
    env.DB.prepare(`SELECT p.id, p.sku, p.name, p.slug, p.description, p.category_id, p.subcategory_id, p.brand_id,
        p.barcode, p.mrp_paise, p.piece_price_paise, p.box_price_paise, p.box_units, p.carton_price_paise,
        p.carton_units, p.minimum_quantity, p.status, p.unit_label, p.pack_size, p.is_featured, p.created_at, p.updated_at,
        COALESCE(i.available_quantity, 0) AS stock_quantity, COALESCE(i.low_stock_threshold, 0) AS low_stock_threshold,
        c.name AS category_name, c.slug AS category_slug, b.name AS brand_name, b.slug AS brand_slug,
        (SELECT pi.object_key FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort_order, pi.created_at LIMIT 1) AS image_key,
        (SELECT COALESCE(SUM(oi.quantity), 0) FROM order_items oi JOIN orders o ON o.id = oi.order_id
          WHERE oi.product_id = p.id AND o.status <> 'cancelled') AS sold_units
      FROM products p
      LEFT JOIN inventory i ON i.product_id = p.id
      LEFT JOIN categories c ON c.id = p.category_id
      LEFT JOIN brands b ON b.id = p.brand_id
      WHERE p.status = 'active'
      ORDER BY sold_units DESC, p.updated_at DESC LIMIT 8`).all<ProductRow & { sold_units: number }>(),
    env.DB.prepare(`SELECT
        (SELECT COUNT(*) FROM products WHERE status = 'active') AS products,
        (SELECT COUNT(*) FROM categories WHERE status = 'active') AS categories,
        (SELECT COUNT(*) FROM brands WHERE status = 'active') AS brands`).first<{ products: number; categories: number; brands: number }>(),
  ]);

  const now = nowSeconds();
  const banners = await env.DB.prepare(`
    SELECT id, title, object_key, destination_path
    FROM banners
    WHERE active = 1 AND (starts_at IS NULL OR starts_at <= ?) AND (ends_at IS NULL OR ends_at >= ?)
    ORDER BY sort_order ASC, created_at DESC LIMIT 4
  `).bind(now, now).all<{ id: string; title: string; object_key: string; destination_path: string | null }>();

  const best = (bestSellers.results ?? []).filter((row) => (row.sold_units ?? 0) > 0);

  return json({
    counts: counts ?? { products: 0, categories: 0, brands: 0 },
    featured: (featured.results ?? []).map(toProductCard),
    // Only products with real, non-cancelled order history qualify as "best sellers".
    bestSellers: best.map(toProductCard),
    banners: (banners.results ?? []).map((banner) => ({
      id: banner.id,
      title: banner.title,
      objectKey: banner.object_key,
      destinationPath: banner.destination_path,
    })),
  });
}

export async function searchSuggestions(env: Env, url: URL): Promise<Response> {
  const q = (url.searchParams.get('q') ?? '').trim().slice(0, 60);
  if (q.length < 2) return json({ products: [], categories: [], brands: [] });
  const term = `%${q.toLowerCase().replace(/[%_]/gu, ' ')}%`;
  const [products, categories, brands] = await Promise.all([
    env.DB.prepare(`SELECT p.id, p.name, p.slug, p.unit_label, p.piece_price_paise
      FROM products p WHERE p.status = 'active' AND p.search_text LIKE ? ORDER BY p.name LIMIT 6`)
      .bind(term).all<{ id: string; name: string; slug: string; unit_label: string; piece_price_paise: number }>(),
    env.DB.prepare(`SELECT id, name, slug FROM categories WHERE status = 'active' AND LOWER(name) LIKE ? ORDER BY name LIMIT 4`)
      .bind(term).all<{ id: string; name: string; slug: string }>(),
    env.DB.prepare(`SELECT id, name, slug FROM brands WHERE status = 'active' AND LOWER(name) LIKE ? ORDER BY name LIMIT 4`)
      .bind(term).all<{ id: string; name: string; slug: string }>(),
  ]);
  return json({
    products: (products.results ?? []).map((row) => ({ id: row.id, name: row.name, slug: row.slug, unitLabel: row.unit_label, piecePricePaise: row.piece_price_paise })),
    categories: categories.results ?? [],
    brands: brands.results ?? [],
  });
}
