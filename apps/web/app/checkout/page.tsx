import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CheckoutForm } from './checkout-form';
import { apiGetSafe, getCurrentUser } from '../../lib/api';
import { Icon } from '../../components/icon';

export const metadata: Metadata = {
  title: 'Checkout',
  description: 'Confirm your wholesale order. Cash on delivery in Gaya, Bihar.',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

interface Address {
  id: string; label: string; recipientName: string; phone: string; line1: string; line2: string;
  locality: string; city: string; district: string; state: string; pincode: string; isDefault: boolean;
}

interface ServerCart {
  lines: { productId: string; name: string; quantity: number; purchaseMode: string; units: number; unitsPerLot: number; lotPricePaise: number; lineTotalPaise: number; discountPaise: number }[];
  issues: string[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  itemCount: number;
  cartOfferName: string | null;
  minimumOrderPaise: number;
  meetsMinimumOrder: boolean;
}

export default async function CheckoutPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?reason=sign-in-to-order&next=/checkout');
  if (user.role !== 'customer') redirect('/admin');

  const [cart, addresses] = await Promise.all([
    apiGetSafe<ServerCart>('/api/customer/cart'),
    apiGetSafe<{ items: Address[] }>('/api/customer/addresses'),
  ]);

  const addressItems = addresses?.items ?? [];
  const cartData = cart;

  if (!cartData || cartData.lines.length === 0) {
    return (
      <div className="container-page" style={{ paddingTop: 30 }}>
        <div className="empty-state" style={{ padding: '52px 24px' }}>
          <span className="empty-icon"><Icon name="cart" size={22} /></span>
          <h3>Your cart is empty</h3>
          <p>Add products to your cart before checking out.</p>
          <Link href="/products" className="btn btn-primary btn-sm">Browse the catalogue</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page" style={{ paddingTop: 22 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/cart">Cart</Link> <span aria-hidden="true">/</span> <span>Checkout</span>
      </nav>
      <h1 style={{ margin: '0 0 4px', font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>Checkout</h1>
      <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--muted)' }}>
        Cash on delivery only. Delivery is limited to the Gaya pincodes we serve.
      </p>
      {addressItems.length === 0 ? (
        <div className="alert alert-warning" style={{ marginBottom: 16 }}>
          <Icon name="address" size={16} />
          <span>
            You do not have a delivery address yet.{' '}
            <Link href="/account/addresses" style={{ fontWeight: 700, textDecoration: 'underline' }}>Add your shop address</Link>{' '}
            to continue.
          </span>
        </div>
      ) : null}
      <CheckoutForm addresses={addressItems} cart={cartData} />
    </div>
  );
}
