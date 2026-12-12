'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';
import { money, date } from '../../../lib/format';

interface Option { id: string; name: string; sku?: string }
interface OfferRow {
  id: string; name: string; title: string; offer_type: 'percentage' | 'fixed'; value: number;
  apply_to: 'cart' | 'product' | 'brand' | 'category'; target_id: string | null;
  min_quantity: number; carton_only: number; priority: number; active: number;
  starts_at: number | null; ends_at: number | null; updated_at: number;
}

function toInput(seconds: number | null): string {
  return seconds ? new Date(seconds * 1000).toISOString().slice(0, 10) : '';
}
function toSeconds(value: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
}

const empty = {
  name: '', title: '', offerType: 'percentage' as 'percentage' | 'fixed', value: '5',
  applyTo: 'cart' as 'cart' | 'product' | 'brand' | 'category', targetId: '', minQuantity: 0,
  cartonOnly: false, priority: 0, active: false, startsAt: '', endsAt: '',
};

export function OfferManager({ initial, categories, brands, products }: { initial: OfferRow[]; categories: Option[]; brands: Option[]; products: Option[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  const targets = form.applyTo === 'category' ? categories : form.applyTo === 'brand' ? brands : form.applyTo === 'product' ? products : [];

  async function reload() {
    const response = await fetch('/api/admin/offers', { credentials: 'same-origin', cache: 'no-store' });
    if (response.ok) setRows((await response.json() as { items: OfferRow[] }).items);
    router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(''); setMessage(''); setErrors({});
    setPending(true);
    try {
      const response = await fetch(editing ? `/api/admin/offers/${editing}` : '/api/admin/offers', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: form.name.trim(),
          title: form.title.trim(),
          offerType: form.offerType,
          // Percentage offers are stored in basis points (100 = 1%); fixed offers in paise.
          value: form.offerType === 'percentage' ? Math.round(Number(form.value) * 100) : Math.round(Number(form.value) * 100),
          applyTo: form.applyTo,
          targetId: form.applyTo === 'cart' ? null : form.targetId || null,
          minQuantity: Number(form.minQuantity) || 0,
          cartonOnly: form.cartonOnly,
          priority: Number(form.priority) || 0,
          active: form.active,
          startsAt: toSeconds(form.startsAt),
          endsAt: toSeconds(form.endsAt),
        }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setErrors(result.fields ?? {}); setError(result.error ?? 'Could not save the offer.'); return; }
      setMessage(editing ? 'Offer updated.' : 'Offer created.');
      setForm(empty); setEditing(null);
      await reload();
    } catch { setError('Network problem — please try again.'); }
    finally { setPending(false); }
  }

  async function remove(row: OfferRow) {
    if (!window.confirm(`Delete offer “${row.name}”?`)) return;
    setError(''); setMessage('');
    try {
      const response = await fetch(`/api/admin/offers/${row.id}`, { method: 'DELETE', credentials: 'same-origin' });
      if (!response.ok) { const result = await response.json() as { error?: string }; throw new Error(result.error ?? 'Could not delete the offer.'); }
      setMessage('Offer deleted.');
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete the offer.'); }
  }

  function describe(row: OfferRow): string {
    const amount = row.offer_type === 'percentage'
      ? `${row.value / 100}% off`
      : row.apply_to === 'cart' ? `${money(row.value)} off the cart` : `${money(row.value)} per unit off`;
    const scope = row.apply_to === 'cart' ? 'entire cart'
      : `${row.apply_to} ${(row.apply_to === 'category' ? categories : row.apply_to === 'brand' ? brands : products).find((entry) => entry.id === row.target_id)?.name ?? ''}`;
    return `${amount} on ${scope}${row.min_quantity > 0 ? ` · min ${row.min_quantity} units` : ''}${row.carton_only === 1 ? ' · cartons only' : ''}`;
  }

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Marketing</p>
      <h1 className="admin-h1">Offers &amp; discounts</h1>
      <p className="admin-sub">
        Offers are applied on the server during pricing — the best eligible offer wins, and the discount is never trusted from the browser.
      </p>

      <div aria-live="polite" style={{ marginBottom: 12 }}>
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', alignItems: 'start' }}>
        <form onSubmit={submit} className="card card-pad" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>{editing ? 'Edit offer' : 'New offer'}</h2>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="offerName">Internal name <span aria-hidden="true">*</span></label>
              <input id="offerName" className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} aria-invalid={!!errors.name} maxLength={80} />
              {errors.name ? <span className="error-text">{errors.name}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="offerTitle">Shown to customers</label>
              <input id="offerTitle" className="input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} maxLength={120} placeholder="5% off on staples" />
            </div>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="offerType">Type</label>
              <select id="offerType" className="select" value={form.offerType} onChange={(event) => setForm({ ...form, offerType: event.target.value as 'percentage' | 'fixed' })}>
                <option value="percentage">Percentage</option>
                <option value="fixed">Fixed amount (₹)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="offerValue">{form.offerType === 'percentage' ? 'Discount (%)' : form.applyTo === 'cart' ? 'Discount on cart (₹)' : 'Discount per unit (₹)'}</label>
              <input id="offerValue" className="input" inputMode="decimal" value={form.value} onChange={(event) => setForm({ ...form, value: event.target.value })} aria-invalid={!!errors.value} />
              {errors.value ? <span className="error-text">{errors.value}</span> : null}
            </div>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="applyTo">Applies to</label>
              <select id="applyTo" className="select" value={form.applyTo} onChange={(event) => setForm({ ...form, applyTo: event.target.value as typeof form.applyTo, targetId: '' })}>
                <option value="cart">Entire cart</option>
                <option value="category">A category</option>
                <option value="brand">A brand</option>
                <option value="product">A product</option>
              </select>
            </div>
            {form.applyTo !== 'cart' ? (
              <div className="field">
                <label htmlFor="targetId">Target <span aria-hidden="true">*</span></label>
                <select id="targetId" className="select" value={form.targetId} onChange={(event) => setForm({ ...form, targetId: event.target.value })} aria-invalid={!!errors.targetId}>
                  <option value="">Select {form.applyTo}</option>
                  {targets.map((option) => <option key={option.id} value={option.id}>{option.name}{option.sku ? ` (${option.sku})` : ''}</option>)}
                </select>
                {errors.targetId ? <span className="error-text">{errors.targetId}</span> : null}
              </div>
            ) : null}
          </div>
          <div className="field-row cols-3">
            <div className="field">
              <label htmlFor="minQuantity">Min units</label>
              <input id="minQuantity" className="input" inputMode="numeric" value={form.minQuantity} onChange={(event) => setForm({ ...form, minQuantity: Number(event.target.value) || 0 })} />
            </div>
            <div className="field">
              <label htmlFor="priority">Priority</label>
              <input id="priority" className="input" inputMode="numeric" value={form.priority} onChange={(event) => setForm({ ...form, priority: Number(event.target.value) || 0 })} />
            </div>
            <label className="checkbox" style={{ alignSelf: 'end', paddingBottom: 10 }}>
              <input type="checkbox" checked={form.cartonOnly} onChange={(event) => setForm({ ...form, cartonOnly: event.target.checked })} />
              Cartons only
            </label>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="offerStart">Starts</label>
              <input id="offerStart" type="date" className="input" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="offerEnd">Ends</label>
              <input id="offerEnd" type="date" className="input" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} />
              {errors.endsAt ? <span className="error-text">{errors.endsAt}</span> : null}
            </div>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
            Active
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Saving…' : editing ? 'Save changes' : 'Create offer'}</button>
            {editing ? <button type="button" className="btn btn-light" onClick={() => { setEditing(null); setForm(empty); }}>Cancel</button> : null}
          </div>
        </form>

        <section>
          <h2 style={{ margin: '0 0 10px', font: '600 15px var(--font-display)', color: 'var(--navy)' }}>All offers</h2>
          {rows.length === 0 ? (
            <div className="empty-state" style={{ padding: '30px 18px' }}>
              <span className="empty-icon"><Icon name="percent" size={19} /></span>
              <h3>No offers yet</h3>
              <p>Customers pay list wholesale prices until an offer is active.</p>
            </div>
          ) : (
            <div className="stack-2">
              {rows.map((row) => (
                <div key={row.id} className="card" style={{ padding: 12 }}>
                  <div className="flex items-center justify-between" style={{ gap: 8 }}>
                    <strong style={{ color: 'var(--navy)', fontSize: 13.5 }}>{row.name}</strong>
                    <span className={`status-pill ${row.active === 1 ? 'status-delivered' : 'status-cancelled'}`}>{row.active === 1 ? 'Active' : 'Paused'}</span>
                  </div>
                  <p style={{ margin: '6px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>{describe(row)}</p>
                  <p style={{ margin: '2px 0 0', fontSize: 11, color: 'var(--muted)' }}>
                    {toInput(row.starts_at) || 'any time'} → {toInput(row.ends_at) || 'no end'} · priority {row.priority} · updated {date(row.updated_at)}
                  </p>
                  <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-light"
                      onClick={() => {
                        setEditing(row.id);
                        setForm({
                          name: row.name, title: row.title, offerType: row.offer_type,
                          value: String(row.value / 100),
                          applyTo: row.apply_to, targetId: row.target_id ?? '', minQuantity: row.min_quantity,
                          cartonOnly: row.carton_only === 1, priority: row.priority, active: row.active === 1,
                          startsAt: toInput(row.starts_at), endsAt: toInput(row.ends_at),
                        });
                      }}
                    >Edit</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => void remove(row)} aria-label={`Delete ${row.name}`}><Icon name="trash" size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
