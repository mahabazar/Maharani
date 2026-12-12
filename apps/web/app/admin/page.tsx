import Link from 'next/link';
import { Icon } from '../../components/icon';
import { StatusPill } from '../../components/status-pill';
import { apiGetSafe } from '../../lib/api';
import { money, date } from '../../lib/format';

export const dynamic = 'force-dynamic';

interface Dashboard {
  counts: Record<string, number>;
  recentOrders: { id: string; order_number: string; status: string; total_paise: number; created_at: number; contact_name: string | null; phone: string | null }[];
  lowStock: { id: string; name: string; sku: string; available_quantity: number; low_stock_threshold: number }[];
  daily: { day: string; orders: number; revenue: number }[];
}

export default async function AdminDashboardPage() {
  const data = await apiGetSafe<Dashboard>('/api/admin/dashboard');
  const counts = data?.counts ?? {};
  const hasCatalog = (counts.products ?? 0) > 0;
  const hasOrders = (counts.total_orders ?? 0) > 0;

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Overview</p>
      <h1 className="admin-h1">Dashboard</h1>
      <p className="admin-sub">Live figures from your database. Nothing here is sample data.</p>

      <div className="stat-grid">
        <Stat label="Total orders" value={String(counts.total_orders ?? 0)} icon="orders" note={`${counts.pending ?? 0} pending review`} />
        <Stat label="Revenue (non-cancelled)" value={money(counts.revenue ?? 0)} icon="rupee" note={`${money(counts.delivered_revenue ?? 0)} delivered`} />
        <Stat label="Customers" value={String(counts.customers ?? 0)} icon="users" />
        <Stat label="Products" value={String(counts.products ?? 0)} icon="package" note={`${counts.active_products ?? 0} active`} />
      </div>

      <div className="stat-grid" style={{ marginTop: 10 }}>
        <Stat label="Pending" value={String(counts.pending ?? 0)} icon="clock" />
        <Stat label="Confirmed" value={String(counts.confirmed ?? 0)} icon="check" />
        <Stat label="Delivered" value={String(counts.delivered ?? 0)} icon="truck" />
        <Stat label="Cancelled" value={String(counts.cancelled ?? 0)} icon="x-circle" />
      </div>

      {!hasCatalog ? (
        <div className="alert alert-warning" style={{ marginTop: 16 }}>
          <Icon name="info" size={16} />
          <span>
            The catalogue is empty. <Link href="/admin/products/new" style={{ fontWeight: 700, textDecoration: 'underline' }}>Add your first product</Link>{' '}
            and set up <Link href="/admin/categories" style={{ fontWeight: 700, textDecoration: 'underline' }}>categories</Link>,{' '}
            <Link href="/admin/brands" style={{ fontWeight: 700, textDecoration: 'underline' }}>brands</Link> and{' '}
            <Link href="/admin/delivery" style={{ fontWeight: 700, textDecoration: 'underline' }}>delivery pincodes</Link>.
          </span>
        </div>
      ) : null}

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', marginTop: 18, alignItems: 'start' }}>
        <section>
          <div className="flex items-center justify-between" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Recent orders</h2>
            <Link href="/admin/orders" className="section-link">All orders <Icon name="chevron-right" size={13} /></Link>
          </div>
          {data?.recentOrders.length ? (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th></tr></thead>
                <tbody>
                  {data.recentOrders.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <Link href={`/admin/orders/${order.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{order.order_number}</Link>
                        <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{date(order.created_at)}</span>
                      </td>
                      <td style={{ fontSize: 12.5 }}>{order.contact_name ?? '—'}<span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>{order.phone ?? ''}</span></td>
                      <td style={{ fontWeight: 600 }}>{money(order.total_paise)}</td>
                      <td><StatusPill status={order.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state" style={{ padding: '30px 18px' }}>
              <span className="empty-icon"><Icon name="orders" size={19} /></span>
              <h3>{hasOrders ? 'No recent orders' : 'No orders yet'}</h3>
              <p>Orders placed by customers will appear here in real time.</p>
            </div>
          )}
        </section>

        <section>
          <div className="flex items-center justify-between" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Low stock</h2>
            <Link href="/admin/inventory?low=1" className="section-link">Inventory <Icon name="chevron-right" size={13} /></Link>
          </div>
          {data?.lowStock.length ? (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Product</th><th>Stock</th><th>Threshold</th></tr></thead>
                <tbody>
                  {data.lowStock.map((product) => (
                    <tr key={product.id}>
                      <td><Link href={`/admin/products/${product.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{product.name}</Link><span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{product.sku}</span></td>
                      <td style={{ fontWeight: 700, color: product.available_quantity === 0 ? 'var(--danger)' : '#b45309' }}>{product.available_quantity}</td>
                      <td style={{ color: 'var(--muted)' }}>{product.low_stock_threshold}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty-state" style={{ padding: '30px 18px' }}>
              <span className="empty-icon"><Icon name="inventory" size={19} /></span>
              <h3>Stock levels are healthy</h3>
              <p>Products at or below their low-stock threshold will be listed here.</p>
            </div>
          )}
        </section>
      </div>

      <section style={{ marginTop: 18 }}>
        <h2 style={{ margin: '0 0 10px', font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Last 14 days</h2>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Date</th><th>Orders</th><th>Revenue</th></tr></thead>
            <tbody>
              {data?.daily.length ? data.daily.map((row) => (
                <tr key={row.day}><td>{row.day}</td><td>{row.orders}</td><td style={{ fontWeight: 600 }}>{money(row.revenue)}</td></tr>
              )) : <tr><td colSpan={3} style={{ color: 'var(--muted)' }}>No orders in the last 14 days.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, icon, note }: { label: string; value: string; icon: 'orders' | 'rupee' | 'users' | 'package' | 'clock' | 'check' | 'truck' | 'x-circle'; note?: string }) {
  return (
    <div className="stat-card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <span className="stat-label">{label}</span>
        <span style={{ color: '#cbd5e1' }}><Icon name={icon} size={15} /></span>
      </div>
      <div className="stat-value">{value}</div>
      {note ? <div className="stat-note">{note}</div> : null}
    </div>
  );
}
