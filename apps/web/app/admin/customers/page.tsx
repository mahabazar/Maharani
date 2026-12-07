import Link from 'next/link';
import { Icon } from '../../../components/icon';
import { AdminPagination } from '../../../components/admin-pagination';
import { apiGetSafe } from '../../../lib/api';
import { money, date } from '../../../lib/format';

export const dynamic = 'force-dynamic';

interface CustomerRow {
  id: string; email: string; status: string; createdAt: number; businessName: string | null;
  contactName: string | null; phone: string | null; orderCount: number; lifetimePaise: number;
}
interface CustomerList { items: CustomerRow[]; page: number; total: number; totalPages: number }

export default async function AdminCustomersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q : '';
  const page = typeof params.page === 'string' ? params.page : '1';
  const query = new URLSearchParams({ page, pageSize: '20' });
  if (q) query.set('q', q);
  const data = await apiGetSafe<CustomerList>(`/api/admin/customers?${query.toString()}`);
  const customers = data?.items ?? [];

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Sales</p>
      <h1 className="admin-h1">Customers</h1>
      <p className="admin-sub">{data ? `${data.total} registered customer${data.total === 1 ? '' : 's'}` : 'Could not load customers.'}</p>

      <form method="get" className="card" style={{ padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div className="field" style={{ flex: '1 1 280px' }}>
          <label htmlFor="q">Search name, business, phone or email</label>
          <input id="q" name="q" defaultValue={q} className="input" placeholder="Search customers" />
        </div>
        <button type="submit" className="btn btn-dark"><Icon name="search" size={15} /> Search</button>
        {q ? <Link href="/admin/customers" className="btn btn-ghost">Clear</Link> : null}
      </form>

      {customers.length === 0 ? (
        <div className="empty-state" style={{ marginTop: 14, padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="users" size={22} /></span>
          <h3>{q ? 'No customers matched' : 'No customers yet'}</h3>
          <p>Customers who register on the storefront will be listed here.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table className="data">
              <thead><tr><th>Customer</th><th>Business</th><th>Orders</th><th>Lifetime value</th><th>Joined</th><th>Status</th><th aria-label="Actions" /></tr></thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <Link href={`/admin/customers/${customer.id}`} style={{ fontWeight: 600, color: 'var(--navy)' }}>{customer.contactName ?? '—'}</Link>
                      <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{customer.email}</span>
                      {customer.phone ? <span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>{customer.phone}</span> : null}
                    </td>
                    <td style={{ fontSize: 12.5 }}>{customer.businessName ?? '—'}</td>
                    <td>{customer.orderCount}</td>
                    <td style={{ fontWeight: 600 }}>{money(customer.lifetimePaise)}</td>
                    <td style={{ fontSize: 12, color: 'var(--muted)' }}>{date(customer.createdAt)}</td>
                    <td><span className={`status-pill ${customer.status === 'active' ? 'status-delivered' : 'status-cancelled'}`}>{customer.status}</span></td>
                    <td><Link href={`/admin/customers/${customer.id}`} className="btn btn-sm btn-light">Open</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <AdminPagination currentPage={data?.page ?? 1} totalPages={data?.totalPages ?? 1} base="/admin/customers" query={{ q }} />
        </>
      )}
    </div>
  );
}
