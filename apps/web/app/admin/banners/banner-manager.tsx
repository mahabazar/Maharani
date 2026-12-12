'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';
import { date } from '../../../lib/format';

interface BannerRow {
  id: string; title: string; object_key: string; destination_path: string | null;
  active: number; starts_at: number | null; ends_at: number | null; sort_order: number; updated_at: number;
}

function toInput(seconds: number | null): string {
  if (!seconds) return '';
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}
function toSeconds(value: string): number | null {
  if (!value) return null;
  const parsed = Date.parse(`${value}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
}

const empty = { title: '', destinationPath: '', objectKey: '', active: false, startsAt: '', endsAt: '', sortOrder: 0 };

export function BannerManager({ initial }: { initial: BannerRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  // Captured once per mount so schedule badges stay stable across re-renders.
  const [mountedAt] = useState(() => Math.floor(Date.now() / 1000));

  async function reload() {
    const response = await fetch('/api/admin/banners', { credentials: 'same-origin', cache: 'no-store' });
    if (response.ok) setRows((await response.json() as { items: BannerRow[] }).items);
    router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(''); setMessage(''); setErrors({});
    setPending(true);
    try {
      const response = await fetch(editing ? `/api/admin/banners/${editing}` : '/api/admin/banners', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: form.title.trim(),
          destinationPath: form.destinationPath.trim(),
          objectKey: form.objectKey.trim() || undefined,
          active: form.active,
          startsAt: toSeconds(form.startsAt),
          endsAt: toSeconds(form.endsAt),
          sortOrder: Number(form.sortOrder) || 0,
        }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setErrors(result.fields ?? {}); setError(result.error ?? 'Could not save the banner.'); return; }
      setMessage(editing ? 'Banner updated.' : 'Banner created.');
      setForm(empty); setEditing(null);
      await reload();
    } catch { setError('Network problem — please try again.'); }
    finally { setPending(false); }
  }

  async function remove(row: BannerRow) {
    if (!window.confirm(`Delete banner “${row.title}”?`)) return;
    setError(''); setMessage('');
    try {
      const response = await fetch(`/api/admin/banners/${row.id}`, { method: 'DELETE', credentials: 'same-origin' });
      if (!response.ok) { const result = await response.json() as { error?: string }; throw new Error(result.error ?? 'Could not delete the banner.'); }
      setMessage('Banner deleted.');
      await reload();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not delete the banner.'); }
  }

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Marketing</p>
      <h1 className="admin-h1">Promo banners</h1>
      <p className="admin-sub">
        Banners appear on the storefront homepage only while active and inside their schedule. Images are stored in R2 —
        enter the object key once the bucket is configured.
      </p>

      <div aria-live="polite" style={{ marginBottom: 12 }}>
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
        <form onSubmit={submit} className="card card-pad" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>{editing ? 'Edit banner' : 'New banner'}</h2>
          <div className="field">
            <label htmlFor="title">Title <span aria-hidden="true">*</span></label>
            <input id="title" className="input" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} aria-invalid={!!errors.title} maxLength={120} />
            {errors.title ? <span className="error-text">{errors.title}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="destination">Link (optional)</label>
            <input id="destination" className="input" value={form.destinationPath} onChange={(event) => setForm({ ...form, destinationPath: event.target.value })} placeholder="/products?sort=newest" maxLength={200} />
          </div>
          <div className="field">
            <label htmlFor="objectKey">Image object key</label>
            <input id="objectKey" className="input" value={form.objectKey} onChange={(event) => setForm({ ...form, objectKey: event.target.value })} placeholder="banners/diwali-2026.webp" maxLength={200} />
            <span className="hint">Leave blank to show a text-only promo card.</span>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="startsAt">Starts</label>
              <input id="startsAt" type="date" className="input" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} />
              {errors.startsAt ? <span className="error-text">{errors.startsAt}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="endsAt">Ends</label>
              <input id="endsAt" type="date" className="input" value={form.endsAt} onChange={(event) => setForm({ ...form, endsAt: event.target.value })} />
              {errors.endsAt ? <span className="error-text">{errors.endsAt}</span> : null}
            </div>
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="sortOrder">Sort order</label>
              <input id="sortOrder" className="input" inputMode="numeric" value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: Number(event.target.value) || 0 })} />
            </div>
            <label className="checkbox" style={{ alignSelf: 'end', paddingBottom: 10 }}>
              <input type="checkbox" checked={form.active} onChange={(event) => setForm({ ...form, active: event.target.checked })} />
              Active
            </label>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Saving…' : editing ? 'Save changes' : 'Create banner'}</button>
            {editing ? <button type="button" className="btn btn-light" onClick={() => { setEditing(null); setForm(empty); }}>Cancel</button> : null}
          </div>
        </form>

        <section>
          <h2 style={{ margin: '0 0 10px', font: '600 15px var(--font-display)', color: 'var(--navy)' }}>All banners</h2>
          {rows.length === 0 ? (
            <div className="empty-state" style={{ padding: '30px 18px' }}>
              <span className="empty-icon"><Icon name="banner" size={19} /></span>
              <h3>No banners yet</h3>
              <p>Add a promo banner to highlight offers on the homepage.</p>
            </div>
          ) : (
            <div className="stack-2">
              {rows.map((row) => {
                const nowSeconds = mountedAt;
                const scheduled = row.starts_at !== null && row.starts_at > nowSeconds;
                const expired = row.ends_at !== null && row.ends_at < nowSeconds;
                const state = row.active === 1 ? (expired ? 'Expired' : scheduled ? 'Scheduled' : 'Live') : 'Paused';
                return (
                  <div key={row.id} className="card" style={{ padding: 12 }}>
                    <div className="flex items-center justify-between" style={{ gap: 8 }}>
                      <strong style={{ color: 'var(--navy)', fontSize: 13.5 }}>{row.title}</strong>
                      <span className={`status-pill ${state === 'Live' ? 'status-delivered' : state === 'Paused' ? 'status-cancelled' : 'status-pending'}`}>{state}</span>
                    </div>
                    <p style={{ margin: '6px 0 0', fontSize: 11.5, color: 'var(--muted)' }}>
                      {row.object_key ? `Image: ${row.object_key}` : 'Text-only card'} · {row.destination_path || 'No link'}<br />
                      {toInput(row.starts_at) || 'any time'} → {toInput(row.ends_at) || 'no end'} · updated {date(row.updated_at)}
                    </p>
                    <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-light"
                        onClick={() => { setEditing(row.id); setForm({ title: row.title, destinationPath: row.destination_path ?? '', objectKey: row.object_key, active: row.active === 1, startsAt: toInput(row.starts_at), endsAt: toInput(row.ends_at), sortOrder: row.sort_order }); }}
                      >Edit</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => void remove(row)} aria-label={`Delete ${row.title}`}><Icon name="trash" size={13} /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
