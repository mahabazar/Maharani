'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Icon } from './icon';
import { money } from '../lib/format';
import { GUEST_CART_KEY, guestCartStore, type GuestLine } from '../lib/guest-cart';

export interface PurchaseOption {
  mode: 'piece' | 'box' | 'carton';
  label: string;
  sublabel: string;
  pricePaise: number;
  units: number;
}

/**
 * Add-to-cart control.
 *
 * The selected mode/quantity is a *request*: the Worker re-reads the product,
 * its stock, MOQ and current prices before writing to the cart. Guests keep a
 * local cart that is merged into the server cart after sign-in.
 */
export function AddToCart({
  productId,
  productName,
  stockQuantity,
  minimumQuantity,
  unitLabel,
  options,
}: {
  productId: string;
  productName: string;
  stockQuantity: number;
  minimumQuantity: number;
  unitLabel: string;
  options: PurchaseOption[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<PurchaseOption['mode']>(options[0]?.mode ?? 'piece');
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const option = options.find((entry) => entry.mode === mode) ?? options[0];
  const units = (option?.units ?? 1) * quantity;
  const minLots = option ? Math.max(1, Math.ceil(minimumQuantity / option.units)) : 1;
  const estimated = (option?.pricePaise ?? 0) * quantity;
  const stockLimited = units > stockQuantity;
  const moqBlocked = units < minimumQuantity;
  const outOfStock = stockQuantity <= 0;

  const disabled = pending || outOfStock || stockLimited || moqBlocked || !option;

  const suggestion = useMemo(() => {
    if (!option) return '';
    if (moqBlocked) return `Add at least ${minLots} ${option.label.toLowerCase()}${minLots > 1 ? 's' : ''} to meet the ${minimumQuantity}-${unitLabel} minimum.`;
    if (stockLimited) return `Only ${stockQuantity} ${unitLabel}s are available right now.`;
    return '';
  }, [moqBlocked, stockLimited, minLots, option, minimumQuantity, unitLabel, stockQuantity]);

  async function add() {
    setError('');
    setSuccess('');
    if (!option) return;
    setPending(true);
    const payload = { productId, purchaseMode: mode, purchaseModeLabel: option.label, quantity, unitPricePaise: option.pricePaise, unitsPerLot: option.units, productName };
    try {
      const response = await fetch('/api/customer/cart/items', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId, purchaseMode: mode, quantity }),
      });

      if (response.status === 401) {
        // Guest: keep a local cart and prompt for sign-in after adding.
        guestCartStore.add({ productId, quantity, purchaseMode: mode } satisfies GuestLine);
        setSuccess('Added to your cart. Sign in at checkout to place the order.');
        router.refresh();
        return;
      }

      const result = await response.json() as { error?: string; fields?: Record<string, string>; cartOfferName?: string };
      if (!response.ok) {
        setError(result.fields?.quantity ?? result.fields?.productId ?? result.error ?? 'Could not add this product to the cart.');
        return;
      }
      setSuccess(`${quantity} ${option.label.toLowerCase()}${quantity > 1 ? 's' : ''} of ${productName} added to your cart.`);
      void payload;
      router.refresh();
    } catch {
      setError('Network problem — please check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  if (outOfStock) {
    return (
      <div className="stack-3">
        <p className="alert alert-warning" style={{ margin: 0 }}>
          <Icon name="alert" size={16} />
          <span>This product is currently out of stock. Please check back later or browse similar products.</span>
        </p>
        <Link href="/products" className="btn btn-light btn-block">Browse other products</Link>
      </div>
    );
  }

  return (
    <div className="stack-3">
      {options.length > 1 ? (
        <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="label" style={{ marginBottom: 6 }}>Choose purchase option</legend>
          <div style={{ display: 'grid', gap: 6 }}>
            {options.map((entry) => (
              <label
                key={entry.mode}
                style={{
                  display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', cursor: 'pointer',
                  border: `1.5px solid ${entry.mode === mode ? 'var(--orange)' : 'var(--line)'}`,
                  background: entry.mode === mode ? 'var(--orange-soft)' : '#fff',
                  borderRadius: 9,
                }}
              >
                <input
                  type="radio"
                  name="purchase-mode"
                  value={entry.mode}
                  checked={entry.mode === mode}
                  onChange={() => { setMode(entry.mode); setQuantity(1); setError(''); setSuccess(''); }}
                  style={{ accentColor: 'var(--orange)' }}
                />
                <span style={{ display: 'grid', flex: 1 }}>
                  <strong style={{ fontSize: 13, color: 'var(--navy)' }}>{entry.label}</strong>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{entry.sublabel}</span>
                </span>
                <strong style={{ fontSize: 14, color: 'var(--navy)' }}>{money(entry.pricePaise)}</strong>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="field" style={{ flex: '0 0 auto' }}>
          <label htmlFor="quantity">Quantity ({option?.label.toLowerCase()})</label>
          <div style={{ display: 'flex', alignItems: 'center', gap: 0, border: '1.5px solid var(--line)', borderRadius: 9, overflow: 'hidden', height: 42 }}>
            <button type="button" className="qty-btn" onClick={() => setQuantity((value) => Math.max(1, value - 1))} aria-label="Decrease quantity" disabled={quantity <= 1}>
              <Icon name="minus" size={14} />
            </button>
            <input
              id="quantity"
              type="number"
              min={1}
              max={10_000}
              value={quantity}
              onChange={(event) => setQuantity(Math.max(1, Math.min(10_000, Number(event.target.value) || 1)))}
              style={{ width: 62, height: '100%', border: 0, textAlign: 'center', fontWeight: 600, background: 'transparent' }}
              inputMode="numeric"
            />
            <button type="button" className="qty-btn" onClick={() => setQuantity((value) => Math.min(10_000, value + 1))} aria-label="Increase quantity">
              <Icon name="plus" size={14} />
            </button>
          </div>
        </div>
        <div style={{ flex: '1 1 140px', minWidth: 130 }}>
          <span className="label">Estimated total</span>
          <p style={{ margin: '6px 0 0', font: '600 20px/1.1 var(--font-display)', color: 'var(--navy)' }}>{money(estimated)}</p>
          <span className="hint">{units} {unitLabel}{units === 1 ? '' : 's'} · final total verified at checkout</span>
        </div>
      </div>

      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={add} disabled={disabled} aria-busy={pending}>
        {pending ? <span className="spinner" aria-hidden="true" /> : <Icon name="cart" size={17} />}
        {pending ? 'Adding…' : 'Add to cart'}
      </button>

      <div aria-live="polite">
        {suggestion ? <p className="error-text" style={{ margin: 0 }}>{suggestion}</p> : null}
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {success ? (
          <p className="alert alert-success" style={{ margin: 0 }}>
            <Icon name="check-circle" size={15} />
            <span style={{ flex: 1 }}>{success}</span>
            <Link href="/cart" style={{ fontWeight: 700, textDecoration: 'underline' }}>View cart</Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Small quantity stepper reused by the cart page. */
export function QuantityStepper({
  value,
  onChange,
  disabled,
  max = 10_000,
}: {
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
  max?: number;
}) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' }}>
      <button type="button" className="qty-btn" onClick={() => onChange(Math.max(1, value - 1))} disabled={disabled || value <= 1} aria-label="Decrease quantity">
        <Icon name="minus" size={13} />
      </button>
      <span style={{ minWidth: 38, textAlign: 'center', fontSize: 13, fontWeight: 600 }}>{value}</span>
      <button type="button" className="qty-btn" onClick={() => onChange(Math.min(max, value + 1))} disabled={disabled || value >= max} aria-label="Increase quantity">
        <Icon name="plus" size={13} />
      </button>
    </div>
  );
}

export { GUEST_CART_KEY };
