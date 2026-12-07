import { OfferManager } from './offer-manager';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface OfferRow {
  id: string; name: string; title: string; offer_type: 'percentage' | 'fixed'; value: number;
  apply_to: 'cart' | 'product' | 'brand' | 'category'; target_id: string | null;
  min_quantity: number; carton_only: number; priority: number; active: number;
  starts_at: number | null; ends_at: number | null; updated_at: number;
}

export default async function AdminOffersPage() {
  const [offers, categories, brands, products] = await Promise.all([
    apiGetSafe<{ items: OfferRow[] }>('/api/admin/offers'),
    apiGetSafe<{ items: { id: string; name: string }[] }>('/api/admin/categories'),
    apiGetSafe<{ items: { id: string; name: string }[] }>('/api/admin/brands'),
    apiGetSafe<{ items: { id: string; name: string; sku: string }[] }>('/api/admin/products?page=1&pageSize=60'),
  ]);
  return (
    <OfferManager
      initial={offers?.items ?? []}
      categories={(categories?.items ?? []).map((row) => ({ id: row.id, name: row.name }))}
      brands={(brands?.items ?? []).map((row) => ({ id: row.id, name: row.name }))}
      products={(products?.items ?? []).map((row) => ({ id: row.id, name: row.name, sku: row.sku }))}
    />
  );
}
