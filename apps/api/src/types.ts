export interface Env {
  DB: D1Database;
  /**
   * R2 bucket for product images. Optional so the Worker runs (and the whole
   * app works) before the bucket is created: the media route reports
   * `media_unconfigured` instead of crashing.
   */
  MEDIA?: R2Bucket;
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
