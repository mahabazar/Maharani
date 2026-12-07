import type { Env } from '../types.ts';
import { nowSeconds } from '../http.ts';

export interface BusinessSettings {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  supportHours: string;
  gstin: string;
}

export interface DeliverySettings {
  freeAbovePaise: number;
  defaultFeePaise: number;
  minimumOrderPaise: number;
}

export interface OrderSettings {
  allowCustomerCancel: boolean;
  pendingReminder: string;
}

export interface StoreSettings {
  business: BusinessSettings;
  delivery: DeliverySettings;
  orders: OrderSettings;
}

/**
 * Safe defaults. These are configuration, not demo catalog data: no products,
 * brands, categories or customers are ever invented here.
 */
export const DEFAULT_SETTINGS: StoreSettings = {
  business: {
    name: 'Maharani Mart',
    tagline: 'Wholesale for your business',
    phone: '',
    email: '',
    address: '',
    supportHours: '',
    gstin: '',
  },
  delivery: {
    freeAbovePaise: 0,
    defaultFeePaise: 0,
    minimumOrderPaise: 0,
  },
  orders: {
    allowCustomerCancel: true,
    pendingReminder: '',
  },
};

async function readKey<T extends object>(env: Env, key: string, fallback: T): Promise<T> {
  const row = await env.DB.prepare('SELECT value_json FROM settings WHERE key = ?').bind(key).first<{ value_json: string }>();
  if (!row) return fallback;
  try {
    const parsed = JSON.parse(row.value_json) as Partial<T>;
    return { ...fallback, ...parsed };
  } catch {
    return fallback;
  }
}

export async function parseSettings(env: Env): Promise<StoreSettings> {
  const [business, delivery, orders] = await Promise.all([
    readKey(env, 'business', DEFAULT_SETTINGS.business),
    readKey(env, 'delivery', DEFAULT_SETTINGS.delivery),
    readKey(env, 'orders', DEFAULT_SETTINGS.orders),
  ]);
  return { business, delivery, orders };
}

export async function saveSettings(env: Env, key: string, value: Record<string, unknown>): Promise<void> {
  await env.DB.prepare(`INSERT INTO settings (key, value_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`)
    .bind(key, JSON.stringify(value), nowSeconds()).run();
}
