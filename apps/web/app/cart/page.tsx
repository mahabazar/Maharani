import type { Metadata } from 'next';
import Link from 'next/link';
import { CartView } from './cart-view';
import { getCurrentUser } from '../../lib/api';

export const metadata: Metadata = {
  title: 'Wholesale cart',
  description: 'Review your Maharani Mart wholesale cart before checkout.',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function CartPage() {
  const user = await getCurrentUser();
  return (
    <div className="container-page" style={{ paddingTop: 22 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>Cart</span>
      </nav>
      <h1 style={{ margin: '0 0 4px', font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>Your wholesale cart</h1>
      <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--muted)' }}>
        Quantities are shown in pieces, boxes or cartons exactly as you selected them.
      </p>
      <CartView signedIn={!!user && user.role === 'customer'} />
    </div>
  );
}
