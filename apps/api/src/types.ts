import type { Db } from '../../../packages/shared/src/db.ts';

/**
 * The slice of an S3/R2-style object store the media routes use.
 *
 * Declared structurally instead of importing `R2Bucket` so this file compiles
 * without `@cloudflare/workers-types`. The existing Cloudflare R2 binding still
 * satisfies it, as does the object-storage driver added in Phase 3.
 */
export interface MediaBucket {
  get(key: string): Promise<{
    body: ReadableStream;
    size: number;
    httpEtag: string;
    httpMetadata?: { contentType?: string };
  } | null>;
  put(
    key: string,
    value: Uint8Array,
    options?: {
      httpMetadata?: { contentType?: string; cacheControl?: string };
      customMetadata?: Record<string, string>;
    },
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

/**
 * Runtime-neutral environment contract.
 *
 * `Db` is the portable SQLite interface from packages/shared/src/db.ts. Turso,
 * local SQLite and (still) D1's binding all satisfy it, so no call site below
 * this file knows or cares which backend it is talking to.
 */
export interface Env {
  DB: Db;
  /**
   * Object storage for product images. Optional so the app runs (and works)
   * before storage is configured: the media route reports `media_unconfigured`
   * instead of crashing. The R2 binding shape is retained for Phase 1 only;
   * Phase 3 replaces this with the Cloudinary-backed driver.
   */
  MEDIA?: MediaBucket;
  /**
   * Cloudinary credentials. Server-only: read from `process.env` inside the API
   * runtime and never serialised into a response, a page prop or a client
   * component. When any of the three is absent the media routes answer
   * `media_unconfigured` instead of failing at startup.
   */
  CLOUDINARY_CLOUD_NAME?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  APP_ENV?: string;
  /** Comma-separated list of first-party origins allowed to mutate state. */
  APP_ORIGIN?: string;
  /** Resend API key for transactional account emails (optional). */
  RESEND_API_KEY?: string;
  /** Verified sender address for transactional email. */
  MAIL_FROM?: string;
}

/** Shapes returned by D1 `.first<T>()` for the queries in this Worker. */
export interface CountRow {
  count: number;
}

export interface ProductRow {
  id: string;
  sku: string;
  name: string;
  slug: string;
  description: string;
  category_id: string | null;
  subcategory_id: string | null;
  brand_id: string | null;
  barcode: string | null;
  mrp_paise: number;
  piece_price_paise: number;
  box_price_paise: number | null;
  box_units: number | null;
  carton_price_paise: number | null;
  carton_units: number | null;
  minimum_quantity: number;
  status: string;
  unit_label: string;
  pack_size: string;
  is_featured: number;
  created_at: number;
  updated_at: number;
  stock_quantity: number | null;
  low_stock_threshold: number | null;
  category_name: string | null;
  category_slug: string | null;
  brand_name: string | null;
  brand_slug: string | null;
  image_key: string | null;
}
