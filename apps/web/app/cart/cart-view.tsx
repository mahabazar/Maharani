'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/icon';
import { QuantityStepper } from '../../components/add-to-cart';
import { money } from '../../lib/format';
import { guestCartStore, type GuestLine } from '../../lib/guest-cart';

interface ServerLine {
  productId: string;
  name: string;
  slug: string;
  sku: string;
  purchaseMode: 'piece' | 'box' | 'carton';
  quantity: number;
  units: number;
  unitsPerLot: number;
  lotPricePaise: number;
  grossPaise: number;
  discountPaise: number;
  lineTotalPaise: number;
  minimumQuantity: number;
  stockQuantity: number;
  imageKey: string | null;
  appliedOfferName: string | null;
  card?: { image: { objectKey: string } | null; unitLabel: string };
}

interface ServerCart {
  lines: ServerLine[];
  issues: string[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  itemCount: number;
  cartOfferName: string | null;
  minimumOrderPaise: number;
  meetsMinimumOrder: boolean;
}

interface GuestResolvedLine {
  productId: string;
  name: string;
  slug: string;
  purchaseMode: GuestLine['purchaseMode'];
  quantity: number;
  unitsPerLot: number;
  pricePaise: number;
  imageKey: string | null;
  unitLabel: string;
  minimumQuantity: number;
  stockQuantity: number;
  available: boolean;
}

const MODE_LABEL: Record<string, string> = { piece: 'pieces', box: 'boxes', carton: 'cartons' };

export function CartView({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const [serverCart, setServerCart] = useState<ServerCart | null>(null);
  const [guestLines, setGuestLines] = useState<GuestResolvedLine[]>([]);
  const [loading, setLoading] = useState(signedIn);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadServerCart = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/customer/cart', { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load your cart.');
      setServerCart(await response.json() as ServerCart);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load your cart.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadGuestCart = useCallback(async () => {
    setLoading(true);
    setError('');
    const lines = guestCartStore.read();
    if (lines.length === 0) {
      setGuestLines([]);
      setLoading(false);
      return;
    }
    try {
      // Resolve display data (name, image, price) from the public catalogue.
      const resolved = await Promise.all(lines.map(async (line) => {
        const response = await fetch(`/api/products/by-id/${encodeURIComponent(line.productId)}`, { cache: 'no-store' });
        if (!response.ok) return null;
        const product = await response.json() as {
          id: string; name: string; slug: string; unitLabel: string; piecePricePaise: number;
          boxPricePaise: number | null; boxUnits: number | null; cartonPricePaise: number | null; cartonUnits: number | null;
          minimumQuantity: number; stockQuantity: number; image: { objectKey: string } | null;
        };
        const pricePaise = line.purchaseMode === 'carton'
          ? product.cartonPricePaise ?? product.piecePricePaise
          : line.purchaseMode === 'box' ? product.boxPricePaise ?? product.piecePricePaise : product.piecePricePaise;
        const unitsPerLot = line.purchaseMode === 'carton' ? product.cartonUnits ?? 1 : line.purchaseMode === 'box' ? product.boxUnits ?? 1 : 1;
        return {
          productId: product.id,
          name: product.name,
          slug: product.slug,
          purchaseMode: line.purchaseMode,
          quantity: line.quantity,
          unitsPerLot,
          pricePaise,
          imageKey: product.image?.objectKey ?? null,
          unitLabel: product.unitLabel,
          minimumQuantity: product.minimumQuantity,
          stockQuantity: product.stockQuantity,
          available: unitsPerLot * line.quantity <= product.stockQuantity && unitsPerLot * line.quantity >= product.minimumQuantity,
        } satisfies GuestResolvedLine;
      }));
      setGuestLines(resolved.filter((line): line is GuestResolvedLine => line !== null));
    } catch {
      setError('Could not load your saved cart items.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Deferred to a macrotask so the first state update lands outside the
    // effect body (avoids a cascading render on mount).
    const timer = setTimeout(() => {
      if (signedIn) void loadServerCart();
      else void loadGuestCart();
    }, 0);
    return () => clearTimeout(timer);
  }, [signedIn, loadServerCart, loadGuestCart]);

  async function updateServerLine(productId: string, quantity: number) {
    setBusy(productId);
    setError('');
    try {
      const response = await fetch('/api/customer/cart/items', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ productId, quantity }),
      });
      const result = await response.json() as ServerCart & { error?: string; fields?: Record<string, string> };
      if (!response.ok) {
        setError(result.fields?.quantity ?? result.error ?? 'Could not update this item.');
        return;
      }
      setServerCart(result);
      router.refresh();
    } catch {
      setError('Network problem — please try again.');
    } finally {
      setBusy(null);
    }
  }

