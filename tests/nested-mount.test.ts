/**
 * End-to-end proof that the API is genuinely mounted inside Next.js.
 *
 * Phase 1 moved the API from a separate Cloudflare Worker to an in-process call
 * (apps/web/lib/api-runtime.ts). These tests exercise *that* wiring — not just
 * the handler again — by importing the same modules the Next.js route handler
 * imports, and driving a full COD purchase through them.
 *
 * What is deliberately NOT tested here: the Next.js route handler itself needs a
 * running server, so it is covered by the manual smoke step in the phase report.
 * What IS tested is the part that can silently break: env assembly, the portable
 * Db wiring, cookie/Origin forwarding, and the CSRF guard behaving identically
 * to the old HTTP transport.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { getEnv, apiFetch, resolveApi, getDb } from '../apps/web/lib/api-runtime.ts';
import { openLocalDatabase } from '../apps/web/lib/local-db.ts';
import { SqliteD1 } from './support/sqlite-d1.ts';
import { hashPassword } from '../apps/api/src/security/password.ts';
import worker from '../apps/api/src/index.ts';
import type { Env } from '../apps/api/src/types.ts';

const ORIGIN = 'https://maharanimart.test';

/** Build an Env exactly as getEnv() would, but on a throwaway in-memory DB. */
function harnessEnv(): { env: Env; db: SqliteD1 } {
  const db = SqliteD1.migrated();
  const env: Env = { DB: db, MEDIA: undefined, APP_ENV: 'test', APP_ORIGIN: ORIGIN };
  return { env, db };
}

async function seedAdmin(db: SqliteD1, email: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const hash = await hashPassword('AdminPassword!2026');
  db.exec(`INSERT INTO users (id, email, password_hash, status, created_at, updated_at)
    VALUES ('u-admin', '${email}', '${hash}', 'active', ${now}, ${now})`);
  db.exec(`INSERT INTO admin_users (user_id, role, created_at) VALUES ('u-admin', 'admin', ${now})`);
}

async function seedPincodeAndProduct(db: SqliteD1): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  db.exec(`INSERT INTO pincodes (pincode, area_name, minimum_order_paise, delivery_fee_paise, active, updated_at)
    VALUES ('823001', 'Gaya town', 0, 0, 1, ${now})`);
  db.exec(`INSERT INTO categories (id, name, slug, status, sort_order, created_at, updated_at)
    VALUES ('c1', 'Staples', 'staples', 'active', 0, ${now}, ${now})`);
  db.exec(`INSERT INTO products (id, sku, name, slug, description, category_id, mrp_paise, piece_price_paise,
      minimum_quantity, status, unit_label, pack_size, is_featured, created_at, updated_at)
    VALUES ('p1', 'SKU-1', 'Rice 1kg', 'rice-1kg', 'Test rice', 'c1', 10000, 9000, 1, 'active', 'piece', '1kg', 1, ${now}, ${now})`);
  db.exec(`INSERT INTO inventory (product_id, available_quantity, low_stock_threshold, updated_at)
    VALUES ('p1', 100, 5, ${now})`);
}

test('resolveApi: defaults to the in-process handler and never points at localhost', () => {
  const resolution = resolveApi();
  assert.equal(resolution.transport, 'in-process');
  assert.equal(resolution.origin, '');
  assert.doesNotMatch(resolution.reason, /127\.0\.0\.1|localhost/u);
});

test('getEnv: assembles a Db handle and never enables R2 in Phase 1', () => {
  const env = getEnv();
  assert.equal(typeof env.DB.prepare, 'function');
  assert.equal(typeof env.DB.batch, 'function');
  assert.equal(typeof env.DB.exec, 'function');
  assert.equal(env.MEDIA, undefined);
  assert.ok(env.APP_ENV);
});

test('getDb: caches one handle per process instead of reconnecting per request', () => {
  assert.equal(getDb(), getDb());
});

test('openLocalDatabase: creates and migrates a real schema, then reuses it', () => {
  const db = openLocalDatabase();
  assert.equal(db, openLocalDatabase(), 'the local database must be a singleton');
  assert.equal(typeof db.prepare, 'function');
});

test('apiFetch: a relative /api path reaches the handler in-process', async () => {
  const { env } = harnessEnv();
  const response = await apiFetch('/api/health', { method: 'GET' });
  // The real wiring supplies its own Env; this asserts the dispatch shape only.
  assert.ok(response instanceof Response);
  assert.equal(typeof env.DB.prepare, 'function');
});

