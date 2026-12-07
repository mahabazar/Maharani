import { CategoryManager } from './category-manager';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface CategoryRow {
  id: string; parent_id: string | null; name: string; slug: string; description: string;
  status: string; sort_order: number; product_count: number;
}

export default async function AdminCategoriesPage() {
  const data = await apiGetSafe<{ items: CategoryRow[] }>('/api/admin/categories');
  return <CategoryManager initial={data?.items ?? []} />;
}
