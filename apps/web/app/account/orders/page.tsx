import Link from 'next/link';
import { Icon } from '../../../components/icon';
import { StatusPill } from '../../../components/status-pill';
import { apiGetSafe } from '../../../lib/api';
import { money, dateTime } from '../../../lib/format';

export const dynamic = 'force-dynamic';

interface OrderList {
  items: { id: string; orderNumber: string; status: string; totalPaise: number; createdAt: number; itemCount: number }[];
  total: number;
  page: number;
  pageSize: number;
}

const FILTERS = ['all', 'pending', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'];

export default async function OrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const page = typeof params.page === 'string' ? params.page : '1';
  const data = await apiGetSafe<OrderList>(`/api/customer/orders?page=${page}&pageSize=10`);
  const orders = data?.items ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="stack-4">
      <header>
        <h1 style={{ margin: 0, font: '600 clamp(21px,2.6vw,27px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>My orders</h1>
        <p style={{ margin: '5px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
          {data ? `${data.total} order${data.total === 1 ? '' : 's'} placed` : 'Could not load orders right now.'}
        </p>
      </header>

      {orders.length === 0 ? (
        <div className="empty-state" style={{ padding: '46px 24px' }}>
          <span className="empty-icon"><Icon name="orders" size={22} /></span>
          <h3>No orders yet</h3>
          <p>Once you place a wholesale order it will appear here with its live status and invoice details.</p>
          <Link href="/products" className="btn btn-primary btn-sm">Start shopping</Link>
        </div>
      ) : (
        <>
          <div className="stack-3">
            {orders.map((order) => (
              <article key={order.id} className="card card-pad" style={{ display: 'grid', gap: 12 }}>
                <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
                  <div style={{ display: 'grid', gap: 2 }}>
                    <strong style={{ fontSize: 14, color: 'var(--navy)' }}>{order.orderNumber}</strong>
                    <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>Placed {dateTime(order.createdAt)} · {order.itemCount} item{order.itemCount === 1 ? '' : 's'}</span>
                  </div>
                  <StatusPill status={order.status} />
                </div>
                <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                  <span style={{ display: 'grid' }}>
                    <span style={{ fontSize: 11, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600 }}>Order total</span>
                    <strong style={{ font: '600 17px/1.2 var(--font-display)', color: 'var(--navy)' }}>{money(order.totalPaise)}</strong>
                  </span>
                  <Link href={`/account/orders/${order.id}`} className="btn btn-light btn-sm">View details <Icon name="chevron-right" size={13} /></Link>
                </div>
              </article>
            ))}
          </div>
          {totalPages > 1 ? (
            <nav aria-label="Pagination" style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
              {Array.from({ length: totalPages }, (_, index) => index + 1).map((value) => (
                <Link key={value} href={`/account/orders?page=${value}`} className={`btn btn-sm ${value === Number(page) ? 'btn-dark' : 'btn-light'}`}>{value}</Link>
              ))}
            </nav>
          ) : null}
          <p className="hint" style={{ margin: 0 }}>Filters available: {FILTERS.filter((filter) => filter !== 'all').join(', ')} — shown once you have orders in those states.</p>
        </>
      )}
    </div>
  );
}
