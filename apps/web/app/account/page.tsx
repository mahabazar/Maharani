import Link from 'next/link';
import { Icon } from '../../components/icon';
import { apiGetSafe, getCurrentUser } from '../../lib/api';
import { money, date } from '../../lib/format';
import { StatusPill } from '../../components/status-pill';

export const dynamic = 'force-dynamic';

interface OrderList {
  items: { id: string; orderNumber: string; status: string; totalPaise: number; createdAt: number; itemCount: number }[];
  total: number;
}

export default async function AccountOverviewPage() {
  const [user, orders, addresses] = await Promise.all([
    getCurrentUser(),
    apiGetSafe<OrderList>('/api/customer/orders?pageSize=5'),
    apiGetSafe<{ items: { id: string; label: string; line1: string; locality: string; pincode: string; isDefault: boolean }[] }>('/api/customer/addresses'),
  ]);

  const orderItems = orders?.items ?? [];
  const addressItems = addresses?.items ?? [];
  const spent = orderItems.filter((order) => order.status !== 'cancelled').reduce((sum, order) => sum + order.totalPaise, 0);

  return (
    <div className="stack-4">
      <header>
        <h1 style={{ margin: 0, font: '600 clamp(21px,2.6vw,27px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
          Welcome back{user?.profile?.contact_name ? `, ${user.profile.contact_name.split(' ')[0]}` : ''}
        </h1>
        <p style={{ margin: '5px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
          {user?.profile?.business_name ? `${user.profile.business_name} · ` : ''}{user?.email}
        </p>
      </header>

      <div className="stat-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
        <Stat icon="orders" label="Orders placed" value={String(orders?.total ?? 0)} />
        <Stat icon="rupee" label="Recent order value" value={money(spent)} note="Last 5 orders" />
        <Stat icon="address" label="Saved addresses" value={String(addressItems.length)} />
      </div>

      <section className="card card-pad">
        <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Recent orders</h2>
          <Link href="/account/orders" className="section-link">All orders <Icon name="chevron-right" size={13} /></Link>
        </div>
        {orderItems.length === 0 ? (
          <div className="empty-state" style={{ padding: '32px 18px' }}>
            <span className="empty-icon"><Icon name="package" size={20} /></span>
            <h3>No orders yet</h3>
            <p>Your first wholesale order will appear here with its live status.</p>
            <Link href="/products" className="btn btn-primary btn-sm">Browse the catalogue</Link>
          </div>
        ) : (
          <div className="stack-2">
            {orderItems.map((order) => (
              <Link key={order.id} href={`/account/orders/${order.id}`} className="card" style={{ padding: '12px 14px', display: 'flex', gap: 12, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span style={{ display: 'grid', gap: 2 }}>
                  <strong style={{ fontSize: 13, color: 'var(--navy)' }}>{order.orderNumber}</strong>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{date(order.createdAt)} · {order.itemCount} items</span>
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>{money(order.totalPaise)}</strong>
                  <StatusPill status={order.status} />
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="card card-pad">
        <div className="flex items-center justify-between" style={{ marginBottom: 12 }}>
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Delivery addresses</h2>
          <Link href="/account/addresses" className="section-link">Manage <Icon name="chevron-right" size={13} /></Link>
        </div>
        {addressItems.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
            No saved addresses yet. <Link href="/account/addresses" style={{ color: 'var(--orange-deep)', fontWeight: 600 }}>Add your shop address</Link> to speed up checkout.
          </p>
        ) : (
          <div className="stack-2">
            {addressItems.slice(0, 3).map((address) => (
              <div key={address.id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: '#475569' }}>
                <Icon name="pin" size={14} />
                <span>
                  <strong style={{ color: 'var(--navy)' }}>{address.label}</strong>{address.isDefault ? ' (default)' : ''} — {address.line1}, {address.locality}, {address.pincode}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({ icon, label, value, note }: { icon: 'orders' | 'rupee' | 'address'; label: string; value: string; note?: string }) {
  return (
    <div className="stat-card">
      <span style={{ color: 'var(--orange-deep)' }}><Icon name={icon} size={16} /></span>
      <div className="stat-label" style={{ marginTop: 6 }}>{label}</div>
      <div className="stat-value" style={{ fontSize: 20 }}>{value}</div>
      {note ? <div className="stat-note">{note}</div> : null}
    </div>
  );
}
