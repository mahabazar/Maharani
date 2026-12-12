import Link from 'next/link';
import { Icon } from '../../../components/icon';
import { StatusPill } from '../../../components/status-pill';
import { apiGetSafe } from '../../../lib/api';
import { money } from '../../../lib/format';
import { ProductTableActions } from './product-actions';
import { AdminPagination as Pagination } from '../../../components/admin-pagination';

export const dynamic = 'force-dynamic';

interface AdminProduct {
  id: string; name: string; slug: string; sku: string; status: string;
  piecePricePaise: number; cartonPricePaise: number | null; cartonUnits: number | null;
  stockQuantity: number; lowStock: boolean; minimumQuantity: number;
  brand: { name: string } | null; category: { name: string } | null;
  updatedAt?: number;
}

interface ProductList { items: AdminProduct[]; page: number; pageSize: number; total: number; totalPages: number }

const STATUSES = ['', 'active', 'draft', 'inactive'];

export default async function AdminProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q : '';
  const status = typeof params.status === 'string' ? params.status : '';
  const page = typeof params.page === 'string' ? params.page : '1';

  const query = new URLSearchParams({ page, pageSize: '20' });
  if (q) query.set('q', q);
  if (status) query.set('status', status);

  const data = await apiGetSafe<ProductList>(`/api/admin/products?${query.toString()}`);
  const products = data?.items ?? [];

  return (
    <div>
      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <p className="text-small text-muted" style={{ margin: 0 }}>Catalogue</p>
          <h1 className="admin-h1">Products</h1>
          <p className="admin-sub">{data ? `${data.total} product${data.total === 1 ? '' : 's'} · ${products.filter((p) => p.status === 'active').length} active on this page` : 'Could not load products.'}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Link href="/admin/products/import" className="btn btn-sm btn-light"><Icon name="upload" size={14} /> Bulk import</Link>
          <Link href="/admin/products/export" className="btn btn-sm btn-light" prefetch={false}><Icon name="download" size={14} /> Export CSV</Link>
          <Link href="/admin/products/new" className="btn btn-sm btn-primary"><Icon name="plus" size={14} /> Add product</Link>
        </div>
      </div>

      <form method="get" className="card" style={{ padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 14 }}>
        <div className="field" style={{ flex: '2 1 220px' }}>
          <label htmlFor="q">Search</label>
          <input id="q" name="q" defaultValue={q} className="input" placeholder="Name, SKU, brand" />
        </div>
        <div className="field" style={{ flex: '1 1 150px' }}>
          <label htmlFor="status">Status</label>
          <select id="status" name="status" defaultValue={status} className="select">
            {STATUSES.map((value) => <option key={value || 'all'} value={value}>{value ? value[0].toUpperCase() + value.slice(1) : 'All statuses'}</option>)}
          </select>
        </div>
        <button type="submit" className="btn btn-dark"><Icon name="search" size={15} /> Filter</button>
        {(q || status) ? <Link href="/admin/products" className="btn btn-ghost">Clear</Link> : null}
      </form>

      {products.length === 0 ? (
        <div className="empty-state" style={{ marginTop: 16, padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="package" size={22} /></span>
          <h3>{q || status ? 'No products match these filters' : 'No products yet'}</h3>
          <p>Products you add here appear on the storefront immediately when their status is Active.</p>
          <Link href="/admin/products/new" className="btn btn-primary btn-sm">Add your first product</Link>
        </div>
      ) : (
        <>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data">
              <thead>
                <tr>
                  <th>Product</th><th>Brand / Category</th><th>Piece</th><th>Peti</th><th>Stock</th><th>MOQ</th><th>Status</th><th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <Link href={`/admin/products/${product.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{product.name}</Link>
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{product.sku}</span>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {product.brand?.name ?? '—'}
                      <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>{product.category?.name ?? 'No category'}</span>
                    </td>
                    <td style={{ fontWeight: 600 }}>{money(product.piecePricePaise)}</td>
                    <td style={{ fontSize: 12.5 }}>
                      {product.cartonPricePaise ? <>{money(product.cartonPricePaise)}<span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>{product.cartonUnits} pcs</span></> : '—'}
                    </td>
                    <td>
                      <span style={{ fontWeight: 600, color: product.stockQuantity === 0 ? 'var(--danger)' : product.lowStock ? '#b45309' : 'inherit' }}>
                        {product.stockQuantity}
                      </span>
                      {product.lowStock ? <span className="tag tag-orange" style={{ marginLeft: 4 }}>low</span> : null}
                    </td>
                    <td style={{ color: 'var(--muted)' }}>{product.minimumQuantity}</td>
                    <td><StatusPill status={product.status} /></td>
                    <td style={{ whiteSpace: 'nowrap' }}><ProductTableActions productId={product.id} status={product.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination currentPage={data?.page ?? 1} totalPages={data?.totalPages ?? 1} query={{ q, status }} base="/admin/products" />
        </>
      )}
    </div>
  );
}

