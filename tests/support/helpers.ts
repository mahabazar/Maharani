import worker from '../../apps/api/src/index.ts';
import { hashPassword } from '../../apps/api/src/security/password.ts';
import { SqliteD1 } from './sqlite-d1.ts';

export const ORIGIN = 'https://mart.example.test';

export interface Harness {
  db: SqliteD1;
  env: { DB: unknown; APP_ENV: string; APP_ORIGIN: string };
  request(path: string, init?: RequestInit & { cookie?: string }): Promise<Response>;
  adminCookie(): Promise<string>;
  customerCookie(): Promise<string>;
  close(): void;
}

let counter = 0;

/** Timestamp helper so fixtures look realistic in reports. */
export const daysAgo = (days: number) => Math.floor(Date.now() / 1000) - days * 86400;

export async function createHarness(): Promise<Harness> {
  const db = SqliteD1.migrated();
  const env = { DB: db as unknown, APP_ENV: 'test', APP_ORIGIN: ORIGIN };

  const request = async (path: string, init: RequestInit & { cookie?: string } = {}) => {
    const headers = new Headers(init.headers);
    if (init.body) headers.set('content-type', 'application/json');
    if (init.cookie) headers.set('cookie', init.cookie);
    if (init.method && !['GET', 'HEAD'].includes(init.method.toUpperCase())) headers.set('origin', ORIGIN);
    return worker.fetch(new Request(`${ORIGIN}${path}`, { ...init, headers }), env as never);
  };

  const seedUser = async (email: string, password: string, role: 'admin' | 'customer') => {
    counter += 1;
    const id = `user-${role}-${counter}`;
    const now = Math.floor(Date.now() / 1000);
    const hash = await hashPassword(password);
    db.exec(`INSERT INTO users (id, email, password_hash, status, created_at, updated_at)
      VALUES ('${id}', '${email}', '${hash}', 'active', ${now}, ${now})`);
    if (role === 'admin') {
      db.exec(`INSERT INTO admin_users (user_id, role, created_at) VALUES ('${id}', 'admin', ${now})`);
    } else {
      db.exec(`INSERT INTO customers (user_id, business_name, contact_name, phone, created_at, updated_at)
        VALUES ('${id}', 'Sharma Traders', 'Ramesh Sharma', '9876543210', ${now}, ${now})`);
    }
    return { id, email, password, role };
  };

  const login = async (email: string, password: string): Promise<string> => {
    const response = await request('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (response.status !== 200) throw new Error(`login failed ${response.status}: ${await response.text()}`);
    return (response.headers.get('set-cookie') ?? '').split(';')[0];
  };

  const admin = await seedUser('owner@example.test', 'AdminPassword!2026', 'admin');
  const customer = await seedUser('shop@example.test', 'CustomerPass!2026', 'customer');
  db.exec(`INSERT INTO pincodes (pincode, area_name, active, delivery_fee_paise, minimum_order_paise, updated_at)
    VALUES ('823001', 'Civil Lines, Gaya', 1, 0, 0, ${Math.floor(Date.now() / 1000)})`);

  const adminCookie = () => login(admin.email, admin.password);
  const customerCookie = () => login(customer.email, customer.password);

  return {
    db,
    env,
    request,
    adminCookie,
    customerCookie,
    close: () => db.close(),
  };
}

/** Registers a brand-new customer so cart/order tests stay isolated. */
export async function freshCustomer(harness: Harness, prefix = 'shop'): Promise<{ cookie: string; email: string }> {
  counter += 1;
  const email = `${prefix}-${Date.now()}-${counter}@example.test`;
  const response = await harness.request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email, password: 'FreshCustomer!2026', contactName: `Shop Owner ${counter}`,
      businessName: `Shop ${counter}`, phone: `9${String(100000000 + counter).slice(0, 9)}`,
    }),
  });
  if (response.status !== 201) throw new Error(`register failed ${response.status}: ${await response.text()}`);
  return { cookie: (response.headers.get('set-cookie') ?? '').split(';')[0], email };
}

export interface SeededProduct {
  id: string;
  name: string;
  slug: string;
  piecePrice: number;
  cartonPrice: number;
  cartonUnits: number;
  minimumQuantity: number;
}

/** Inserts a product through the admin API so validation + inventory run. */
export async function createProductViaApi(
  harness: Harness,
  cookie: string,
  overrides: Record<string, unknown> = {},
): Promise<SeededProduct> {
  const name = (overrides.name as string) ?? `Test Product ${Math.random().toString(36).slice(2, 8)}`;
  // Keep derived carton pricing consistent whenever a fixture overrides the piece price.
  const piecePrice = Number(overrides.piecePricePaise ?? 2700);
  const cartonUnits = Number(overrides.cartonUnits ?? 10);
  const derivedCarton = !('cartonPricePaise' in overrides)
    ? Math.round(piecePrice * cartonUnits * 0.9)
    : overrides.cartonPricePaise;
  const payload = {
    name,
    sku: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
    description: 'Fixture product for tests.',
    unitLabel: 'piece',
    packSize: '1 kg',
    mrpPaise: 3000,
    piecePricePaise: piecePrice,
    cartonPricePaise: derivedCarton,
    cartonUnits,
    minimumQuantity: 5,
    stockQuantity: 100,
    lowStockThreshold: 10,
    status: 'active',
    isFeatured: false,
    ...overrides,
  };
  const response = await harness.request('/api/admin/products', {
    method: 'POST',
    cookie,
    body: JSON.stringify(payload),
  });
  if (response.status !== 201) throw new Error(`product create failed ${response.status}: ${await response.text()}`);
  const body = await response.json() as { id: string; slug: string };
  return {
    id: body.id,
    name,
    slug: body.slug,
    piecePrice: Number(payload.piecePricePaise),
    cartonPrice: Number(payload.cartonPricePaise ?? 0),
    cartonUnits: Number(payload.cartonUnits),
    minimumQuantity: Number(payload.minimumQuantity),
  };
}

export async function createAddress(harness: Harness, cookie: string, overrides: Record<string, unknown> = {}): Promise<string> {
  const response = await harness.request('/api/customer/addresses', {
    method: 'POST',
    cookie,
    body: JSON.stringify({
      label: 'Shop',
      recipientName: 'Ramesh Sharma',
      phone: '9876543210',
      line1: 'Sharma Traders, Station Road',
      line2: '',
      locality: 'Civil Lines',
      pincode: '823001',
      isDefault: true,
      ...overrides,
    }),
  });
  if (response.status !== 201) throw new Error(`address create failed ${response.status}: ${await response.text()}`);
  return (await response.json() as { id: string }).id;
}

export async function addToCart(
  harness: Harness,
  cookie: string,
  productId: string,
  quantity: number,
  purchaseMode: 'piece' | 'carton' = 'piece',
): Promise<Response> {
  return harness.request('/api/customer/cart/items', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ productId, quantity, purchaseMode }),
  });
}

export async function placeOrder(harness: Harness, cookie: string, addressId: string, key = `key-${Math.random().toString(36).slice(2)}-1`): Promise<Response> {
  return harness.request('/api/customer/checkout', {
    method: 'POST',
    cookie,
    body: JSON.stringify({ addressId, idempotencyKey: key, note: '' }),
  });
}
