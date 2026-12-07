'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Icon, type IconName } from './icon';

const links: { href: string; label: string; icon: IconName }[] = [
  { href: '/account', label: 'Overview', icon: 'home' },
  { href: '/account/orders', label: 'My orders', icon: 'orders' },
  { href: '/account/addresses', label: 'Delivery addresses', icon: 'address' },
  { href: '/account/settings', label: 'Account settings', icon: 'settings' },
];

export function AccountNav() {
  const pathname = usePathname();
  const router = useRouter();

  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    router.replace('/');
    router.refresh();
  }

  return (
    <nav aria-label="Account navigation" className="stack-2">
      {links.map((link) => {
        const active = link.href === '/account' ? pathname === '/account' : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            style={{
              display: 'flex', alignItems: 'center', gap: 9, padding: '9px 11px', borderRadius: 8, fontSize: 13,
              fontWeight: active ? 600 : 500,
              background: active ? 'var(--orange-soft)' : 'transparent',
              color: active ? 'var(--orange-deep)' : '#334155',
            }}
          >
            <Icon name={link.icon} size={16} /> {link.label}
          </Link>
        );
      })}
      <button
        type="button"
        onClick={signOut}
        className="btn btn-ghost btn-sm"
        style={{ justifyContent: 'flex-start', color: '#64748b', paddingInline: 11 }}
      >
        <Icon name="logout" size={15} /> Sign out
      </button>
    </nav>
  );
}
