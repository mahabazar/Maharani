import Link from 'next/link';
import { Icon } from '../../../components/icon';
import { apiGetSafe } from '../../../lib/api';
import { money } from '../../../lib/format';

export const dynamic = 'force-dynamic';

interface Reports {
  days: number;
  summary: { orders: number; revenue: number; average_order: number; cancelled: number };
  daily: { day: string; orders: number; revenue: number }[];
  topProducts: { name: string; sku: string; units: number; revenue: number }[];
  topCustomers: { contact_name: string | null; business_name: string | null; phone: string | null; email: string; orders: number; spent: number }[];
  inventory: { name: string; sku: string; available_quantity: number | null; low_stock_threshold: number | null; sold_units: number }[];
  statusBreakdown: { status: string; count: number }[];
}

const RANGES = [7, 30, 90, 365];

export default async function AdminReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const days = RANGES.includes(Number(params.days)) ? Number(params.days) : 30;
  const data = await apiGetSafe<Reports>(`/api/admin/reports?days=${days}`);

  const maxRevenue = Math.max(1, ...(data?.daily ?? []).map((row) => row.revenue ?? 0));
  const hasSales = (data?.summary.orders ?? 0) > 0;

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Insights</p>
      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 className="admin-h1">Reports</h1>
          <p className="admin-sub" style={{ marginBottom: 0 }}>Sales, customers and stock for the last {days} days.</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a href={`/admin/reports/export?days=${days}`} className="btn btn-sm btn-light"><Icon name="download" size={14} /> Export CSV</a>
        </div>
      </div>

      <div className="tabs" style={{ margin: '12px 0' }}>
        {RANGES.map((range) => (
          <Link key={range} href={`/admin/reports?days=${range}`} className="tab" data-active={days === range}>
            {range === 365 ? '1 year' : `${range} days`}
          </Link>
        ))}
      </div>

      {!hasSales ? (
        <div className="empty-state" style={{ padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="chart" size={22} /></span>
          <h3>No sales in this period</h3>
          <p>Charts and totals appear as soon as the first order is placed.</p>
        </div>
      ) : (
        <>
          <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
            <div className="stat-card"><div className="stat-label">Orders</div><div className="stat-value">{data?.summary.orders ?? 0}</div></div>
            <div className="stat-card"><div className="stat-label">Revenue</div><div className="stat-value">{money(data?.summary.revenue ?? 0)}</div><div className="stat-note">Excludes cancelled orders</div></div>
            <div className="stat-card"><div className="stat-label">Average order</div><div className="stat-value">{money(Math.round(data?.summary.average_order ?? 0))}</div></div>
            <div className="stat-card"><div className="stat-label">Cancelled</div><div className="stat-value">{data?.summary.cancelled ?? 0}</div></div>
          </div>

          <section className="card card-pad" style={{ marginTop: 16 }}>
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Daily revenue</h2>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120, marginTop: 14, overflowX: 'auto' }}>
              {(data?.daily ?? []).map((row) => (
                <div key={row.day} title={`${row.day}: ${money(row.revenue)} (${row.orders} orders)`} style={{ flex: '1 0 8px', minWidth: 6, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
                  <div style={{ height: `${Math.max(4, (row.revenue / maxRevenue) * 100)}%`, background: 'linear-gradient(180deg, #fb923c, #ea580c)', borderRadius: 3 }} />
                </div>
              ))}
            </div>
            <p className="hint" style={{ marginTop: 6 }}>{data?.daily[0]?.day} → {data?.daily[data.daily.length - 1]?.day}</p>
          </section>

          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', marginTop: 16, alignItems: 'start' }}>
            <section className="card card-pad">
              <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Top products</h2>
              {(data?.topProducts.length ?? 0) === 0 ? <p className="hint" style={{ marginTop: 8 }}>No product sales in this period.</p> : (
                <div className="table-wrap" style={{ marginTop: 10 }}>
                  <table className="data">
                    <thead><tr><th>Product</th><th>Units</th><th>Revenue</th></tr></thead>
                    <tbody>
                      {data?.topProducts.map((row) => (
                        <tr key={row.sku}><td>{row.name}<span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{row.sku}</span></td><td>{row.units}</td><td style={{ fontWeight: 600 }}>{money(row.revenue)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="card card-pad">
              <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Top customers</h2>
              {(data?.topCustomers.length ?? 0) === 0 ? <p className="hint" style={{ marginTop: 8 }}>No customer activity in this period.</p> : (
                <div className="table-wrap" style={{ marginTop: 10 }}>
                  <table className="data">
                    <thead><tr><th>Customer</th><th>Orders</th><th>Spent</th></tr></thead>
                    <tbody>
                      {data?.topCustomers.map((row) => (
                        <tr key={row.email}><td>{row.contact_name ?? row.business_name ?? row.email}<span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{row.phone ?? row.email}</span></td><td>{row.orders}</td><td style={{ fontWeight: 600 }}>{money(row.spent)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="card card-pad" style={{ marginTop: 16 }}>
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Stock movement</h2>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data">
                <thead><tr><th>Product</th><th>Sold units</th><th>Available</th><th>Status</th></tr></thead>
                <tbody>
                  {(data?.inventory ?? []).slice(0, 25).map((row) => {
                    const available = row.available_quantity ?? 0;
                    const low = available <= (row.low_stock_threshold ?? 0);
                    return (
                      <tr key={row.sku}>
                        <td>{row.name}<span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{row.sku}</span></td>
                        <td>{row.sold_units}</td>
                        <td>{available}</td>
                        <td>{available === 0 ? <span className="status-pill status-cancelled">Out</span> : low ? <span className="status-pill status-pending">Low</span> : <span className="status-pill status-delivered">OK</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
