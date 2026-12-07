import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { RegisterForm } from './register-form';
import { Icon } from '../../components/icon';

export const metadata: Metadata = {
  title: 'Create a business account',
  description: 'Register your shop with Maharani Mart to order wholesale FMCG goods in Gaya with cash on delivery.',
};

export default function RegisterPage() {
  return (
    <div className="container-page" style={{ paddingTop: 24, paddingBottom: 24 }}>
      <div style={{ display: 'grid', gap: 28, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
        <div>
          <Link href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
            <span className="brand-mark" aria-hidden="true">M</span>
            <span className="brand-name">Maharani Mart<span className="brand-sub">Wholesale for business</span></span>
          </Link>
          <h1 style={{ margin: '0 0 8px', font: '600 clamp(24px,3vw,32px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
            Create your business account
          </h1>
          <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--muted)' }}>
            One account keeps your cart, delivery addresses and order history together. No OTP, no WhatsApp — just a password.
          </p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 12 }}>
            <Feature icon="package" title="Wholesale pricing" body="See piece, box and peti prices with the pieces per pack on every product." />
            <Feature icon="address" title="Saved delivery addresses" body="Save multiple shop addresses and pick one at checkout." />
            <Feature icon="orders" title="Order history & reorder" body="Track order status and rebuild a past order in one tap." />
            <Feature icon="shield" title="Secure sessions" body="Passwords are hashed with PBKDF2; sessions use HttpOnly cookies." />
          </ul>
        </div>
        <Suspense fallback={<div className="card card-pad"><div className="skeleton" style={{ height: 220 }} /></div>}>
          <RegisterForm />
        </Suspense>
      </div>
    </div>
  );
}

function Feature({ icon, title, body }: { icon: 'package' | 'address' | 'orders' | 'shield'; title: string; body: string }) {
  return (
    <li style={{ display: 'flex', gap: 10 }}>
      <span style={{ width: 32, height: 32, flex: '0 0 auto', borderRadius: 9, display: 'grid', placeItems: 'center', background: 'var(--orange-soft)', color: 'var(--orange-deep)' }}>
        <Icon name={icon} size={16} />
      </span>
      <span style={{ display: 'grid', gap: 2 }}>
        <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>{title}</strong>
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>{body}</span>
      </span>
    </li>
  );
}
