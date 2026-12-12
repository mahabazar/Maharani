'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';
import { money, date } from '../../../lib/format';

interface PincodeRow { pincode: string; area_name: string; active: number; delivery_fee_paise: number; minimum_order_paise: number; updated_at: number }

const empty = { pincode: '', areaName: '', active: true, deliveryFeeRupees: '0', minimumOrderRupees: '0' };

export function PincodeManager({ initial }: { initial: PincodeRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState(empty);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  async function reload() {
    const response = await fetch('/api/admin/pincodes', { credentials: 'same-origin', cache: 'no-store' });
    if (response.ok) setRows((await response.json() as { items: PincodeRow[] }).items);
    router.refresh();
  }

  async function save(next: { pincode: string; areaName: string; active: boolean; deliveryFeeRupees?: string; minimumOrderRupees?: string }) {
    setError(''); setMessage(''); setErrors({}); setPending(true);
    try {
      const response = await fetch('/api/admin/pincodes', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          pincode: next.pincode,
          areaName: next.areaName,
          active: next.active,
          deliveryFeePaise: Math.round(Number(next.deliveryFeeRupees ?? '0') * 100) || 0,
          minimumOrderPaise: Math.round(Number(next.minimumOrderRupees ?? '0') * 100) || 0,
        }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setErrors(result.fields ?? {}); setError(result.error ?? 'Could not save the pincode.'); return false; }
      setMessage(`Pincode ${next.pincode} saved.`);
      await reload();
      return true;
    } catch { setError('Network problem — please try again.'); return false; }
    finally { setPending(false); }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!/^[1-9][0-9]{5}$/u.test(form.pincode)) { setErrors({ pincode: 'Enter a valid 6-digit pincode.' }); return; }
    if (form.areaName.trim().length < 2) { setErrors({ areaName: 'Enter the area name.' }); return; }
    const saved = await save(form);
    if (saved) setForm(empty);
  }

  async function remove(pincode: string) {
    if (!window.confirm(`Remove pincode ${pincode}? Customers with this pincode will no longer be able to order.`)) return;
    setError(''); setMessage('');
    try {
      const response = await fetch(`/api/admin/pincodes/${pincode}`, { method: 'DELETE', credentials: 'same-origin' });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'Could not remove the pincode.');
      }
      setMessage(`Pincode ${pincode} removed.`);
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not remove the pincode.'); }
  }

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Sales</p>
      <h1 className="admin-h1">Delivery pincodes</h1>
      <p className="admin-sub">
        Only active pincodes can be used at checkout. Delivery is limited to Gaya, Bihar — do not add pincodes outside Gaya.
      </p>

      <div aria-live="polite" style={{ marginBottom: 12 }}>
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
        <form onSubmit={submit} className="card card-pad" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Add or update a pincode</h2>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="pincode">Pincode <span aria-hidden="true">*</span></label>
              <input id="pincode" className="input" inputMode="numeric" value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value.replace(/\D/gu, '').slice(0, 6) })} aria-invalid={!!errors.pincode} />
              {errors.pincode ? <span className="error-text">{errors.pincode}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="areaName">Area name <span aria-hidden="true">*</span></label>
              <input id="areaName" className="input" value={form.areaName} onChange={(event) => setForm({ ...form, areaName: event.target.value })} aria-invalid={!!errors.areaName} maxLength={80} />
              {errors.areaName ? <span className="error-text">{errors.areaName}</span> : null}
            </div>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="deliveryFee">Delivery fee (₹)</label>
              <input id="deliveryFee" className="input" inputMode="decimal" value={form.deliveryFeeRupees} onChange={(event) => setForm({ ...form, deliveryFeeRupees: event.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="minOrder">Minimum order (₹)</label>
              <input id="minOrder" className="input" inputMode="decimal" value={form.minimumOrderRupees} onChange={(event) => setForm({ ...form, minimumOrderRupees: event.target.value })} />
            </div>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
            Accept orders for this pincode
          </label>
          <button type="submit" className="btn btn-primary" disabled={pending} style={{ justifySelf: 'start' }}>
            {pending ? 'Saving…' : 'Save pincode'}
          </button>
        </form>

        <section>
          <h2 style={{ margin: '0 0 10px', font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Serviceable pincodes ({rows.length})</h2>
          {rows.length === 0 ? (
            <div className="empty-state" style={{ padding: '30px 18px' }}>
              <span className="empty-icon"><Icon name="truck" size={19} /></span>
              <h3>No delivery pincodes configured</h3>
              <p>Customers cannot complete an order until at least one pincode is active.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Pincode</th><th>Area</th><th>Fee</th><th>Min order</th><th>Active</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.pincode}>
                      <td style={{ fontWeight: 600 }}>{row.pincode}</td>
                      <td style={{ fontSize: 12.5 }}>{row.area_name}<span style={{ display: 'block', fontSize: 10.5, color: 'var(--muted)' }}>Updated {date(row.updated_at)}</span></td>
                      <td>{row.delivery_fee_paise ? money(row.delivery_fee_paise) : 'Free'}</td>
                      <td>{row.minimum_order_paise ? money(row.minimum_order_paise) : '—'}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => void save({ pincode: row.pincode, areaName: row.area_name, active: row.active !== 1, deliveryFeeRupees: String(row.delivery_fee_paise / 100), minimumOrderRupees: String(row.minimum_order_paise / 100) })}
                          aria-label={row.active ? `Disable ${row.pincode}` : `Enable ${row.pincode}`}
                        >
                          <span className={`status-pill ${row.active ? 'status-delivered' : 'status-cancelled'}`}>{row.active ? 'Active' : 'Paused'}</span>
                        </button>
                      </td>
                      <td><button type="button" className="btn btn-sm btn-ghost" onClick={() => void remove(row.pincode)} aria-label={`Remove ${row.pincode}`}><Icon name="trash" size={13} /></button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
