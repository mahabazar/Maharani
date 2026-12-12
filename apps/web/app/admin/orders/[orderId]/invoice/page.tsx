import Link from 'next/link';
import { notFound } from 'next/navigation';
import { apiGetSafe } from '../../../../../lib/api';
import { money, dateTime } from '../../../../../lib/format';
import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';

interface OrderDetail {
  id: string; orderNumber: string; status: string; paymentMethod: string;
  subtotalPaise: number; discountPaise: number; deliveryFeePaise: number; totalPaise: number; createdAt: number;
  address: { recipientName: string; phone: string; line1: string; line2: string; locality: string; city: string; district: string; state: string; pincode: string };
  customer: { name: string | null; phone: string | null; email: string };
  items: { id: string; name: string; sku: string; unitPricePaise: number; quantity: number; lotUnits: number | null; lineTotalPaise: number }[];
}

interface BusinessInfo { name: string; phone: string; email: string; address: string; gstin: string; tagline: string }

export default async function InvoicePage({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = await params;
  const [order, business] = await Promise.all([
    apiGetSafe<OrderDetail>(`/api/admin/orders/${encodeURIComponent(orderId)}`),
    apiGetSafe<BusinessInfo>('/api/store/info'),
  ]);
  if (!order) notFound();

  return (
    <div>
      <div className="no-print flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <p className="text-small text-muted" style={{ margin: 0 }}>Orders / {order.orderNumber}</p>
          <h1 className="admin-h1">Invoice</h1>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <PrintButton />
          <Link href={`/admin/orders/${order.id}`} className="btn btn-sm btn-light">Back to order</Link>
        </div>
      </div>

      <article className="card print-sheet" style={{ padding: 28, maxWidth: 820, margin: '0 auto' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', borderBottom: '2px solid var(--navy)', paddingBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, font: '600 22px var(--font-display)', color: 'var(--navy)' }}>{business?.name ?? 'Maharani Mart'}</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#475569', lineHeight: 1.6 }}>
              {business?.address ? <>{business.address}<br /></> : null}
              {business?.phone ? <>Phone: {business.phone}<br /></> : null}
              {business?.email ? <>{business.email}<br /></> : null}
              {business?.gstin ? <>GSTIN: {business.gstin}</> : null}
            </p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <p style={{ margin: 0, fontSize: 11, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--muted)' }}>Tax invoice / Order</p>
            <strong style={{ display: 'block', fontSize: 17, color: 'var(--navy)' }}>{order.orderNumber}</strong>
            <span style={{ fontSize: 12, color: '#475569' }}>{dateTime(order.createdAt)}</span>
            <span style={{ display: 'block', fontSize: 12, color: '#475569' }}>Payment: Cash on delivery</span>
            <span style={{ display: 'block', fontSize: 12, color: '#475569', textTransform: 'capitalize' }}>Status: {order.status}</span>
          </div>
        </header>

        <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 16 }}>
          <section style={{ flex: '1 1 240px' }}>
            <h3 style={{ margin: 0, fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>Billed to</h3>
            <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.7, color: '#334155' }}>
              <strong>{order.customer.name ?? order.address.recipientName}</strong><br />
              {order.customer.email}<br />
              {order.customer.phone ? <>Phone: {order.customer.phone}</> : null}
            </p>
          </section>
          <section style={{ flex: '1 1 240px' }}>
            <h3 style={{ margin: 0, fontSize: 11, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>Deliver to</h3>
            <p style={{ margin: '6px 0 0', fontSize: 13, lineHeight: 1.7, color: '#334155' }}>
              <strong>{order.address.recipientName}</strong><br />
              {order.address.line1}{order.address.line2 ? `, ${order.address.line2}` : ''}<br />
              {order.address.locality}, {order.address.city}<br />
              {order.address.district}, {order.address.state} — {order.address.pincode}<br />
              Phone: {order.address.phone}
            </p>
          </section>
        </div>

        <table className="data" style={{ marginTop: 18 }}>
          <thead>
            <tr><th style={{ width: '45%' }}>Item</th><th>SKU</th><th>Unit price</th><th>Qty</th><th style={{ textAlign: 'right' }}>Amount</th></tr>
          </thead>
          <tbody>
            {order.items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}{item.lotUnits ? <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{item.lotUnits} pieces per unit</span> : null}</td>
                <td style={{ fontSize: 12 }}>{item.sku}</td>
                <td>{money(item.unitPricePaise)}</td>
                <td>{item.quantity}</td>
                <td style={{ textAlign: 'right', fontWeight: 600 }}>{money(item.lineTotalPaise)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
          <dl style={{ display: 'grid', gap: 6, fontSize: 13, minWidth: 240 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24 }}><dt>Subtotal</dt><dd style={{ margin: 0 }}>{money(order.subtotalPaise)}</dd></div>
            {order.discountPaise > 0 ? <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24 }}><dt>Discount</dt><dd style={{ margin: 0 }}>− {money(order.discountPaise)}</dd></div> : null}
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24 }}><dt>Delivery</dt><dd style={{ margin: 0 }}>{order.deliveryFeePaise > 0 ? money(order.deliveryFeePaise) : 'Free'}</dd></div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, borderTop: '1px solid var(--line)', paddingTop: 6, fontWeight: 700, fontSize: 15 }}>
              <dt>Total payable</dt><dd style={{ margin: 0 }}>{money(order.totalPaise)}</dd>
            </div>
          </dl>
        </div>

        <footer style={{ marginTop: 22, paddingTop: 12, borderTop: '1px solid var(--line)', fontSize: 11, color: 'var(--muted)', lineHeight: 1.6 }}>
          Amount collected in cash on delivery. This document is a record of the wholesale order placed on the Maharani Mart
          storefront and does not represent an online payment.
        </footer>
      </article>
    </div>
  );
}
