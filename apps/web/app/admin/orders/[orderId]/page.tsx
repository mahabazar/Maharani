import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '../../../../components/icon';
import { StatusPill } from '../../../../components/status-pill';
import { apiGetSafe } from '../../../../lib/api';
import { money, dateTime } from '../../../../lib/format';
import { OrderStatusControl } from './order-status';

export const dynamic = 'force-dynamic';

interface OrderDetail {
  id: string; orderNumber: string; status: string; paymentMethod: string;
  subtotalPaise: number; discountPaise: number; deliveryFeePaise: number; totalPaise: number;
  createdAt: number; updatedAt: number; courierReference: string | null; adminNote: string;
  address: { recipientName: string; phone: string; line1: string; line2: string; locality: string; city: string; district: string; state: string; pincode: string };
  customer: { name: string | null; phone: string | null; email: string };
  items: { id: string; name: string; sku: string; unitPricePaise: number; quantity: number; lotUnits: number | null; lineTotalPaise: number }[];
  timeline: { fromStatus: string | null; toStatus: string; note: string; createdAt: number }[];
}

const NEXT_ACTIONS: Record<string, { status: string; label: string; kind: 'primary' | 'light' | 'danger' }[]> = {
  pending: [{ status: 'confirmed', label: 'Confirm order', kind: 'primary' }, { status: 'cancelled', label: 'Cancel order', kind: 'danger' }],
  confirmed: [{ status: 'processing', label: 'Start processing', kind: 'primary' }, { status: 'cancelled', label: 'Cancel order', kind: 'danger' }],
  processing: [{ status: 'dispatched', label: 'Mark dispatched', kind: 'primary' }, { status: 'cancelled', label: 'Cancel order', kind: 'danger' }],
  dispatched: [{ status: 'delivered', label: 'Mark delivered', kind: 'primary' }, { status: 'cancelled', label: 'Cancel order', kind: 'danger' }],
  delivered: [],
  cancelled: [],
};

export default async function AdminOrderDetailPage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const order = await apiGetSafe<OrderDetail>(`/api/admin/orders/${encodeURIComponent(orderId)}`);
  if (!order) notFound();
  const actions = NEXT_ACTIONS[order.status] ?? [];

  return (
    <div>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>
        <Link href="/admin/orders">Orders</Link> <span aria-hidden="true">/</span> <span>{order.orderNumber}</span>
      </nav>
      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 className="admin-h1" style={{ marginBottom: 0 }}>{order.orderNumber}</h1>
          <p className="admin-sub" style={{ marginBottom: 0 }}>Placed {dateTime(order.createdAt)} · Cash on delivery</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <StatusPill status={order.status} />
          <Link href={`/admin/orders/${order.id}/invoice`} className="btn btn-sm btn-light" prefetch={false}><Icon name="print" size={14} /> Invoice</Link>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', marginTop: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 14 }}>
          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Items</h2>
            <div className="table-wrap" style={{ marginTop: 10 }}>
              <table className="data">
                <thead><tr><th>Product</th><th>Unit price</th><th>Qty</th><th>Line total</th></tr></thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.name}<span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{item.sku}</span></td>
                      <td>{money(item.unitPricePaise)}{item.lotUnits ? <span style={{ display: 'block', fontSize: 10.5, color: 'var(--muted)' }}>{item.lotUnits} pcs/unit</span> : null}</td>
                      <td>{item.quantity}</td>
                      <td style={{ fontWeight: 600 }}>{money(item.lineTotalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <dl style={{ margin: '12px 0 0', display: 'grid', gap: 6, fontSize: 13 }}>
              <Row label="Subtotal" value={money(order.subtotalPaise)} />
              {order.discountPaise > 0 ? <Row label="Discount" value={`− ${money(order.discountPaise)}`} /> : null}
              <Row label="Delivery fee" value={order.deliveryFeePaise > 0 ? money(order.deliveryFeePaise) : 'Free'} />
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 8, fontWeight: 700, fontSize: 15 }}>
                <dt>Total (COD)</dt><dd style={{ margin: 0 }}>{money(order.totalPaise)}</dd>
              </div>
            </dl>
          </section>

          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Update status</h2>
            <OrderStatusControl orderId={order.id} currentStatus={order.status} actions={actions} />
          </section>
        </div>

        <div style={{ display: 'grid', gap: 14 }}>
          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Customer</h2>
            <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.7, color: '#475569' }}>
              <strong style={{ color: 'var(--navy)' }}>{order.customer.name ?? '—'}</strong><br />
              {order.customer.email}<br />
              {order.customer.phone ? <>Phone: {order.customer.phone}<br /></> : null}
            </p>
          </section>

          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Delivery address</h2>
            <p style={{ margin: '8px 0 0', fontSize: 13, lineHeight: 1.7, color: '#475569' }}>
              <strong style={{ color: 'var(--navy)' }}>{order.address.recipientName}</strong> · {order.address.phone}<br />
              {order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />
              {order.address.locality}, {order.address.city}<br />
              {order.address.district}, {order.address.state} — {order.address.pincode}
            </p>
          </section>

          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>History</h2>
            <ol style={{ margin: '10px 0 0', paddingLeft: 18, display: 'grid', gap: 8, fontSize: 12.5, color: '#475569' }}>
              {order.timeline.map((event, index) => (
                <li key={`${event.toStatus}-${index}`}>
                  <strong style={{ color: 'var(--navy)', textTransform: 'capitalize' }}>{event.toStatus}</strong> — {event.note}
                  <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>{dateTime(event.createdAt)}</span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div style={{ display: 'flex', justifyContent: 'space-between' }}><dt style={{ color: '#334155' }}>{label}</dt><dd style={{ margin: 0 }}>{value}</dd></div>;
}
