import Link from 'next/link';
import { Icon } from '../../../components/icon';
import { StatusPill } from '../../../components/status-pill';
import { AdminPagination } from '../../../components/admin-pagination';
import { apiGetSafe } from '../../../lib/api';
import { money, dateTime } from '../../../lib/format';

export const dynamic = 'force-dynamic';

interface AdminOrder {
  id: string; orderNumber: string; status: string; totalPaise: number; createdAt: number;
  paymentMethod: string; itemCount: number; customerName: string | null; customerPhone: string | null;
}

interface OrderList { items: AdminOrder[]; page: number; pageSize: number; total: number; totalPages: number }

const STATUSES = ['', 'pending', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'];

export default async function AdminOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q : '';
  const status = typeof params.status === 'string' ? params.status : '';
  const page = typeof params.page === 'string' ? params.page : '1';

  const query = new URLSearchParams({ page, pageSize: '20' });
  if (q) query.set('q', q);
  if (status) query.set('status', status);
  const data = await apiGetSafe<OrderList>(`/api/admin/orders?${query.toString()}`);
  const orders = data?.items ?? [];

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Sales</p>
      <h1 className="admin-h1">Orders</h1>
      <p className="admin-sub">
        {data ? `${data.total} order${data.total === 1 ? '' : 's'} · confirm orders before dispatch` : 'Could not load orders.'}
      </p>

      <div className="tabs" style={{ marginBottom: 12 }}>
        {STATUSES.map((value) => (
          <Link
            key={value || 'all'}
            href={`/admin/orders${value ? `?status=${value}` : ''}`}
            className="tab"
            data-active={status === value}
          >
            {value ? value[0].toUpperCase() + value.slice(1) : 'All orders'}
          </Link>
        ))}
      </div>

      <form method="get" className="card" style={{ padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <input type="hidden" name="status" value={status} />
        <div className="field" style={{ flex: '1 1 260px' }}>
          <label htmlFor="q">Search order number, customer, phone or email</label>
          <input id="q" name="q" defaultValue={q} className="input" placeholder="MM-261207-AB12CD" />
        </div>
        <button type="submit" className="btn btn-dark"><Icon name="search" size={15} /> Search</button>
        {(q || status) ? <Link href="/admin/orders" className="btn btn-ghost">Clear</Link> : null}
      </form>

      {orders.length === 0 ? (
        <div className="empty-state" style={{ marginTop: 14, padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="orders" size={22} /></span>
          <h3>{q || status ? 'No orders match these filters' : 'No orders yet'}</h3>
          <p>Customer orders will appear here as soon as they are placed on the storefront.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data">
              <thead>
                <tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th aria-label="Actions" /></tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <Link href={`/admin/orders/${order.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{order.orderNumber}</Link>
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{dateTime(order.createdAt)}</span>
                    </td>
                    <td style={{ fontSize: 12.5 }}>
                      {order.customerName ?? '—'}
                      <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>{order.customerPhone ?? ''}</span>
                    </td>
                    <td>{order.itemCount}</td>
                    <td style={{ fontWeight: 600 }}>{money(order.totalPaise)}</td>
                    <td><span className="tag tag-grey">COD</span></td>
                    <td><StatusPill status={order.status} /></td>
                    <td><Link href={`/admin/orders/${order.id}`} className="btn btn-sm btn-light">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination currentPage={data?.page ?? 1} totalPages={data?.totalPages ?? 1} base="/admin/orders" query={{ q, status }} />
        </>
      )}
    </div>
  );
}
