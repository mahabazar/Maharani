-- Phase 2 catalog, storefront, pricing and inventory extensions.
-- Additive only: existing tables and rows from migrations 0001/0002 are preserved.
-- No demo/catalog/business rows are inserted by this migration.

-- ---------------------------------------------------------------------------
-- Extend existing tables (append columns; never recreate or drop)
-- ---------------------------------------------------------------------------
ALTER TABLE categories ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE categories ADD COLUMN image_object_key TEXT;

ALTER TABLE brands ADD COLUMN logo_object_key TEXT;
ALTER TABLE brands ADD COLUMN description TEXT NOT NULL DEFAULT '';
ALTER TABLE brands ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0;

ALTER TABLE products ADD COLUMN subcategory_id TEXT REFERENCES categories(id) ON DELETE RESTRICT;
ALTER TABLE products ADD COLUMN barcode TEXT;
ALTER TABLE products ADD COLUMN unit_label TEXT NOT NULL DEFAULT 'piece';
ALTER TABLE products ADD COLUMN pack_size TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN box_price_paise INTEGER CHECK (box_price_paise IS NULL OR box_price_paise >= 0);
ALTER TABLE products ADD COLUMN box_units INTEGER CHECK (box_units IS NULL OR box_units > 0);
ALTER TABLE products ADD COLUMN is_featured INTEGER NOT NULL DEFAULT 0 CHECK (is_featured IN (0,1));
ALTER TABLE products ADD COLUMN search_text TEXT NOT NULL DEFAULT '';
-- SQLite cannot add a table-level CHECK via ALTER TABLE; the box pair rule is
-- enforced in the Worker's product validation before every write.

ALTER TABLE inventory ADD COLUMN reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0);

-- Category/brand images reuse the R2 object-key convention of product images.
ALTER TABLE categories ADD COLUMN image_content_type TEXT;
ALTER TABLE brands ADD COLUMN logo_content_type TEXT;

-- ---------------------------------------------------------------------------
-- Product media (R2-backed) and inventory movement history
-- ---------------------------------------------------------------------------
CREATE TABLE catalog_media (
  id TEXT PRIMARY KEY NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  created_at INTEGER NOT NULL
);

CREATE TABLE inventory_movements (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  delta INTEGER NOT NULL,
  quantity_after INTEGER NOT NULL CHECK (quantity_after >= 0),
  reason TEXT NOT NULL CHECK (reason IN ('adjustment','order_placed','order_cancelled','received','import')),
  reference_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_inventory_movements_product ON inventory_movements(product_id, created_at DESC);
CREATE INDEX idx_inventory_movements_created ON inventory_movements(created_at DESC);

-- ---------------------------------------------------------------------------
-- Search helpers (SQLite FTS5 ships with D1). Populated and maintained by the
-- Worker on product writes; safe to rebuild from `products` at any time.
-- ---------------------------------------------------------------------------
CREATE VIRTUAL TABLE product_search USING fts5(
  name,
  brand_name,
  category_name,
  sku,
  keywords,
  product_id UNINDEXED,
  tokenize = 'unicode61 remove_diacritics 2'
);

-- ---------------------------------------------------------------------------
-- Brand / product level quantity pricing rules
--   offer_type percentage  -> value is basis points (100 = 1%)
--   offer_type fixed       -> value is paise off the unit price
--   min_quantity         minimum units at which the rule applies
--   carton_only          rule applies only to carton-mode lines
-- ---------------------------------------------------------------------------
ALTER TABLE offers ADD COLUMN title TEXT NOT NULL DEFAULT '';
ALTER TABLE offers ADD COLUMN apply_to TEXT NOT NULL DEFAULT 'cart' CHECK (apply_to IN ('cart','product','brand','category'));
ALTER TABLE offers ADD COLUMN target_id TEXT;
ALTER TABLE offers ADD COLUMN min_quantity INTEGER NOT NULL DEFAULT 0;
ALTER TABLE offers ADD COLUMN carton_only INTEGER NOT NULL DEFAULT 0 CHECK (carton_only IN (0,1));
ALTER TABLE offers ADD COLUMN priority INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_offers_target ON offers(apply_to, target_id);

-- ---------------------------------------------------------------------------
-- Cart line mode: wholesale buyers purchase whole pieces or whole cartons
-- ---------------------------------------------------------------------------
ALTER TABLE cart_items ADD COLUMN purchase_mode TEXT NOT NULL DEFAULT 'piece' CHECK (purchase_mode IN ('piece','box','carton'));
ALTER TABLE cart_items ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- Checkout idempotency + courier reference for order management
-- ---------------------------------------------------------------------------
ALTER TABLE orders ADD COLUMN idempotency_key TEXT;
ALTER TABLE orders ADD COLUMN courier_reference TEXT;
ALTER TABLE orders ADD COLUMN admin_note TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX ux_orders_idempotency ON orders(customer_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE order_status_events (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_order_status_events_order ON order_status_events(order_id, created_at);

-- ---------------------------------------------------------------------------
-- Account and catalog operation helpers
-- ---------------------------------------------------------------------------
CREATE TABLE password_reset_requests (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','used','cancelled')),
  requested_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX idx_password_reset_requests_user ON password_reset_requests(user_id, requested_at DESC);

-- Stable numeric referential helper for wholesale order lookups.
CREATE INDEX idx_orders_created ON orders(created_at DESC, id);
CREATE INDEX idx_orders_number ON orders(order_number);
CREATE INDEX idx_products_barcode ON products(barcode) WHERE barcode IS NOT NULL;
CREATE INDEX idx_products_featured ON products(is_featured, status, updated_at DESC);
CREATE INDEX idx_products_category_status_updated ON products(category_id, status, updated_at DESC);
CREATE INDEX idx_products_name ON products(name);
