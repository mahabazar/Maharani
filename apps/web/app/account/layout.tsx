import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Icon } from '../../components/icon';
import { AccountNav } from '../../components/account-nav';
import { getCurrentUser } from '../../lib/api';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'My account',
  robots: { index: false, follow: false },
};

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect('/login?reason=sign-in-required&next=/account');
  if (user.role === 'admin') redirect('/admin');

  return (
    <div className="container-page" style={{ paddingTop: 20, paddingBottom: 24 }}>
      <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', alignItems: 'start' }}>
        <aside>
          <div className="card" style={{ padding: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span style={{ width: 40, height: 40, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--orange-soft)', color: 'var(--orange-deep)', fontWeight: 700 }}>
                {(user.profile?.contact_name ?? user.email).slice(0, 1).toUpperCase()}
              </span>
              <span style={{ display: 'grid', minWidth: 0 }}>
                <strong style={{ fontSize: 13.5, color: 'var(--navy)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.profile?.contact_name ?? 'My account'}
                </strong>
                <span style={{ fontSize: 11.5, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.email}</span>
              </span>
            </div>
            <div style={{ marginTop: 14 }}>
              <AccountNav />
            </div>
            <Link href="/products" className="btn btn-primary btn-sm btn-block" style={{ marginTop: 12 }}>
              <Icon name="cart" size={14} /> Shop wholesale
            </Link>
          </div>
        </aside>
        <div style={{ minWidth: 0 }}>{children}</div>
      </div>
    </div>
  );
}
