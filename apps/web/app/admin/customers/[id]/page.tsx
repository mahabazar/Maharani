import Link from 'next/link';
import { notFound } from 'next/navigation';
import { StatusPill } from '../../../../components/status-pill';
import { apiGetSafe } from '../../../../lib/api';
import { money, date, dateTime } from '../../../../lib/format';
import { CustomerStatusControl } from './customer-status';

export const dynamic = 'force-dynamic';

interface CustomerResponse {
  customer: { id: string; email: string; status: string; createdAt: number; businessName: string | null; contactName: string | null; phone: string | null };
  addresses: { id: string; label: string; recipientName: string; phone: string; line1: string; line2: string; locality: string; pincode: string; isDefault: boolean }[];
  orders: { id: string; orderNumber: string; status: string; totalPaise: number; createdAt: number; itemCount: number }[];
}

export default async function AdminCustomerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = await apiGetSafe<CustomerResponse>(`/api/admin/customers/${encodeURIComponent(id)}`);
  if (!data) notFound();
  const { customer, addresses, orders } = data;

  return (
    <div>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 6 }}>
        <Link href="/admin/customers">Customers</Link> <span aria-hidden="true">/</span> <span>{customer.contactName ?? customer.email}</span>
      </nav>
      <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 className="admin-h1" style={{ marginBottom: 0 }}>{customer.contactName ?? 'Customer'}</h1>
          <p className="admin-sub" style={{ marginBottom: 0 }}>
            {customer.businessName ? `${customer.businessName} · ` : ''}{customer.email} · Joined {date(customer.createdAt)}
          </p>
        </div>
        <span className={`status-pill ${customer.status === 'active' ? 'status-delivered' : 'status-cancelled'}`}>{customer.status}</span>
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginTop: 16, alignItems: 'start' }}>
        <div style={{ display: 'grid', gap: 14 }}>
          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Orders</h2>
            {orders.length === 0 ? (
              <p className="hint" style={{ marginTop: 8 }}>This customer has not placed any orders yet.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 10 }}>
                <table className="data">
                  <thead><tr><th>Order</th><th>Date</th><th>Total</th><th>Status</th></tr></thead>
                  <tbody>
                    {orders.map((order) => (
                      <tr key={order.id}>
                        <td><Link href={`/admin/orders/${order.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{order.orderNumber}</Link></td>
                        <td style={{ fontSize: 12, color: 'var(--muted)' }}>{dateTime(order.createdAt)}</td>
                        <td style={{ fontWeight: 600 }}>{money(order.totalPaise)}</td>
                        <td><StatusPill status={order.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Delivery addresses</h2>
            {addresses.length === 0 ? <p className="hint" style={{ marginTop: 8 }}>No saved addresses.</p> : (
              <div className="stack-2" style={{ marginTop: 10 }}>
                {addresses.map((address) => (
                  <div key={address.id} style={{ padding: '10px 12px', background: '#fafaf9', borderRadius: 9, fontSize: 12.5, lineHeight: 1.6, color: '#475569' }}>
                    <strong style={{ color: 'var(--navy)' }}>{address.label || 'Address'}</strong>{address.isDefault ? ' (default)' : ''}<br />
                    {address.recipientName} · {address.phone}<br />
                    {address.line1}{address.line2 ? `, ${address.line2}` : ''}, {address.locality} — {address.pincode}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Account access</h2>
          <p style={{ margin: '6px 0 12px', fontSize: 12.5, color: 'var(--muted)' }}>
            Disabling an account signs the customer out everywhere and blocks new sign-ins. Order history is preserved.
          </p>
          <CustomerStatusControl customerId={customer.id} status={customer.status} />
        </section>
      </div>
    </div>
  );
}
