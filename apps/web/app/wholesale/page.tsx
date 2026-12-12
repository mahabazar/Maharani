import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '../../components/icon';
import { PincodeCheckClient } from '../../components/pincode-check';

export const metadata: Metadata = {
  title: 'How wholesale pricing works',
  description: 'Understand piece, box and peti pricing, minimum order quantities and quantity discounts at Maharani Mart.',
};

const steps = [
  { title: 'Every product lists a piece price', body: 'The piece price is the wholesale rate for a single unit. MRP is shown only for comparison.' },
  { title: 'Box and peti prices are cheaper', body: 'Where a product is packed in boxes or cartons, the per-piece cost drops and we show exactly how many pieces are inside.' },
  { title: 'Minimum order quantity', body: 'Some products require a minimum number of pieces per line. This is shown before you add to cart, and enforced on our servers.' },
  { title: 'Offers apply automatically', body: 'Live offers — product, brand, category or cart-level — are applied during pricing. Only the best applicable offer is used per line.' },
  { title: 'Totals are recalculated at checkout', body: 'We never trust prices sent by the browser. Your payable amount is rebuilt from our database when the order is placed.' },
];

export default function WholesalePage() {
  return (
    <div className="container-page" style={{ paddingTop: 24, maxWidth: 900 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>Wholesale pricing</span>
      </nav>
      <h1 style={{ margin: '0 0 8px', font: '600 clamp(24px,3vw,32px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>How wholesale pricing works</h1>
      <p style={{ margin: '0 0 22px', fontSize: 14, color: 'var(--muted)', lineHeight: 1.7 }}>
        Maharani Mart is built for shops that buy in volume. Pricing is transparent at every step — you always see
        the piece price, the pack size and the total before confirming.
      </p>

      <div style={{ display: 'grid', gap: 12 }}>
        {steps.map((step, index) => (
          <section key={step.title} className="card card-pad" style={{ display: 'flex', gap: 14 }}>
            <span style={{ width: 30, height: 30, flex: '0 0 auto', borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--navy)', color: '#fff', fontSize: 13, fontWeight: 700 }}>
              {index + 1}
            </span>
            <div>
              <h2 style={{ margin: 0, font: '600 15px/1.3 var(--font-display)', color: 'var(--navy)' }}>{step.title}</h2>
              <p style={{ margin: '5px 0 0', fontSize: 13, color: 'var(--muted)', lineHeight: 1.65 }}>{step.body}</p>
            </div>
          </section>
        ))}
      </div>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Example price ladder</h2>
        <div className="table-wrap" style={{ marginTop: 12 }}>
          <table className="data">
            <thead><tr><th>Option</th><th>Pieces</th><th>Price</th><th>Effective per piece</th></tr></thead>
            <tbody>
              <tr><td>Single piece</td><td>1</td><td>₹27</td><td>₹27.00</td></tr>
              <tr><td>Box</td><td>10</td><td>₹255</td><td>₹25.50</td></tr>
              <tr><td>Carton / peti</td><td>20</td><td>₹480</td><td>₹24.00</td></tr>
            </tbody>
          </table>
        </div>
        <p className="hint" style={{ marginTop: 10 }}>
          Illustrative only — the actual numbers always come from the live product record in our catalogue.
        </p>
      </section>

      <section className="card card-pad" style={{ marginTop: 18 }}>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Check delivery to your shop</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>We deliver only within enabled Gaya pincodes.</p>
          </div>
          <PincodeCheckClient compact />
        </div>
      </section>

      <div style={{ display: 'flex', gap: 10, marginTop: 18, flexWrap: 'wrap' }}>
        <Link href="/products" className="btn btn-primary">Browse catalogue <Icon name="arrow-right" size={15} /></Link>
        <Link href="/delivery" className="btn btn-light">Delivery areas</Link>
      </div>
    </div>
  );
}
