'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { Icon } from './icon';
import { SearchBox } from './search-box';
import { money } from '../lib/format';

export interface HeaderUser {
  name: string;
  email: string;
  role: 'admin' | 'customer';
}

const categories = [
  { label: 'All products', href: '/products' },
  { label: 'Categories', href: '/categories' },
  { label: 'Brands', href: '/brands' },
  { label: 'Wholesale pricing', href: '/wholesale' },
  { label: 'Delivery in Gaya', href: '/delivery' },
  { label: 'My orders', href: '/account/orders' },
];

export function SiteHeader({
  user,
  cartCount,
  cartTotal,
  announcement,
}: {
  user: HeaderUser | null;
  cartCount: number;
  cartTotal: number;
  announcement: string;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <>
      <div className="announce">
        <div className="container-page announce-inner">
          <span aria-hidden="true">🚚</span>
          <span>{announcement}</span>
          <span className="hidden sm:inline">·</span>
          <strong>Cash on delivery only</strong>
        </div>
      </div>

      <header className="site-header">
        <div className="container-page">
          <div className="header-main">
            <Link href="/" aria-label="Maharani Mart home" style={{ display: 'flex', alignItems: 'center', gap: 10, flex: '0 0 auto' }}>
              <span className="brand-mark" aria-hidden="true">M</span>
              <span className="brand-name">
                Maharani Mart
                <span className="brand-sub">Wholesale for business</span>
              </span>
            </Link>

            <div className="hidden md:block" style={{ flex: 1 }}>
              <SearchBox />
            </div>

            <div className="header-actions">
              {user ? (
                <Link href={user.role === 'admin' ? '/admin' : '/account'} className="header-action">
                  <Icon name="user" size={20} />
                  <span>{user.role === 'admin' ? 'Admin' : user.name.split(' ')[0] || 'Account'}</span>
                </Link>
              ) : (
                <Link href="/login" className="header-action">
                  <Icon name="user" size={20} />
                  <span>Sign in</span>
                </Link>
              )}
              <Link href="/cart" className="header-action" style={{ position: 'relative' }} aria-label={`Cart, ${cartCount} items`}>
                <Icon name="cart" size={20} />
                <span>{cartCount > 0 ? money(cartTotal) : 'Cart'}</span>
                {cartCount > 0 ? <span className="cart-badge">{cartCount > 99 ? '99+' : cartCount}</span> : null}
              </Link>
              <button
                type="button"
                className="header-action md:hidden"
                onClick={() => setMenuOpen((open) => !open)}
                aria-expanded={menuOpen}
                aria-controls="mobile-menu"
                aria-label="Menu"
              >
                <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
                <span>Menu</span>
              </button>
            </div>
          </div>

          <div className="md:hidden" style={{ paddingBottom: 10 }}>
            <SearchBox />
          </div>

          <nav className="nav-strip" aria-label="Main navigation">
            {categories.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="nav-link"
                data-active={pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href))}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {menuOpen ? (
        <div id="mobile-menu" className="card card-pad" style={{ margin: '10px 16px 0' }}>
          <nav aria-label="Mobile navigation" className="stack-2">
            {categories.map((item) => (
              <Link key={item.href} href={item.href} className="btn btn-light" onClick={() => setMenuOpen(false)}>
                {item.label}
              </Link>
            ))}
            {user ? (
              <>
                <Link href="/account" className="btn btn-light" onClick={() => setMenuOpen(false)}>My account</Link>
                {user.role === 'admin' ? (
                  <Link href="/admin" className="btn btn-dark" onClick={() => setMenuOpen(false)}>Admin panel</Link>
                ) : null}
              </>
            ) : (
              <>
                <Link href="/login" className="btn btn-light" onClick={() => setMenuOpen(false)}>Sign in</Link>
                <Link href="/register" className="btn btn-primary" onClick={() => setMenuOpen(false)}>Create account</Link>
              </>
            )}
          </nav>
        </div>
      ) : null}
    </>
  );
}
