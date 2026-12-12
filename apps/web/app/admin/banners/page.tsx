import { BannerManager } from './banner-manager';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface BannerRow {
  id: string; title: string; object_key: string; destination_path: string | null;
  active: number; starts_at: number | null; ends_at: number | null; sort_order: number; updated_at: number;
}

export default async function AdminBannersPage() {
  const data = await apiGetSafe<{ items: BannerRow[] }>('/api/admin/banners');
  return <BannerManager initial={data?.items ?? []} />;
}
