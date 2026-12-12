import Link from 'next/link';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { hasAdminSession } from '../../lib/admin-access';
import { apiGetSafe } from '../../lib/api';
import { apiFetch } from '../../lib/api-runtime';
import { AdminNav, AdminSignOut } from '../../components/admin-nav';
import { Icon } from '../../components/icon';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: { default: 'Admin', template: '%s · Maharani Mart Admin' },
  robots: { index: false, follow: false },
};

/**
 * Server-side guard for every /admin page. The Worker independently enforces
 * the admin role on every /api/admin request, so hiding UI is never the control.
 */
export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const cookieHeader = (await cookies()).toString();
  // Path-based fetcher: works with the local HTTP origin and the production
  // service binding without the layout knowing which transport is active.
  const authorized = await hasAdminSession(cookieHeader, (path, init) => apiFetch(path, init));
  if (!authorized) redirect('/login?reason=admin-required&next=/admin');

  const settings = await apiGetSafe<{ business?: { name: string } }>('/api/store/info');

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '4px 8px 16px' }}>
          <span className="brand-mark" style={{ width: 32, height: 32, fontSize: 16, borderRadius: '10px 10px 10px 4px' }} aria-hidden="true">M</span>
          <span style={{ display: 'grid' }}>
            <strong style={{ fontSize: 13.5, color: '#fff', fontFamily: 'var(--font-display)' }}>{settings?.business?.name || 'Maharani Mart'}</strong>
            <span style={{ fontSize: 9.5, letterSpacing: '.14em', textTransform: 'uppercase', color: '#94a3b8' }}>Admin panel</span>
          </span>
        </div>
        <AdminNav />
        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid rgb(255 255 255 / .1)', display: 'grid', gap: 6 }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#cbd5e1', padding: '6px 10px' }}>
            <Icon name="store" size={15} /> View storefront
          </Link>
          <AdminSignOut />
        </div>
      </aside>
      <div className="admin-main">
        <div className="admin-content">{children}</div>
      </div>
    </div>
  );
}
