'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Icon, type IconName } from './icon';

const groups: { label: string; links: { href: string; label: string; icon: IconName }[] }[] = [
  {
    label: 'Overview',
    links: [
      { href: '/admin', label: 'Dashboard', icon: 'grid' },
      { href: '/admin/reports', label: 'Reports', icon: 'chart' },
    ],
  },
  {
    label: 'Catalogue',
    links: [
      { href: '/admin/products', label: 'Products', icon: 'package' },
      { href: '/admin/categories', label: 'Categories', icon: 'list' },
      { href: '/admin/brands', label: 'Brands', icon: 'tag' },
      { href: '/admin/inventory', label: 'Inventory', icon: 'inventory' },
    ],
  },
  {
    label: 'Sales',
    links: [
      { href: '/admin/orders', label: 'Orders', icon: 'orders' },
      { href: '/admin/customers', label: 'Customers', icon: 'users' },
      { href: '/admin/delivery', label: 'Delivery pincodes', icon: 'truck' },
    ],
  },
  {
    label: 'Marketing & system',
    links: [
      { href: '/admin/banners', label: 'Banners', icon: 'banner' },
      { href: '/admin/offers', label: 'Offers', icon: 'percent' },
      { href: '/admin/settings', label: 'Settings', icon: 'settings' },
      { href: '/admin/audit', label: 'Audit log', icon: 'shield' },
    ],
  },
];

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav className="admin-nav" aria-label="Admin navigation">
      {groups.map((group) => (
        <div key={group.label}>
          <p className="nav-group">{group.label}</p>
          {group.links.map((link) => {
            const active = link.href === '/admin' ? pathname === '/admin' : pathname.startsWith(link.href);
            return (
              <Link key={link.href} href={link.href} data-active={active}>
                <Icon name={link.icon} size={15} /> {link.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

export function AdminSignOut() {
  const router = useRouter();
  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    router.replace('/login');
    router.refresh();
  }
  return (
    <button
      type="button"
      onClick={signOut}
      style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: '#cbd5e1', background: 'transparent', border: 0, padding: '6px 10px', cursor: 'pointer' }}
    >
      <Icon name="logout" size={15} /> Sign out
    </button>
  );
}
