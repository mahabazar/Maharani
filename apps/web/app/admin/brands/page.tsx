import { BrandManager } from './brand-manager';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface BrandRow { id: string; name: string; slug: string; description: string; status: string; sort_order: number; product_count: number }

export default async function AdminBrandsPage() {
  const data = await apiGetSafe<{ items: BrandRow[] }>('/api/admin/brands');
  return <BrandManager initial={data?.items ?? []} />;
}