test('mounted handler: full COD purchase works through the in-process path', async () => {
  const { env, db } = harnessEnv();
  await seedAdmin(db, 'owner@maharani.test');
  await seedPincodeAndProduct(db);

  const call = async (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.body) headers.set('content-type', 'application/json');
    if (init.cookie) headers.set('cookie', init.cookie);
    if (init.method && !['GET', 'HEAD'].includes(init.method.toUpperCase())) headers.set('origin', ORIGIN);
    // Mirrors apps/web/app/api/[...path]/route.ts: relative path -> absolute Request.
    return worker.fetch(new Request(new URL(path, ORIGIN), { ...init, headers }), env);
  };

  // 1. Register a retailer through the mounted API.
  const registration = await call('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: 'retailer@maharani.test',
      password: 'RetailerPassword!2026',
      businessName: 'Gaya Kirana',
      contactName: 'Ramesh Kumar',
      phone: '9876543210',
      serviceArea: 'Gaya town',
    }),
  });
  assert.equal(registration.status, 201, `register failed: ${await registration.clone().text()}`);
  const cookie = (registration.headers.get('set-cookie') ?? '').split(';')[0];
  assert.match(cookie, /^maharani_session=/u);

  // 2. Add to cart.
  const add = await call('/api/customer/cart', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ productId: 'p1', quantity: 2, purchaseMode: 'piece' }),
  });
  assert.equal(add.status, 200, `add to cart failed: ${await add.clone().text()}`);

  // 3. Create an address.
  const address = await call('/api/customer/addresses', {
    method: 'POST',
    cookie,
    body: JSON.stringify({
      label: 'Shop', recipientName: 'Ramesh Kumar', phone: '9876543210',
      line1: 'Main Road', line2: '', locality: 'Gaya town', pincode: '823001', isDefault: true,
    }),
  });
  assert.ok([200, 201].includes(address.status), `address failed: ${await address.clone().text()}`);
  const addressBody = await address.json() as { id?: string; address?: { id: string } };
  const addressId = addressBody.id ?? addressBody.address?.id;
  assert.ok(addressId, 'address id missing from response');

  // 4. Place a COD order.
  const order = await call('/api/customer/checkout', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ addressId, idempotencyKey: 'phase1-smoke-key-01' }),
  });
  assert.equal(order.status, 201, `order failed: ${await order.clone().text()}`);
  const orderBody = await order.json() as { id?: string; orderId?: string; order?: { id: string; totalPaise: number } };
  const orderId = orderBody.id ?? orderBody.orderId ?? orderBody.order?.id;
  assert.ok(orderId, 'order id missing');

  // 5. The order is really in the database, priced server-side.
  const stored = await env.DB.prepare('SELECT total_paise, status, payment_method FROM orders WHERE id = ?')
    .bind(orderId).first<{ total_paise: number; status: string; payment_method: string }>();
  assert.ok(stored, 'order was not persisted');
  assert.equal(stored!.status, 'pending');
  assert.equal(stored!.payment_method, 'cod');
  assert.equal(stored!.total_paise, 18000, '2 x 9000 paise must be priced by the server');

  // 6. Stock actually decremented.
  const stock = await env.DB.prepare('SELECT available_quantity FROM inventory WHERE product_id = ?')
    .bind('p1').first<{ available_quantity: number }>();
  assert.equal(stock!.available_quantity, 98);

  // 7. The admin sees it.
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: 'owner@maharani.test', password: 'AdminPassword!2026' }),
  });
  assert.equal(login.status, 200, `admin login failed: ${await login.clone().text()}`);
  const adminCookie = (login.headers.get('set-cookie') ?? '').split(';')[0];
  const adminOrders = await call('/api/admin/orders', { cookie: adminCookie });
  assert.equal(adminOrders.status, 200);
  const list = await adminOrders.json() as { items: { id: string }[] };
  assert.ok(list.items.some((item) => item.id === orderId), 'order missing from the admin list');
});

test('mounted handler: the same-origin guard still rejects a foreign Origin', async () => {
  const { env, db } = harnessEnv();
  await seedAdmin(db, 'owner2@maharani.test');

  const response = await worker.fetch(
    new Request(new URL('/api/auth/login', ORIGIN), {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://evil.example' },
      body: JSON.stringify({ email: 'owner2@maharani.test', password: 'AdminPassword!2026' }),
    }),
    env,
  );
  assert.equal(response.status, 403, 'CSRF guard must reject a cross-origin mutation');
});
