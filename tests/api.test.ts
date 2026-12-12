import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHarness, createProductViaApi, createAddress, addToCart, placeOrder, freshCustomer, type Harness,
} from './support/helpers.ts';

let harness: Harness;

test('api: harness boots against the real migration schema', async () => {
  harness = await createHarness();
  const response = await harness.request('/api/health');
  assert.equal(response.status, 200);
  assert.equal((await response.json() as { status: string }).status, 'ok');
});

test('api: registration creates a customer and an HttpOnly session cookie', async () => {
  const email = `new-shop-${Date.now()}@example.test`;
  const response = await harness.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email, password: 'BrandNewPass!2026', contactName: 'Sita Devi',
      businessName: 'Devi Kirana', phone: '9123456780',
    }),
  });
  assert.equal(response.status, 201);
  const cookie = response.headers.get('set-cookie') ?? '';
  assert.match(cookie, /HttpOnly/u);
  const body = await response.json() as { user: { role: string } };
  assert.equal(body.user.role, 'customer');

  const duplicate = await harness.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email, password: 'BrandNewPass!2026', contactName: 'Sita Devi',
      businessName: 'Devi Kirana', phone: '9123456780',
    }),
  });
  assert.equal(duplicate.status, 409);
});

test('api: registration rejects short passwords and bad mobile numbers', async () => {
  const response = await harness.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email: 'weak@example.test', password: 'short', contactName: 'A B', businessName: '', phone: '123' }),
  });
  assert.equal(response.status, 422);
  const body = await response.json() as { fields: Record<string, string> };
  assert.ok(body.fields.password);
  assert.ok(body.fields.phone);
});

test('api: admin routes reject anonymous and customer sessions', async () => {
  const anonymous = await harness.request('/api/admin/dashboard');
  assert.equal(anonymous.status, 401);
  const customer = await harness.request('/api/admin/dashboard', { cookie: await harness.customerCookie() });
  assert.equal(customer.status, 403);
  const admin = await harness.request('/api/admin/dashboard', { cookie: await harness.adminCookie() });
  assert.equal(admin.status, 200);
});

test('api: customer routes reject admin sessions', async () => {
  const response = await harness.request('/api/customer/profile', { cookie: await harness.adminCookie() });
  assert.equal(response.status, 403);
});

test('api: mutations require a same-origin Origin header', async () => {
  const cookie = await harness.customerCookie();
  const response = await fetchless(harness, '/api/customer/addresses', cookie);
  assert.equal(response.status, 403);
});

