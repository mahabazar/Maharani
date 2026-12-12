import Link from 'next/link';
import { Icon } from '../../../components/icon';
import { AdminPagination } from '../../../components/admin-pagination';
import { apiGetSafe } from '../../../lib/api';
import { date } from '../../../lib/format';

export const dynamic = 'force-dynamic';

interface InventoryRow {
  id: string; name: string; sku: string; status: string;
  available_quantity: number | null; low_stock_threshold: number | null; updated_at: number | null;
}
interface InventoryList { items: InventoryRow[]; page: number; total: number; totalPages: number }

export default async function AdminInventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const low = params.low === '1';
  const page = typeof params.page === 'string' ? params.page : '1';
  const data = await apiGetSafe<InventoryList>(`/api/admin/inventory?page=${page}&pageSize=30${low ? '&low=1' : ''}`);
  const rows = data?.items ?? [];

  const zero = rows.filter((row) => (row.available_quantity ?? 0) === 0).length;
  const lowRows = rows.filter((row) => {
    const stock = row.available_quantity ?? 0;
    return stock > 0 && stock <= (row.low_stock_threshold ?? 0);
  }).length;

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Catalogue</p>
      <h1 className="admin-h1">Inventory</h1>
      <p className="admin-sub">Stock is decremented atomically at checkout and restored when an order is cancelled.</p>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <div className="stat-card"><div className="stat-label">Tracked products</div><div className="stat-value">{data?.total ?? 0}</div></div>
        <div className="stat-card"><div className="stat-label">Out of stock (page)</div><div className="stat-value" style={{ color: zero > 0 ? 'var(--danger)' : undefined }}>{zero}</div></div>
        <div className="stat-card"><div className="stat-label">Low stock (page)</div><div className="stat-value" style={{ color: lowRows > 0 ? '#b45309' : undefined }}>{lowRows}</div></div>
      </div>

      <div className="tabs" style={{ margin: '14px 0 10px' }}>
        <Link href="/admin/inventory" className="tab" data-active={!low}>All products</Link>
        <Link href="/admin/inventory?low=1" className="tab" data-active={low}>Low stock only</Link>
      </div>

      {rows.length === 0 ? (
        <div className="empty-state" style={{ padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="inventory" size={22} /></span>
          <h3>{low ? 'No low-stock products' : 'No products to track'}</h3>
          <p>{low ? 'Everything at or below the threshold is shown here.' : 'Add products to start tracking inventory.'}</p>
          <Link href="/admin/products/new" className="btn btn-primary btn-sm">Add a product</Link>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>Product</th><th>Available</th><th>Threshold</th><th>Status</th><th>Last updated</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {rows.map((row) => {
                  const stock = row.available_quantity ?? 0;
                  const threshold = row.low_stock_threshold ?? 0;
                  const state = stock === 0 ? 'Out of stock' : stock <= threshold ? 'Low stock' : 'In stock';
                  const cls = stock === 0 ? 'status-cancelled' : stock <= threshold ? 'status-pending' : 'status-delivered';
                  return (
                    <tr key={row.id}>
                      <td><Link href={`/admin/products/${row.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{row.name}</Link><span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{row.sku}</span></td>
                      <td style={{ fontWeight: 700, fontSize: 14 }}>{stock}</td>
                      <td style={{ color: 'var(--muted)' }}>{threshold}</td>
                      <td><span className={`status-pill ${cls}`}>{state}</span></td>
                      <td style={{ fontSize: 12, color: 'var(--muted)' }}>{row.updated_at ? date(row.updated_at) : '—'}</td>
                      <td><Link href={`/admin/products/${row.id}`} className="btn btn-sm btn-light">Adjust</Link></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <AdminPagination currentPage={data?.page ?? 1} totalPages={data?.totalPages ?? 1} base="/admin/inventory" query={low ? { low: '1' } : {}} />
        </>
      )}
    </div>
  );
}
