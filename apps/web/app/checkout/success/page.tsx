import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Icon } from '../../../components/icon';
import { StatusPill } from '../../../components/status-pill';
import { apiGetSafe, getCurrentUser } from '../../../lib/api';
import { money, dateTime } from '../../../lib/format';

export const metadata: Metadata = { title: 'Order placed', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

interface OrderDetail {
  id: string;
  orderNumber: string;
  status: string;
  totalPaise: number;
  subtotalPaise: number;
  discountPaise: number;
  deliveryFeePaise: number;
  createdAt: number;
  address: { recipientName: string; line1: string; locality: string; pincode: string; phone: string };
  items: { id: string; name: string; quantity: number; lotUnits: number | null; lineTotalPaise: number }[];
}

export default async function CheckoutSuccessPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const orderId = typeof params.order === 'string' ? params.order : '';
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/account/orders');
  if (!orderId) redirect('/account/orders');

  const order = await apiGetSafe<OrderDetail>(`/api/customer/orders/${encodeURIComponent(orderId)}`);
  if (!order) redirect('/account/orders');

  return (
    <div className="container-page" style={{ paddingTop: 30, maxWidth: 760 }}>
      <div className="card card-pad" style={{ display: 'grid', gap: 16, textAlign: 'center' }}>
        <span style={{ width: 54, height: 54, margin: '0 auto', borderRadius: '50%', display: 'grid', placeItems: 'center', background: '#ecfdf5', color: 'var(--success)' }}>
          <Icon name="check-circle" size={28} />
        </span>
        <div>
          <h1 style={{ margin: 0, font: '600 clamp(22px,3vw,28px)/1.2 var(--font-display)', color: 'var(--navy)' }}>Order placed successfully</h1>
          <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
            Thank you. Our team will confirm your order and contact you on the number you provided.
          </p>
        </div>
        <div style={{ display: 'grid', gap: 6, padding: '14px 16px', background: '#fafaf9', borderRadius: 10, textAlign: 'left' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Order number</span>
            <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>{order.orderNumber}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Placed on</span>
            <span style={{ fontSize: 13 }}>{dateTime(order.createdAt)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Status</span>
            <StatusPill status={order.status} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Payment</span>
            <span style={{ fontSize: 13 }}>Cash on delivery — {money(order.totalPaise)}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
            <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Deliver to</span>
            <span style={{ fontSize: 13, textAlign: 'right' }}>{order.address.recipientName}, {order.address.line1}, {order.address.locality} — {order.address.pincode}</span>
          </div>
        </div>

        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6, textAlign: 'left' }}>
          {order.items.map((item) => (
            <li key={item.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5, color: '#475569', borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
              <span>{item.name} × {item.quantity}{item.lotUnits ? ` (${item.lotUnits} pcs each)` : ''}</span>
              <strong style={{ color: 'var(--navy)' }}>{money(item.lineTotalPaise)}</strong>
            </li>
          ))}
        </ul>

        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          <Link href={`/account/orders/${order.id}`} className="btn btn-primary">View order details</Link>
          <Link href="/products" className="btn btn-light">Continue shopping</Link>
        </div>
        <p className="hint" style={{ margin: 0 }}>
          Keep your order number handy when contacting the store about this order.
        </p>
      </div>
    </div>
  );
}
