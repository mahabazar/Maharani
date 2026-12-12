'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';
import type { AdminSettings } from './page';

const FALLBACK: AdminSettings = {
  business: { name: 'Maharani Mart', tagline: '', phone: '', email: '', address: '', supportHours: '', gstin: '' },
  delivery: { freeAbovePaise: 0, defaultFeePaise: 0, minimumOrderPaise: 0 },
  orders: { allowCustomerCancel: true, pendingReminder: '' },
};

export function SettingsForm({ initial }: { initial: AdminSettings | null }) {
  const router = useRouter();
  const [business, setBusiness] = useState((initial ?? FALLBACK).business);
  const [delivery, setDelivery] = useState({
    freeAboveRupees: String(((initial ?? FALLBACK).delivery.freeAbovePaise) / 100),
    defaultFeeRupees: String(((initial ?? FALLBACK).delivery.defaultFeePaise) / 100),
    minimumOrderRupees: String(((initial ?? FALLBACK).delivery.minimumOrderPaise) / 100),
  });
  const [orders, setOrders] = useState((initial ?? FALLBACK).orders);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState<string | null>(null);

  async function save(key: 'business' | 'delivery' | 'orders', value: unknown, label: string) {
    setPending(key);
    setError('');
    setMessage('');
    setFields({});
    try {
      const response = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ key, value }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setFields(result.fields ?? {}); setError(result.error ?? 'Could not save settings.'); return; }
      setMessage(`${label} saved. Changes are live on the storefront.`);
      router.refresh();
    } catch { setError('Network problem — please try again.'); }
    finally { setPending(null); }
  }

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Configuration</p>
      <h1 className="admin-h1">Settings</h1>
      <p className="admin-sub">Business details and delivery defaults used across the storefront and invoices.</p>

      <div aria-live="polite" style={{ marginBottom: 12 }}>
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
      </div>

      <div style={{ display: 'grid', gap: 16, maxWidth: 760 }}>
        <form
          className="card card-pad"
          onSubmit={(event) => { event.preventDefault(); void save('business', business, 'Business details'); }}
          style={{ display: 'grid', gap: 12 }}
        >
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Business details</h2>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="bizName">Business name <span aria-hidden="true">*</span></label>
              <input id="bizName" className="input" value={business.name} onChange={(event) => setBusiness({ ...business, name: event.target.value })} aria-invalid={!!fields.name} maxLength={120} />
              {fields.name ? <span className="error-text">{fields.name}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="bizTagline">Tagline</label>
              <input id="bizTagline" className="input" value={business.tagline} onChange={(event) => setBusiness({ ...business, tagline: event.target.value })} maxLength={160} />
            </div>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="bizPhone">Phone</label>
              <input id="bizPhone" className="input" value={business.phone} onChange={(event) => setBusiness({ ...business, phone: event.target.value })} maxLength={20} inputMode="tel" />
              {fields.phone ? <span className="error-text">{fields.phone}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="bizEmail">Email</label>
              <input id="bizEmail" className="input" value={business.email} onChange={(event) => setBusiness({ ...business, email: event.target.value })} maxLength={160} type="email" />
              {fields.email ? <span className="error-text">{fields.email}</span> : null}
            </div>
          </div>
          <div className="field">
            <label htmlFor="bizAddress">Address</label>
            <textarea id="bizAddress" className="textarea" rows={2} value={business.address} onChange={(event) => setBusiness({ ...business, address: event.target.value })} maxLength={300} />
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="bizHours">Support hours</label>
              <input id="bizHours" className="input" value={business.supportHours} onChange={(event) => setBusiness({ ...business, supportHours: event.target.value })} placeholder="8 am – 8 pm, Mon–Sat" maxLength={120} />
            </div>
            <div className="field">
              <label htmlFor="bizGstin">GSTIN</label>
              <input id="bizGstin" className="input" value={business.gstin} onChange={(event) => setBusiness({ ...business, gstin: event.target.value.toUpperCase() })} maxLength={20} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending !== null} style={{ justifySelf: 'start' }}>
            {pending === 'business' ? 'Saving…' : 'Save business details'}
          </button>
        </form>

        <form
          className="card card-pad"
          onSubmit={(event) => {
            event.preventDefault();
            void save('delivery', {
              freeAbovePaise: Math.round(Number(delivery.freeAboveRupees) * 100) || 0,
              defaultFeePaise: Math.round(Number(delivery.defaultFeeRupees) * 100) || 0,
              minimumOrderPaise: Math.round(Number(delivery.minimumOrderRupees) * 100) || 0,
            }, 'Delivery defaults');
          }}
          style={{ display: 'grid', gap: 12 }}
        >
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Delivery defaults</h2>
          <p className="hint" style={{ margin: 0 }}>These apply where a pincode does not set its own fee or minimum order.</p>
          <div className="field-row cols-3">
            <div className="field">
              <label htmlFor="freeAbove">Free delivery above (₹)</label>
              <input id="freeAbove" className="input" inputMode="decimal" value={delivery.freeAboveRupees} onChange={(event) => setDelivery({ ...delivery, freeAboveRupees: event.target.value })} />
              <span className="hint">0 disables free delivery.</span>
            </div>
            <div className="field">
              <label htmlFor="defaultFee">Default fee (₹)</label>
              <input id="defaultFee" className="input" inputMode="decimal" value={delivery.defaultFeeRupees} onChange={(event) => setDelivery({ ...delivery, defaultFeeRupees: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="minOrder">Minimum order (₹)</label>
              <input id="minOrder" className="input" inputMode="decimal" value={delivery.minimumOrderRupees} onChange={(event) => setDelivery({ ...delivery, minimumOrderRupees: event.target.value })} />
            </div>
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending !== null} style={{ justifySelf: 'start' }}>
            {pending === 'delivery' ? 'Saving…' : 'Save delivery defaults'}
          </button>
        </form>

        <form
          className="card card-pad"
          onSubmit={(event) => { event.preventDefault(); void save('orders', orders, 'Order settings'); }}
          style={{ display: 'grid', gap: 12 }}
        >
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Order settings</h2>
          <label className="checkbox">
            <input type="checkbox" checked={orders.allowCustomerCancel} onChange={(event) => setOrders({ ...orders, allowCustomerCancel: event.target.checked })} />
            Allow customers to cancel pending orders from their account
          </label>
          <div className="field">
            <label htmlFor="reminder">Pending order reminder</label>
            <input id="reminder" className="input" value={orders.pendingReminder} onChange={(event) => setOrders({ ...orders, pendingReminder: event.target.value })} maxLength={200} placeholder="We confirm every order by phone before dispatch." />
          </div>
          <button type="submit" className="btn btn-primary" disabled={pending !== null} style={{ justifySelf: 'start' }}>
            {pending === 'orders' ? 'Saving…' : 'Save order settings'}
          </button>
        </form>
      </div>
    </div>
  );
}
