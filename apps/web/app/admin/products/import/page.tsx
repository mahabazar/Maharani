import { CsvImport } from './csv-import';
import { apiGetSafe } from '../../../../lib/api';

export const dynamic = 'force-dynamic';

export default async function ImportPage() {
  const [categories, brands] = await Promise.all([
    apiGetSafe<{ items: { id: string; name: string; status: string }[] }>('/api/admin/categories'),
    apiGetSafe<{ items: { id: string; name: string; status: string }[] }>('/api/admin/brands'),
  ]);
  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Catalogue / Products</p>
      <h1 className="admin-h1">Bulk product import</h1>
      <p className="admin-sub">
        Paste or upload a CSV to create products in bulk. Each row is validated exactly like the product form;
        invalid rows are rejected and reported — nothing is silently imported.
      </p>
      <CsvImport
        categories={(categories?.items ?? []).map((item) => ({ id: item.id, name: item.name }))}
        brands={(brands?.items ?? []).map((item) => ({ id: item.id, name: item.name }))}
      />
    </div>
  );
}
