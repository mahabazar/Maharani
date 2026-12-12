'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';

interface Address {
  id: string; label: string; recipientName: string; phone: string; line1: string; line2: string;
  locality: string; city: string; district: string; state: string; pincode: string; isDefault: boolean;
}

const emptyForm = { label: 'Shop', recipientName: '', phone: '', line1: '', line2: '', locality: '', pincode: '', isDefault: false };

export function AddressManager({ initialAddresses }: { initialAddresses: Address[] }) {
  const router = useRouter();
  const [addresses, setAddresses] = useState(initialAddresses);
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [showForm, setShowForm] = useState(initialAddresses.length === 0);

  async function reload() {
    const response = await fetch('/api/customer/addresses', { credentials: 'same-origin', cache: 'no-store' });
    if (response.ok) setAddresses((await response.json() as { items: Address[] }).items);
    router.refresh();
  }

  function startEdit(address: Address) {
    setEditingId(address.id);
    setForm({
      label: address.label, recipientName: address.recipientName, phone: address.phone,
      line1: address.line1, line2: address.line2, locality: address.locality,
      pincode: address.pincode, isDefault: address.isDefault,
    });
    setErrors({});
    setMessage('');
    setError('');
    setShowForm(true);
  }

  function reset() {
    setEditingId(null);
    setForm(emptyForm);
    setErrors({});
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    const nextErrors: Record<string, string> = {};
    if (form.recipientName.trim().length < 2) nextErrors.recipientName = 'Enter the recipient name.';
    if (!/^[0-9]{10}$/u.test(form.phone.trim())) nextErrors.phone = 'Enter a valid 10-digit mobile number.';
    if (form.line1.trim().length < 4) nextErrors.line1 = 'Enter the shop / building address.';
    if (form.locality.trim().length < 2) nextErrors.locality = 'Enter the locality.';
    if (!/^[1-9][0-9]{5}$/u.test(form.pincode.trim())) nextErrors.pincode = 'Enter a valid 6-digit pincode.';
    if (Object.keys(nextErrors).length > 0) { setErrors(nextErrors); return; }

    setPending(true);
    try {
      const response = await fetch(editingId ? `/api/customer/addresses/${editingId}` : '/api/customer/addresses', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...form, pincode: form.pincode.trim() }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) {
        setErrors(result.fields ?? {});
        setError(result.error ?? 'Could not save this address.');
        return;
      }
      setMessage(editingId ? 'Address updated.' : 'Address added.');
      reset();
      setShowForm(false);
      await reload();
    } catch {
      setError('Network problem — please try again.');
    } finally {
      setPending(false);
    }
  }

  async function remove(address: Address) {
    if (!window.confirm(`Remove the address “${address.label}”?`)) return;
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/customer/addresses/${address.id}`, { method: 'DELETE', credentials: 'same-origin' });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not remove this address.');
      setMessage(result.message ?? 'Address removed.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove this address.');
    }
  }

  return (
    <div className="stack-4">
      <header className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, font: '600 clamp(21px,2.6vw,27px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>Delivery addresses</h1>
          <p style={{ margin: '5px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
            Only pincodes we deliver to can be saved. You can keep up to 15 addresses.
          </p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setShowForm((value) => !value); reset(); }}>
          <Icon name={showForm ? 'close' : 'plus'} size={14} /> {showForm ? 'Close' : 'Add address'}
        </button>
      </header>

      <div aria-live="polite">
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
      </div>

      {showForm ? (
        <form onSubmit={submit} className="card card-pad" style={{ display: 'grid', gap: 14 }} noValidate>
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>{editingId ? 'Edit address' : 'Add a delivery address'}</h2>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="label">Address label</label>
              <input id="label" className="input" value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} maxLength={40} placeholder="Shop, Godown…" />
            </div>
            <div className="field">
              <label htmlFor="recipientName">Recipient name <span aria-hidden="true">*</span></label>
              <input id="recipientName" className="input" value={form.recipientName} onChange={(event) => setForm({ ...form, recipientName: event.target.value })} aria-invalid={!!errors.recipientName} required maxLength={80} />
              {errors.recipientName ? <span className="error-text">{errors.recipientName}</span> : null}
            </div>
          </div>
          <div className="field">
            <label htmlFor="phone">Contact mobile <span aria-hidden="true">*</span></label>
            <input id="phone" className="input" inputMode="numeric" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value.replace(/\D/gu, '').slice(0, 10) })} aria-invalid={!!errors.phone} required />
            {errors.phone ? <span className="error-text">{errors.phone}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="line1">Shop / building, street <span aria-hidden="true">*</span></label>
            <input id="line1" className="input" value={form.line1} onChange={(event) => setForm({ ...form, line1: event.target.value })} aria-invalid={!!errors.line1} required maxLength={160} />
            {errors.line1 ? <span className="error-text">{errors.line1}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="line2">Landmark (optional)</label>
            <input id="line2" className="input" value={form.line2} onChange={(event) => setForm({ ...form, line2: event.target.value })} maxLength={160} />
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="locality">Locality / area <span aria-hidden="true">*</span></label>
              <input id="locality" className="input" value={form.locality} onChange={(event) => setForm({ ...form, locality: event.target.value })} aria-invalid={!!errors.locality} required maxLength={80} />
              {errors.locality ? <span className="error-text">{errors.locality}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="pincode">Pincode <span aria-hidden="true">*</span></label>
              <input id="pincode" className="input" inputMode="numeric" value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value.replace(/\D/gu, '').slice(0, 6) })} aria-invalid={!!errors.pincode} required />
              {errors.pincode ? <span className="error-text">{errors.pincode}</span> : <span className="hint">Gaya delivery areas only.</span>}
            </div>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={form.isDefault} onChange={(event) => setForm({ ...form, isDefault: event.target.checked })} />
            Use this as my default delivery address
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? <span className="spinner" aria-hidden="true" /> : null}
              {pending ? 'Saving…' : editingId ? 'Save changes' : 'Add address'}
            </button>
            {editingId ? <button type="button" className="btn btn-light" onClick={reset}>Cancel</button> : null}
          </div>
        </form>
      ) : null}

      {addresses.length === 0 ? (
        <div className="empty-state" style={{ padding: '42px 24px' }}>
          <span className="empty-icon"><Icon name="address" size={22} /></span>
          <h3>No saved addresses</h3>
          <p>Add the shop address where you want your wholesale orders delivered.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))' }}>
          {addresses.map((address) => (
            <article key={address.id} className="card card-pad" style={{ display: 'grid', gap: 8 }}>
              <div className="flex items-center justify-between" style={{ gap: 8 }}>
                <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>{address.label || 'Address'}</strong>
                {address.isDefault ? <span className="tag tag-green">Default</span> : null}
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: '#475569', lineHeight: 1.65 }}>
                <strong style={{ color: 'var(--navy)' }}>{address.recipientName}</strong><br />
                {address.line1}{address.line2 ? `, ${address.line2}` : ''}<br />
                {address.locality}, {address.district} — {address.pincode}<br />
                Phone: {address.phone}
              </p>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm btn-light" onClick={() => startEdit(address)}><Icon name="edit" size={13} /> Edit</button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => void remove(address)}><Icon name="trash" size={13} /> Remove</button>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