  async function removeServerLine(productId: string) {
    setBusy(productId);
    setError('');
    try {
      const response = await fetch(`/api/customer/cart/items?productId=${encodeURIComponent(productId)}`, {
        method: 'DELETE', credentials: 'same-origin',
      });
      if (response.ok) {
        setServerCart(await response.json() as ServerCart);
        router.refresh();
      }
    } catch {
      setError('Could not remove this item. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  function updateGuestLine(productId: string, quantity: number) {
    guestCartStore.update(productId, quantity);
    setGuestLines((lines) => lines.map((line) => (line.productId === productId ? { ...line, quantity } : line)).filter((line) => line.quantity > 0));
  }

  function removeGuestLine(productId: string) {
    guestCartStore.remove(productId);
    setGuestLines((lines) => lines.filter((line) => line.productId !== productId));
  }

  const guestTotals = useMemo(() => {
    const subtotal = guestLines.reduce((sum, line) => sum + line.pricePaise * line.quantity, 0);
    return { subtotal, items: guestLines.reduce((sum, line) => sum + line.quantity, 0), invalid: guestLines.filter((line) => !line.available).length };
  }, [guestLines]);

  if (loading) {
    return (
      <div className="stack-3" aria-busy="true">
        {[0, 1].map((row) => (
          <div key={row} className="card" style={{ padding: 16, display: 'flex', gap: 14 }}>
            <div className="skeleton" style={{ width: 76, height: 76, flex: '0 0 auto' }} />
            <div style={{ flex: 1 }}>
              <div className="skeleton" style={{ height: 12, width: '55%', marginBottom: 8 }} />
              <div className="skeleton" style={{ height: 12, width: '30%' }} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  const isEmpty = signedIn ? (serverCart?.lines.length ?? 0) === 0 : guestLines.length === 0;

  if (isEmpty) {
    return (
      <div className="empty-state" style={{ padding: '52px 24px' }}>
        <span className="empty-icon"><Icon name="cart" size={22} /></span>
        <h3>Your cart is empty</h3>
        <p>Add wholesale products to your cart and they will appear here with piece, box and peti pricing.</p>
        <Link href="/products" className="btn btn-primary btn-sm">Start shopping</Link>
      </div>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', alignItems: 'start' }}>
      <div className="stack-3">
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}

        {signedIn && serverCart?.issues.length ? (
          <div className="alert alert-warning" style={{ margin: 0, display: 'grid', gap: 4 }}>
            <strong style={{ fontSize: 12.5 }}>Please review your cart</strong>
            {serverCart.issues.map((issue) => <span key={issue} style={{ fontSize: 12.5 }}>• {issue}</span>)}
          </div>
        ) : null}

        {signedIn ? (
          serverCart?.lines.map((line) => (
            <article key={line.productId} className="card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <Link href={`/products/${line.slug}`} style={{ flex: '0 0 auto', width: 76, height: 76, borderRadius: 10, overflow: 'hidden', background: '#f8f7f5', display: 'grid', placeItems: 'center' }}>
                {line.imageKey ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={line.imageKey} alt={line.name} width={76} height={76} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : <Icon name="package" size={24} />}
              </Link>
              <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 6 }}>
                <Link href={`/products/${line.slug}`} style={{ fontSize: 14, fontWeight: 600, color: 'var(--navy)' }}>{line.name}</Link>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {money(line.lotPricePaise)} per {line.purchaseMode} · {line.unitsPerLot} {line.card?.unitLabel ?? 'piece'}{line.unitsPerLot > 1 ? 's' : ''} each · total {line.units} pcs
                </span>
                <span className="tag tag-grey" style={{ justifySelf: 'start' }}>Min {line.minimumQuantity} pcs</span>
                {line.appliedOfferName ? <span className="tag tag-green" style={{ justifySelf: 'start' }}>{line.appliedOfferName}</span> : null}
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                  <QuantityStepper
                    value={line.quantity}
                    onChange={(next) => void updateServerLine(line.productId, next)}
                    disabled={busy === line.productId}
                    max={Math.max(1, Math.floor(line.stockQuantity / Math.max(1, line.unitsPerLot)))}
                  />
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => void removeServerLine(line.productId)} disabled={busy === line.productId}>
                    <Icon name="trash" size={14} /> Remove
                  </button>
                </div>
              </div>
              <div style={{ textAlign: 'right', flex: '0 0 auto' }}>
                <strong style={{ font: '600 15px/1.2 var(--font-display)', color: 'var(--navy)' }}>{money(line.lineTotalPaise)}</strong>
                {line.discountPaise > 0 ? (
                  <div style={{ fontSize: 11, color: 'var(--success)' }}>saved {money(line.discountPaise)}</div>
                ) : null}
              </div>
            </article>
          ))
        ) : (
          guestLines.map((line) => (
            <article key={line.productId} className="card" style={{ padding: 14, display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <Link href={`/products/${line.slug}`} style={{ flex: '0 0 auto', width: 76, height: 76, borderRadius: 10, overflow: 'hidden', background: '#f8f7f5', display: 'grid', placeItems: 'center' }}>
                {line.imageKey ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={line.imageKey} alt={line.name} width={76} height={76} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : <Icon name="package" size={24} />}
              </Link>
              <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 6 }}>
                <Link href={`/products/${line.slug}`} style={{ fontSize: 14, fontWeight: 600, color: 'var(--navy)' }}>{line.name}</Link>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {money(line.pricePaise)} per {line.purchaseMode} · {line.quantity} {MODE_LABEL[line.purchaseMode]} ({line.unitsPerLot * line.quantity} pcs)
                </span>
                {!line.available ? <span className="tag tag-red" style={{ justifySelf: 'start' }}>Review quantity — stock or minimum not met</span> : null}
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 2 }}>
                  <QuantityStepper value={line.quantity} onChange={(next) => updateGuestLine(line.productId, next)} max={Math.max(1, Math.floor(line.stockQuantity / Math.max(1, line.unitsPerLot)))} />
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => removeGuestLine(line.productId)}>
                    <Icon name="trash" size={14} /> Remove
                  </button>
                </div>
              </div>
              <strong style={{ font: '600 15px/1.2 var(--font-display)', color: 'var(--navy)', flex: '0 0 auto' }}>{money(line.pricePaise * line.quantity)}</strong>
            </article>
          ))
        )}
      </div>

      {/* summary */}
      <aside className="card card-pad" style={{ position: 'sticky', top: 96 }}>
        <h2 style={{ margin: 0, font: '600 17px var(--font-display)', color: 'var(--navy)' }}>Order summary</h2>

        {signedIn && serverCart ? (
          <dl style={{ margin: '14px 0 0', display: 'grid', gap: 9, fontSize: 13.5 }}>
            <Row label={`Subtotal (${serverCart.itemCount} items)`} value={money(serverCart.subtotalPaise)} />
            {serverCart.discountPaise > 0 ? <Row label={serverCart.cartOfferName ? `Discount — ${serverCart.cartOfferName}` : 'Discount'} value={`− ${money(serverCart.discountPaise)}`} accent /> : null}
            <Row label="Delivery" value="Calculated at checkout" muted />
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 15 }}>
              <dt>Payable</dt><dd style={{ margin: 0 }}>{money(serverCart.totalPaise)}</dd>
            </div>
          </dl>
        ) : (
          <dl style={{ margin: '14px 0 0', display: 'grid', gap: 9, fontSize: 13.5 }}>
            <Row label={`Subtotal (${guestTotals.items} items)`} value={money(guestTotals.subtotal)} />
            <Row label="Delivery" value="Calculated at checkout" muted />
            <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10, display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: 15 }}>
              <dt>Estimated</dt><dd style={{ margin: 0 }}>{money(guestTotals.subtotal)}</dd>
            </div>
          </dl>
        )}

        <div style={{ display: 'grid', gap: 8, marginTop: 16 }}>
          {signedIn ? (
            <>
              <Link href="/checkout" className="btn btn-primary btn-block btn-lg" aria-disabled={!serverCart?.lines.length || (serverCart?.issues.length ?? 0) > 0}>
                Proceed to checkout <Icon name="arrow-right" size={15} />
              </Link>
              {(serverCart?.issues.length ?? 0) > 0 ? (
                <p className="hint" style={{ margin: 0, color: 'var(--danger)' }}>Resolve the highlighted issues to continue.</p>
              ) : null}
            </>
          ) : (
            <>
              <Link href="/login?next=/checkout&reason=sign-in-to-order" className="btn btn-primary btn-block btn-lg">Sign in to checkout</Link>
              <Link href="/register" className="btn btn-light btn-block">Create a business account</Link>
              <p className="hint" style={{ margin: 0 }}>
                Your cart is saved on this device and will move to your account after sign-in.
              </p>
            </>
          )}
          <Link href="/products" className="btn btn-ghost btn-block">Continue shopping</Link>
        </div>

        <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--line)', display: 'grid', gap: 7 }}>
          <span style={{ display: 'flex', gap: 7, fontSize: 12, color: 'var(--muted)' }}><Icon name="rupee" size={14} /> Cash on delivery only</span>
          <span style={{ display: 'flex', gap: 7, fontSize: 12, color: 'var(--muted)' }}><Icon name="pin" size={14} /> Gaya, Bihar delivery pincodes only</span>
          <span style={{ display: 'flex', gap: 7, fontSize: 12, color: 'var(--muted)' }}><Icon name="shield" size={14} /> Prices verified on our servers</span>
        </div>
      </aside>
    </div>
  );
}

function Row({ label, value, accent, muted }: { label: string; value: string; accent?: boolean; muted?: boolean }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
      <dt style={{ color: muted ? 'var(--muted)' : '#334155' }}>{label}</dt>
      <dd style={{ margin: 0, fontWeight: accent ? 600 : 500, color: accent ? 'var(--success)' : muted ? 'var(--muted)' : 'var(--navy)' }}>{value}</dd>
    </div>
  );
}
