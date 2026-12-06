PRAGMA foreign_keys = ON;

CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE admin_users (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin','manager')),
  created_at INTEGER NOT NULL
);
CREATE TABLE customers (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  business_name TEXT,
  contact_name TEXT NOT NULL,
  phone TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE categories (
  id TEXT PRIMARY KEY NOT NULL,
  parent_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE brands (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE products (
  id TEXT PRIMARY KEY NOT NULL,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT REFERENCES categories(id) ON DELETE RESTRICT,
  brand_id TEXT REFERENCES brands(id) ON DELETE RESTRICT,
  mrp_paise INTEGER NOT NULL CHECK (mrp_paise >= 0),
  piece_price_paise INTEGER NOT NULL CHECK (piece_price_paise >= 0),
  carton_price_paise INTEGER CHECK (carton_price_paise IS NULL OR carton_price_paise >= 0),
  carton_units INTEGER CHECK (carton_units IS NULL OR carton_units > 0),
  minimum_quantity INTEGER NOT NULL DEFAULT 1 CHECK (minimum_quantity > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','inactive')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((carton_price_paise IS NULL AND carton_units IS NULL) OR (carton_price_paise IS NOT NULL AND carton_units IS NOT NULL))
);
CREATE TABLE product_images (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  object_key TEXT NOT NULL UNIQUE,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL CHECK (byte_size > 0),
  alt_text TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE inventory (
  product_id TEXT PRIMARY KEY NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  available_quantity INTEGER NOT NULL DEFAULT 0 CHECK (available_quantity >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 0 CHECK (low_stock_threshold >= 0),
  updated_at INTEGER NOT NULL
);
CREATE TABLE addresses (
  id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL REFERENCES customers(user_id) ON DELETE RESTRICT,
  label TEXT NOT NULL DEFAULT '',
  recipient_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  address_line1 TEXT NOT NULL,
  address_line2 TEXT NOT NULL DEFAULT '',
  locality TEXT NOT NULL,
  city TEXT NOT NULL,
  district TEXT NOT NULL DEFAULT 'Gaya',
  state TEXT NOT NULL DEFAULT 'Bihar',
  pincode TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE pincodes (
  pincode TEXT PRIMARY KEY NOT NULL,
  area_name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  delivery_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_paise >= 0),
  minimum_order_paise INTEGER NOT NULL DEFAULT 0 CHECK (minimum_order_paise >= 0),
  updated_at INTEGER NOT NULL
);
CREATE TABLE carts (
  id TEXT PRIMARY KEY NOT NULL,
  customer_id TEXT NOT NULL UNIQUE REFERENCES customers(user_id) ON DELETE RESTRICT,
  updated_at INTEGER NOT NULL
);
CREATE TABLE cart_items (
  cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (cart_id, product_id)
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY NOT NULL,
  order_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES customers(user_id) ON DELETE RESTRICT,
  address_id TEXT REFERENCES addresses(id) ON DELETE RESTRICT,
  address_snapshot_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','processing','dispatched','delivered','cancelled')),
  payment_method TEXT NOT NULL DEFAULT 'cod' CHECK (payment_method = 'cod'),
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  delivery_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
  product_id TEXT REFERENCES products(id) ON DELETE RESTRICT,
  sku_snapshot TEXT NOT NULL,
  name_snapshot TEXT NOT NULL,
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  carton_units_snapshot INTEGER,
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0)
);
CREATE TABLE banners (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  object_key TEXT NOT NULL,
  destination_path TEXT,
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  starts_at INTEGER,
  ends_at INTEGER,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE offers (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  offer_type TEXT NOT NULL CHECK (offer_type IN ('percentage','fixed')),
  value INTEGER NOT NULL CHECK (value >= 0),
  active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0,1)),
  starts_at INTEGER,
  ends_at INTEGER,
  rules_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE settings (
  key TEXT PRIMARY KEY NOT NULL,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  actor_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_users_status ON users(status);
CREATE INDEX idx_customers_created ON customers(created_at DESC);
CREATE INDEX idx_categories_parent_status_sort ON categories(parent_id, status, sort_order);
CREATE INDEX idx_brands_status_name ON brands(status, name);
CREATE INDEX idx_products_catalog ON products(status, category_id, brand_id, name, id);
CREATE INDEX idx_products_updated ON products(updated_at DESC, id);
CREATE INDEX idx_product_images_product_order ON product_images(product_id, sort_order);
CREATE INDEX idx_inventory_low_stock ON inventory(available_quantity, low_stock_threshold);
CREATE INDEX idx_addresses_customer ON addresses(customer_id, is_default DESC);
CREATE INDEX idx_pincodes_active ON pincodes(active, area_name);
CREATE INDEX idx_cart_items_product ON cart_items(product_id);
CREATE INDEX idx_orders_customer_created ON orders(customer_id, created_at DESC, id);
CREATE INDEX idx_orders_status_created ON orders(status, created_at DESC, id);
CREATE INDEX idx_order_items_order ON order_items(order_id);
CREATE INDEX idx_banners_active_schedule ON banners(active, starts_at, ends_at, sort_order);
CREATE INDEX idx_offers_active_schedule ON offers(active, starts_at, ends_at);
CREATE INDEX idx_audit_actor_created ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_entity ON audit_logs(entity_type, entity_id, created_at DESC);