async function fetchless(h: Harness, path: string, cookie: string) {
  // Directly invoke the worker without the helper's automatic Origin header.
  const worker = (await import('../apps/api/src/index.ts')).default;
  return worker.fetch(new Request(`https://mart.example.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie, origin: 'https://attacker.invalid' },
    body: JSON.stringify({}),
  }), h.env as never);
}

test('api: admin product creation validates pricing and relationships', async () => {
  const admin = await harness.adminCookie();
  const invalid = await harness.request('/api/admin/products', {
    method: 'POST', cookie: admin,
    body: JSON.stringify({ name: 'Valid Name', sku: 'bad sku!', unitLabel: 'piece', mrpPaise: 100, piecePricePaise: 200 }),
  });
  assert.equal(invalid.status, 422);
  const fields = (await invalid.json() as { fields: Record<string, string> }).fields;
  assert.ok(fields.sku);

  // Cross-field pricing rules are validated server-side too.
  const overMrp = await harness.request('/api/admin/products', {
    method: 'POST', cookie: admin,
    body: JSON.stringify({ name: 'Over MRP Product', sku: 'OVER-MRP-1', unitLabel: 'piece', mrpPaise: 100, piecePricePaise: 200 }),
  });
  assert.equal(overMrp.status, 422);
  assert.ok((await overMrp.json() as { fields: Record<string, string> }).fields.piecePricePaise,
    'piece price above MRP must be rejected');

  const badCarton = await harness.request('/api/admin/products', {
    method: 'POST', cookie: admin,
    body: JSON.stringify({ name: 'Bad Carton Product', sku: 'BAD-CARTON-1', unitLabel: 'piece', mrpPaise: 3000, piecePricePaise: 2000, cartonPricePaise: 30000, cartonUnits: 10 }),
  });
  assert.equal(badCarton.status, 422);
  assert.ok((await badCarton.json() as { fields: Record<string, string> }).fields.cartonPricePaise,
    'carton price must be cheaper than piece price x units');

  const valid = await createProductViaApi(harness, admin, { name: 'Tata Salt 1kg', cartonPricePaise: 24000, cartonUnits: 10, minimumQuantity: 5, stockQuantity: 60 });
  const detail = await harness.request(`/api/products/${valid.slug}`);
  assert.equal(detail.status, 200);
  const product = await detail.json() as { name: string; cartonUnits: number; piecePricePaise: number; inStock: boolean };
  assert.equal(product.name, 'Tata Salt 1kg');
  assert.equal(product.cartonUnits, 10);
  assert.equal(product.inStock, true);
});

test('api: duplicate SKU is rejected with a field error', async () => {
  const admin = await harness.adminCookie();
  const first = await createProductViaApi(harness, admin, { sku: 'UNIQUE-SKU-1' });
  assert.ok(first.id);
  const response = await harness.request('/api/admin/products', {
    method: 'POST', cookie: admin,
    body: JSON.stringify({ name: 'Another product', sku: 'UNIQUE-SKU-1', unitLabel: 'piece', mrpPaise: 500, piecePricePaise: 400 }),
  });
  assert.equal(response.status, 409);
});

test('api: catalog search, filtering and pagination work on real rows', async () => {
  const admin = await harness.adminCookie();
  await createProductViaApi(harness, admin, { name: 'Parle-G Biscuit', sku: 'PARLE-G-1', isFeatured: true });
  await createProductViaApi(harness, admin, { name: 'Amul Butter', sku: 'AMUL-BTR-1' });

  const search = await harness.request('/api/products?q=parle');
  const result = await search.json() as { items: { name: string }[]; total: number };
  assert.equal(result.total, 1);
  assert.equal(result.items[0].name, 'Parle-G Biscuit');

  const paged = await harness.request('/api/products?pageSize=2&page=1');
  const pagedBody = await paged.json() as { items: unknown[]; pageSize: number; totalPages: number };
  assert.equal(pagedBody.pageSize, 2);
  assert.ok(pagedBody.items.length <= 2);

  const suggestions = await (await harness.request('/api/search/suggest?q=amu')).json() as { products: { name: string }[] };
  assert.ok(suggestions.products.some((product) => product.name === 'Amul Butter'));
});

test('api: empty catalog returns a genuine empty state (no fake data)', async () => {
  const fresh = await createHarness();
  try {
    const storefront = await (await fresh.request('/api/storefront')).json() as {
      counts: { products: number }; featured: unknown[]; bestSellers: unknown[];
    };
    assert.equal(storefront.counts.products, 0);
    assert.equal(storefront.featured.length, 0);
    assert.equal(storefront.bestSellers.length, 0, 'best sellers must never be invented');
    const categories = await (await fresh.request('/api/categories')).json() as { items: unknown[] };
    assert.equal(categories.items.length, 0);
  } finally {
    fresh.close();
  }
});

test('api: cart enforces MOQ and stock on the server', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness)).cookie;
  const product = await createProductViaApi(harness, admin, { stockQuantity: 20, minimumQuantity: 10 });

  const belowMoq = await addToCart(harness, customer, product.id, 5);
  assert.equal(belowMoq.status, 422);

  const overStock = await addToCart(harness, customer, product.id, 30);
  assert.equal(overStock.status, 422);

  const ok = await addToCart(harness, customer, product.id, 10);
  assert.equal(ok.status, 200);
  const cart = await ok.json() as { subtotalPaise: number; lines: { lineTotalPaise: number }[] };
  assert.equal(cart.subtotalPaise, product.piecePrice * 10);
});

test('api: carton pricing is recomputed server-side (client totals ignored)', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness)).cookie;
  const product = await createProductViaApi(harness, admin, {
    piecePricePaise: 2700, cartonPricePaise: 24000, cartonUnits: 20, minimumQuantity: 20, stockQuantity: 200,
  });
  const response = await addToCart(harness, customer, product.id, 2, 'carton');
  assert.equal(response.status, 200);
  const cart = await response.json() as { subtotalPaise: number; lines: { units: number; unitsPerLot: number }[] };
  // 2 cartons x ₹240 = ₹480 = 48000 paise, NOT 2 x piece price.
  assert.equal(cart.subtotalPaise, 48000);
  assert.equal(cart.lines[0].units, 40);
  assert.equal(cart.lines[0].unitsPerLot, 20);
});

test('api: checkout creates a COD order, decrements stock and is idempotent', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness)).cookie;
  const product = await createProductViaApi(harness, admin, { stockQuantity: 50, minimumQuantity: 1, piecePricePaise: 1000, mrpPaise: 1200 });
  const addressId = await createAddress(harness, customer);
  await addToCart(harness, customer, product.id, 10);

  const first = await placeOrder(harness, customer, addressId, 'idem-key-0001');
  assert.equal(first.status, 201);
  const firstBody = await first.json() as { orderNumber: string; totalPaise: number; orderId: string };
  assert.match(firstBody.orderNumber, /^MM-\d{6}-[0-9A-F]{6}$/u);
  assert.equal(firstBody.totalPaise, 10000);

  const stock = harness.db.get<{ available_quantity: number }>('SELECT available_quantity FROM inventory WHERE product_id = ?', product.id);
  assert.equal(stock?.available_quantity, 40);

  // Same idempotency key -> returns the same order, never a duplicate.
  const second = await placeOrder(harness, customer, addressId, 'idem-key-0001');
  assert.equal(second.status, 200);
  const secondBody = await second.json() as { orderId: string; duplicate: boolean };
  assert.equal(secondBody.orderId, firstBody.orderId);
  assert.equal(secondBody.duplicate, true);
  const orderCount = harness.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM orders WHERE idempotency_key = ?', 'idem-key-0001');
  assert.equal(orderCount?.count, 1, 'exactly one order row for one idempotency key');

  const cart = await (await harness.request('/api/customer/cart', { cookie: customer })).json() as { lines: unknown[] };
  assert.equal(cart.lines.length, 0, 'cart must be cleared after checkout');

  const orders = await (await harness.request('/api/customer/orders', { cookie: customer })).json() as { items: { orderNumber: string }[] };
  assert.ok(orders.items.some((order) => order.orderNumber === firstBody.orderNumber));
});

test('api: checkout rejects an address outside the serviceable Gaya pincodes', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness, 'outside')).cookie;
  const product = await createProductViaApi(harness, admin, { minimumQuantity: 1, stockQuantity: 20 });
  // Insert an address directly with an unserviceable pincode, bypassing validation.
  const now = Math.floor(Date.now() / 1000);
  const owner = harness.db.get<{ user_id: string }>(`SELECT cu.user_id FROM customers cu JOIN users u ON u.id = cu.user_id
    WHERE u.id = (SELECT user_id FROM sessions ORDER BY created_at DESC LIMIT 1)`);
  harness.db.exec(`INSERT INTO addresses (id, customer_id, label, recipient_name, phone, address_line1, address_line2, locality,
      city, district, state, pincode, is_default, created_at, updated_at)
    VALUES ('addr-outside', '${owner?.user_id}', 'Shop', 'R Sharma', '9876543210',
      'Line 1', '', 'Delhi', 'Delhi', 'Delhi', 'Delhi', '110001', 0, ${now}, ${now})`);
  await addToCart(harness, customer, product.id, 1);
  const response = await placeOrder(harness, customer, 'addr-outside', 'idem-outside-001');
  assert.equal(response.status, 422);
  const body = await response.json() as { error: string };
  assert.match(body.error, /do not deliver/u);
  // No order must be created.
  const orders = harness.db.get<{ count: number }>("SELECT COUNT(*) AS count FROM orders WHERE idempotency_key = 'idem-outside-001'");
  assert.equal(orders?.count, 0);
});

test('api: order status transitions are validated server-side and restore stock on cancel', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness, 'status')).cookie;
  const product = await createProductViaApi(harness, admin, { stockQuantity: 40, minimumQuantity: 1 });
  const addressId = await createAddress(harness, customer);
  await addToCart(harness, customer, product.id, 10);
  const placed = await placeOrder(harness, customer, addressId, 'idem-status-001');
  const orderId = (await placed.json() as { orderId: string }).orderId;

  const illegal = await harness.request(`/api/admin/orders/${orderId}/status`, {
    method: 'POST', cookie: admin, body: JSON.stringify({ status: 'delivered', note: 'skip' }),
  });
  assert.equal(illegal.status, 422, 'pending -> delivered must be rejected');

  const confirmed = await harness.request(`/api/admin/orders/${orderId}/status`, {
    method: 'POST', cookie: admin, body: JSON.stringify({ status: 'confirmed', note: 'Confirmed by store' }),
  });
  assert.equal(confirmed.status, 200);

  const cancelled = await harness.request(`/api/admin/orders/${orderId}/status`, {
    method: 'POST', cookie: admin, body: JSON.stringify({ status: 'cancelled', note: 'Out of area' }),
  });
  assert.equal(cancelled.status, 200);
  const stock = harness.db.get<{ available_quantity: number }>('SELECT available_quantity FROM inventory WHERE product_id = ?', product.id);
  assert.equal(stock?.available_quantity, 40, 'cancelling must restore stock');

  const status = harness.db.get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId);
  assert.equal(status?.status, 'cancelled');
});

test('api: inventory adjustment cannot push stock negative and is audited', async () => {
  const admin = await harness.adminCookie();
  const product = await createProductViaApi(harness, admin, { stockQuantity: 5 });
  const tooMuch = await harness.request(`/api/admin/products/${product.id}/stock`, {
    method: 'POST', cookie: admin, body: JSON.stringify({ delta: -10, reason: 'adjustment', note: 'shrink' }),
  });
  assert.equal(tooMuch.status, 422);

  const fine = await harness.request(`/api/admin/products/${product.id}/stock`, {
    method: 'POST', cookie: admin, body: JSON.stringify({ delta: 15, reason: 'received', note: 'GRN 12' }),
  });
  assert.equal(fine.status, 200);
  assert.equal((await fine.json() as { quantity: number }).quantity, 20);
  const movements = harness.db.all<{ delta: number }>('SELECT delta FROM inventory_movements WHERE product_id = ?', product.id);
  assert.ok(movements.some((movement) => movement.delta === 15));
});

test('api: pincode management gates checkout eligibility', async () => {
  const admin = await harness.adminCookie();
  const created = await harness.request('/api/admin/pincodes', {
    method: 'POST', cookie: admin,
    body: JSON.stringify({ pincode: '823002', areaName: 'Delha, Gaya', active: true, deliveryFeePaise: 2000, minimumOrderPaise: 50000 }),
  });
  assert.equal(created.status, 201);
  const check = await (await harness.request('/api/delivery/check?pincode=823002')).json() as { serviceable: boolean; minimumOrderPaise: number };
  assert.equal(check.serviceable, true);
  assert.equal(check.minimumOrderPaise, 50000);

  const cart = await (await harness.request('/api/delivery/check?pincode=110001')).json() as { serviceable: boolean };
  assert.equal(cart.serviceable, false);
});

test('api: category and brand management refuse hard deletes when in use', async () => {
  const admin = await harness.adminCookie();
  const category = await harness.request('/api/admin/categories', {
    method: 'POST', cookie: admin, body: JSON.stringify({ name: 'Staples', status: 'active', sortOrder: 1 }),
  });
  assert.equal(category.status, 201);
  const categoryId = (await category.json() as { id: string }).id;
  await createProductViaApi(harness, admin, { categoryId });

  const removed = await harness.request(`/api/admin/categories/${categoryId}`, { method: 'DELETE', cookie: admin });
  assert.equal(removed.status, 200);
  const body = await removed.json() as { retained: boolean };
  assert.equal(body.retained, true);
  const row = harness.db.get<{ status: string }>('SELECT status FROM categories WHERE id = ?', categoryId);
  assert.equal(row?.status, 'inactive', 'in-use category is deactivated, not deleted');
});

test('api: reports and dashboard return real aggregates', async () => {
  const admin = await harness.adminCookie();
  const dashboard = await (await harness.request('/api/admin/dashboard', { cookie: admin })).json() as {
    counts: { total_orders: number; products: number; customers: number };
  };
  assert.ok(dashboard.counts.total_orders >= 1);
  assert.ok(dashboard.counts.products >= 1);
  assert.ok(dashboard.counts.customers >= 1);

  const reports = await (await harness.request('/api/admin/reports?days=30', { cookie: admin })).json() as {
    summary: { orders: number; revenue: number }; topProducts: unknown[]; statusBreakdown: unknown[];
  };
  assert.ok(reports.summary.orders >= 1);
  assert.ok(reports.statusBreakdown.length >= 1);
});

test('api: settings round-trip and are validated', async () => {
  const admin = await harness.adminCookie();
  const bad = await harness.request('/api/admin/settings', {
    method: 'PATCH', cookie: admin, body: JSON.stringify({ key: 'business', value: { name: '' } }),
  });
  assert.equal(bad.status, 422);
  const good = await harness.request('/api/admin/settings', {
    method: 'PATCH', cookie: admin,
    body: JSON.stringify({ key: 'business', value: { name: 'Maharani Mart', phone: '9999999999', email: 'help@example.test', address: 'Gaya', tagline: '', supportHours: '', gstin: '' } }),
  });
  assert.equal(good.status, 200);
  const settings = await (await harness.request('/api/admin/settings', { cookie: admin })).json() as { business: { phone: string } };
  assert.equal(settings.business.phone, '9999999999');
});

test('api: customer cannot read another customer order', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness, 'owner')).cookie;
  const product = await createProductViaApi(harness, admin, { minimumQuantity: 1, stockQuantity: 10 });
  const addressId = await createAddress(harness, customer);
  await addToCart(harness, customer, product.id, 1);
  const placed = await placeOrder(harness, customer, addressId, 'idem-privacy-001');
  const orderId = (await placed.json() as { orderId: string }).orderId;

  const otherCookie = (await freshCustomer(harness, 'other')).cookie;
  const forbidden = await harness.request(`/api/customer/orders/${orderId}`, { cookie: otherCookie });
  assert.equal(forbidden.status, 404);
});

test('api: password change revokes other sessions', async () => {
  const email = `pw-${Date.now()}@example.test`;
  const registered = await harness.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'InitialPass!2026', contactName: 'Pw Shop', businessName: '', phone: '9111111111' }),
  });
  const cookie = (registered.headers.get('set-cookie') ?? '').split(';')[0];
  const secondLogin = await harness.request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'InitialPass!2026' }) });
  const secondCookie = (secondLogin.headers.get('set-cookie') ?? '').split(';')[0];

  const changed = await harness.request('/api/customer/password', {
    method: 'POST', cookie,
    body: JSON.stringify({ currentPassword: 'InitialPass!2026', newPassword: 'UpdatedPass!2026' }),
  });
  assert.equal(changed.status, 200);

  const stale = await harness.request('/api/auth/me', { cookie: secondCookie });
  assert.equal(stale.status, 401, 'other sessions must be revoked');
  const current = await harness.request('/api/auth/me', { cookie });
  assert.equal(current.status, 200, 'the session that changed the password stays valid');

  const oldPassword = await harness.request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'InitialPass!2026' }) });
  assert.equal(oldPassword.status, 401);
  const newPassword = await harness.request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'UpdatedPass!2026' }) });
  assert.equal(newPassword.status, 200);
});

test('api: login is rate limited after repeated failures', async () => {
  const email = `ratelimit-${Date.now()}@example.test`;
  await harness.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password: 'RateLimit!2026x', contactName: 'Rate Shop', businessName: '', phone: '9222222222' }),
  });
  let last = 0;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const response = await harness.request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password: 'wrong-password' }) });
    last = response.status;
    if (response.status === 429) break;
  }
  assert.equal(last, 429);
});

test('api: reorder repopulates the cart from a past order', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness, 'reorder')).cookie;
  const product = await createProductViaApi(harness, admin, { minimumQuantity: 1, stockQuantity: 30 });
  const addressId = await createAddress(harness, customer);
  await addToCart(harness, customer, product.id, 2);
  const placed = await placeOrder(harness, customer, addressId, 'idem-reorder-001');
  const orderId = (await placed.json() as { orderId: string }).orderId;

  const reordered = await harness.request(`/api/customer/orders/${orderId}/reorder`, { method: 'POST', cookie: customer });
  assert.equal(reordered.status, 200);
  const cart = await (await harness.request('/api/customer/cart', { cookie: customer })).json() as { lines: { productId: string; quantity: number }[] };
  const line = cart.lines.find((entry) => entry.productId === product.id);
  assert.ok(line, 'reordered product must be back in the cart');
});

test('api: invoice data endpoint returns snapshot prices for printing', async () => {
  const admin = await harness.adminCookie();
  const customer = (await freshCustomer(harness, 'invoice')).cookie;
  const product = await createProductViaApi(harness, admin, { minimumQuantity: 1, stockQuantity: 20, piecePricePaise: 1500, mrpPaise: 1800 });
  const addressId = await createAddress(harness, customer);
  await addToCart(harness, customer, product.id, 4);
  const placed = await placeOrder(harness, customer, addressId, 'idem-invoice-001');
  const orderId = (await placed.json() as { orderId: string }).orderId;
  const detail = await (await harness.request(`/api/admin/orders/${orderId}`, { cookie: admin })).json() as {
    items: { unitPricePaise: number; quantity: number; name: string }[];
    address: { pincode: string };
    paymentMethod: string;
  };
  assert.equal(detail.paymentMethod, 'cod');
  assert.equal(detail.address.pincode, '823001');
  assert.equal(detail.items[0].unitPricePaise, 1500);
  assert.equal(detail.items[0].quantity, 4);
});

test.after(() => harness?.close());
