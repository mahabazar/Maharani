'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Icon } from '../../components/icon';
import { money } from '../../lib/format';

interface Address {
  id: string; label: string; recipientName: string; phone: string; line1: string; line2: string;
  locality: string; city: string; district: string; state: string; pincode: string; isDefault: boolean;
}

interface CartLine {
  productId: string; name: string; quantity: number; purchaseMode: string; units: number; unitsPerLot: number;
  lotPricePaise: number; lineTotalPaise: number; discountPaise: number;
}

interface Cart {
  lines: CartLine[];
  issues: string[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  itemCount: number;
  cartOfferName: string | null;
  minimumOrderPaise: number;
  meetsMinimumOrder: boolean;
}

/** A stable per-attempt key blocks accidental double submits (server-enforced). */
function newIdempotencyKey(): string {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/gu, '')
    : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return `co_${random}`.slice(0, 60);
}

export function CheckoutForm({ addresses, cart }: { addresses: Address[]; cart: Cart }) {
  const router = useRouter();
  const defaultAddress = addresses.find((address) => address.isDefault) ?? addresses[0];
  const [addressId, setAddressId] = useState(defaultAddress?.id ?? '');
  const [note, setNote] = useState('');
  const [key] = useState(newIdempotencyKey);
  const [error, setError] = useState('');
  const [serviceable, setServiceable] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const [pending, setPending] = useState(false);

  const selected = addresses.find((address) => address.id === addressId);
  const blocked = cart.issues.length > 0 || !cart.meetsMinimumOrder || serviceable === false || !addressId;
  const shortfall = useMemo(() => Math.max(0, cart.minimumOrderPaise - cart.totalPaise), [cart.minimumOrderPaise, cart.totalPaise]);

  async function verifyAddress(nextId: string) {
    setAddressId(nextId);
    setError('');
    setServiceable(null);
    if (!nextId) return;
    setChecking(true);
    try {
      const response = await fetch('/api/customer/checkout/validate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ addressId: nextId }),
      });
      const result = await response.json() as { serviceable?: boolean; error?: string };
      if (!response.ok) {
        setError(result.error ?? 'Could not verify this address.');
        setServiceable(false);
        return;
      }
      setServiceable(!!result.serviceable);
    } catch {
      setError('Could not verify this address. Please try again.');
      setServiceable(false);
    } finally {
      setChecking(false);
    }
  }

  async function placeOrder(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (!addressId) { setError('Choose a delivery address.'); return; }
    if (serviceable === false) { setError('This address is outside our delivery area.'); return; }
    setPending(true);
    try {
      const response = await fetch('/api/customer/checkout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ addressId, idempotencyKey: key, note }),
      });
      const result = await response.json() as { orderId?: string; orderNumber?: string; error?: string; fields?: Record<string, string>; duplicate?: boolean };
      if (!response.ok || !result.orderId) {
        setError(result.error ?? result.fields?.cart ?? 'Could not place the order.');
        return;
      }
      router.replace(`/checkout/success?order=${encodeURIComponent(result.orderId)}&number=${encodeURIComponent(result.orderNumber ?? '')}`);
    } catch {
      setError('Network problem — the order was not confirmed. Please retry; a duplicate order will not be created.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={placeOrder} style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', alignItems: 'start' }}>
      <div className="stack-3">
        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>1. Delivery address</h2>
          <div className="stack-2" style={{ marginTop: 12 }}>
            {addresses.map((address) => (
              <label
                key={address.id}
                style={{
                  display: 'flex', gap: 10, padding: '11px 13px', cursor: 'pointer', borderRadius: 10,
                  border: `1.5px solid ${address.id === addressId ? 'var(--orange)' : 'var(--line)'}`,
                  background: address.id === addressId ? 'var(--orange-soft)' : '#fff',
                }}
              >
                <input
                  type="radio"
                  name="address"
                  value={address.id}
                  checked={address.id === addressId}
                  onChange={() => void verifyAddress(address.id)}
                  style={{ marginTop: 3, accentColor: 'var(--orange)' }}
                />
                <span style={{ display: 'grid', gap: 2, fontSize: 12.5, color: '#475569', lineHeight: 1.55 }}>
                  <strong style={{ fontSize: 13, color: 'var(--navy)' }}>
                    {address.recipientName} {address.isDefault ? <span className="tag tag-green" style={{ marginLeft: 4 }}>Default</span> : null}
                  </strong>
                  {address.line1}{address.line2 ? `, ${address.line2}` : ''}, {address.locality}, {address.district} — {address.pincode}
                  <span style={{ color: 'var(--muted)' }}>Phone {address.phone}</span>
                </span>
              </label>
            ))}
            <Link href="/account/addresses" className="btn btn-light btn-sm" style={{ justifySelf: 'start' }}>
              <Icon name="plus" size={13} /> Add another address
            </Link>
          </div>

          <div aria-live="polite" style={{ marginTop: 10 }}>
            {checking ? <p className="hint" style={{ margin: 0 }}>Checking delivery eligibility…</p> : null}
            {serviceable === true ? (
              <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>This pincode is a serviceable Gaya delivery area.</span></p>
            ) : null}
            {serviceable === false ? (
              <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>We do not deliver to this pincode. Choose another saved address.</span></p>
            ) : null}
          </div>
        </section>

        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>2. Payment method</h2>
          <div style={{ marginTop: 12, display: 'flex', gap: 10, alignItems: 'flex-start', padding: '12px 14px', border: '1.5px solid var(--orange)', borderRadius: 10, background: 'var(--orange-soft)' }}>
            <input type="radio" checked readOnly aria-label="Cash on delivery" style={{ marginTop: 3, accentColor: 'var(--orange)' }} />
            <span style={{ display: 'grid', gap: 2 }}>
              <strong style={{ fontSize: 13, color: 'var(--navy)' }}>Cash on delivery</strong>
              <span style={{ fontSize: 12, color: 'var(--muted)' }}>Pay the delivery partner when your goods arrive. No online payment is used.</span>
            </span>
          </div>
        </section>

        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>3. Order note (optional)</h2>
          <div className="field" style={{ marginTop: 10 }}>
            <label htmlFor="note" className="sr-only">Order note</label>
            <textarea
              id="note"
              className="textarea"
              rows={2}
              maxLength={300}
              placeholder="Delivery instructions for our team"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <span className="hint">{note.length}/300 characters</span>
          </div>
        </section>
      </div>

      <aside className="card card-pad" style={{ position: 'sticky', top: 96 }}>
        <h2 style={{ margin: 0, font: '600 17px var(--font-display)', color: 'var(--navy)' }}>Order summary</h2>
        <ul style={{ listStyle: 'none', margin: '12px 0 0', padding: 0, display: 'grid', gap: 9 }}>
          {cart.lines.map((line) => (
            <li key={`${line.productId}-${line.purchaseMode}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 12.5 }}>
              <span style={{ color: '#334155' }}>
                {line.name}
                <span style={{ display: 'block', color: 'var(--muted)', fontSize: 11 }}>
                  {line.quantity} {line.purchaseMode}{line.quantity > 1 ? 's' : ''} × {money(line.lotPricePaise)}
                  {line.unitsPerLot > 1 ? ` (${line.units} pcs)` : ''}
                </span>
              </span>
              <strong style={{ whiteSpace: 'nowrap', color: 'var(--navy)' }}>{money(line.lineTotalPaise)}</strong>
            </li>
          ))}
        </ul>

        <dl style={{ margin: '14px 0 0', display: 'grid', gap: 8, fontSize: 13, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><dt style={{ color: '#334155' }}>Subtotal</dt><dd style={{ margin: 0 }}>{money(cart.subtotalPaise)}</dd></div>
          {cart.discountPaise > 0 ? (
            <div style={{ display: 'flex', justifyContent: 'space-between' }}><dt style={{ color: 'var(--success)' }}>Discount{cart.cartOfferName ? ` — ${cart.cartOfferName}` : ''}</dt><dd style={{ margin: 0, color: 'var(--success)' }}>− {money(cart.discountPaise)}</dd></div>
          ) : null}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><dt style={{ color: '#334155' }}>Delivery</dt><dd style={{ margin: 0, color: 'var(--muted)' }}>As per area at confirmation</dd></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--line)', paddingTop: 10, fontWeight: 700, fontSize: 16 }}>
            <dt>Total payable</dt><dd style={{ margin: 0 }}>{money(cart.totalPaise)}</dd>
          </div>
        </dl>

        <div style={{ margin: '14px 0 0', display: 'grid', gap: 8 }} aria-live="polite">
          {cart.issues.length > 0 ? (
            <div className="alert alert-warning" style={{ margin: 0, display: 'grid', gap: 4 }}>
              <strong style={{ fontSize: 12.5 }}>Resolve these before ordering</strong>
              {cart.issues.map((issue) => <span key={issue} style={{ fontSize: 12.5 }}>• {issue}</span>)}
            </div>
          ) : null}
          {!cart.meetsMinimumOrder ? (
            <p className="alert alert-warning" style={{ margin: 0 }}>
              <Icon name="info" size={15} />
              <span>Minimum order for this area is {money(cart.minimumOrderPaise)}. Add {money(shortfall)} more to continue.</span>
            </p>
          ) : null}
          {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        </div>

        <button type="submit" className="btn btn-primary btn-lg btn-block" style={{ marginTop: 12 }} disabled={pending || blocked}>
          {pending ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={16} />}
          {pending ? 'Placing order…' : 'Confirm COD order'}
        </button>
        <p className="hint" style={{ marginTop: 8, textAlign: 'center' }}>
          Totals are recomputed and stock is re-verified on our servers before the order is created.
        </p>
      </aside>
    </form>
  );
}
