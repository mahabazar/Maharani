import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '../../components/icon';
import { PincodeCheckClient } from '../../components/pincode-check';

export const metadata: Metadata = {
  title: 'Delivery areas in Gaya',
  description: 'Maharani Mart delivers to enabled pincodes in Gaya, Bihar. Check whether your shop is serviceable.',
};

export const dynamic = 'force-dynamic';

export default async function DeliveryPage() {
  return (
    <div className="container-page" style={{ paddingTop: 24, maxWidth: 860 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>Delivery</span>
      </nav>
      <h1 style={{ margin: '0 0 8px', font: '600 clamp(24px,3vw,32px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>Delivery in Gaya, Bihar</h1>
      <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--muted)', lineHeight: 1.7 }}>
        We deliver wholesale orders only to the Gaya areas our team has enabled. Delivery eligibility is checked
        against our pincode list when you save an address and again when you place the order.
      </p>

      <section className="card card-pad">
        <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Check your pincode</h2>
        <p style={{ margin: '4px 0 12px', fontSize: 12.5, color: 'var(--muted)' }}>Enter the 6-digit pincode of your shop.</p>
        <PincodeCheckClient compact />
      </section>

      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', marginTop: 16 }}>
        <Info icon="truck" title="Cash on delivery" body="Pay the delivery partner in cash when your goods arrive. No online payment is required." />
        <Info icon="pin" title="Serviceable pincodes only" body="If your pincode is not listed as active, checkout will not accept the address." />
        <Info icon="clock" title="Order confirmation" body="Our team confirms each order before dispatch. You will be contacted on the phone number on your account." />
        <Info icon="package" title="Minimum order value" body="Some areas have a minimum order value, shown when you check your pincode." />
      </div>

      <p className="hint" style={{ marginTop: 16 }}>
        The list of serviceable areas is managed by Maharani Mart. Areas are added or paused based on operational capacity.
      </p>
      <div style={{ display: 'flex', gap: 10, marginTop: 16, flexWrap: 'wrap' }}>
        <Link href="/products" className="btn btn-primary">Shop wholesale</Link>
        <Link href="/policies/delivery" className="btn btn-light">Delivery policy details</Link>
      </div>
    </div>
  );
}

function Info({ icon, title, body }: { icon: 'truck' | 'pin' | 'clock' | 'package'; title: string; body: string }) {
  return (
    <article className="card card-pad">
      <span style={{ color: 'var(--orange-deep)' }}><Icon name={icon} size={18} /></span>
      <h3 style={{ margin: '8px 0 4px', font: '600 14px/1.3 var(--font-display)', color: 'var(--navy)' }}>{title}</h3>
      <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)', lineHeight: 1.6 }}>{body}</p>
    </article>
  );
}
