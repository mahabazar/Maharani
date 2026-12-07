import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '../../../../components/icon';
import { StatusPill } from '../../../../components/status-pill';
import { apiGetSafe } from '../../../../lib/api';
import { money, dateTime } from '../../../../lib/format';
import { OrderActions } from './order-actions';

export const dynamic = 'force-dynamic';

interface OrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  subtotalPaise: number;
  discountPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  createdAt: number;
  updatedAt: number;
  courierReference: string | null;
  address: { recipientName: string; phone: string; line1: string; line2: string; locality: string; city: string; district: string; state: string; pincode: string };
  items: { id: string; name: string; sku: string; unitPricePaise: number; quantity: number; lotUnits: number | null; lineTotalPaise: number }[];
  timeline: { fromStatus: string | null; toStatus: string; note: string; createdAt: number }[];
}

export default async function OrderDetailPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const order = await apiGetSafe<OrderDetail>(`/api/customer/orders/${encodeURIComponent(orderId)}`);
  if (!order) notFound();

  return (
    <div className="stack-4">
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)' }}>
        <Link href="/account/orders">My orders</Link> <span aria-hidden="true">/</span> <span>{order.orderNumber}</span>
      </nav>

      <header className="card card-pad" style={{ display: 'grid', gap: 10 }}>
        <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, font: '600 21px/1.2 var(--font-display)', color: 'var(--navy)' }}>{order.orderNumber}</h1>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              Placed {dateTime(order.createdAt)} · Cash on delivery
            </p>
          </div>
          <StatusPill status={order.status} />
        </div>
        {order.courierReference ? (
          <p className="alert alert-info" style={{ margin: 0 }}>
            <Icon name="truck" size={15} /><span>Courier reference: <strong>{order.courierReference}</strong></span>
          </p>
        ) : null}
        <OrderActions orderId={order.id} status={order.status} />
      </header>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', alignItems: 'start' }}>
        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Items</h2>
          <div className="stack-3" style={{ marginTop: 12 }}>
            {order.items.map((item) => (
              <div key={item.id} style={{ display: 'flex', gap: 10, justifyContent: 'space-between', alignItems: 'flex-start', paddingBottom: 10, borderBottom: '1px solid #f1f5f9' }}>
                <span style={{ display: 'grid', gap: 2 }}>
                  <strong style={{ fontSize: 13, color: 'var(--navy)' }}>{item.name}</strong>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                    {money(item.unitPricePaise)} × {item.quantity}{item.lotUnits ? ` (${item.lotUnits} pcs each)` : ''} · SKU {item.sku}
                  </span>
                </span>
                <strong style={{ fontSize: 13, color: 'var(--navy)', whiteSpace: 'nowrap' }}>{money(item.lineTotalPaise)}</strong>
              </div>
            ))}
          </div>
          <dl style={{ margin: '12px 0 0', display: 'grid', gap: 7, fontSize: 13 }}>
            <Line label="Subtotal" value={money(order.subtotalPaise)} />
            {order.discountPaise > 0 ? <Line label="Discount" value={`− ${money(order.discountPaise)}`} /> : null}
            <Line label="Delivery" value={order.deliveryFeePaise > 0 ? money(order.deliveryFeePaise) : 'Free'} />
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 8, fontWeight: 700, fontSize: 15 }}>
              <dt>Total payable</dt><dd style={{ margin: 0 }}>{money(order.totalPaise)}</dd>
            </div>
          </dl>
        </section>

        <div className="stack-3">
          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Delivery address</h2>
            <p style={{ margin: '8px 0 0', fontSize: 13, color: '#475569', lineHeight: 1.7 }}>
              <strong style={{ color: 'var(--navy)' }}>{order.address.recipientName}</strong><br />
              {order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />
              {order.address.locality}, {order.address.city}<br />
              {order.address.district}, {order.address.state} — {order.address.pincode}<br />
              Phone: {order.address.phone}
            </p>
          </section>

          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Status history</h2>
            <ol style={{ margin: '10px 0 0', paddingLeft: 18, display: 'grid', gap: 8, fontSize: 12.5, color: '#475569' }}>
              {order.timeline.map((event, index) => (
                <li key={`${event.toStatus}-${index}`}>
                  <strong style={{ color: 'var(--navy)', textTransform: 'capitalize' }}>{event.toStatus}</strong>
                  {' — '}{event.note}
                  <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>{dateTime(event.createdAt)}</span>
                </li>
              ))}
            </ol>
          </section>

          <Link href="/products" className="btn btn-light btn-block">Continue shopping</Link>
        </div>
      </div>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
      <dt style={{ color: '#334155' }}>{label}</dt><dd style={{ margin: 0, color: 'var(--navy)' }}>{value}</dd>
    </div>
  );
}
