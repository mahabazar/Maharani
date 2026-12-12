'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';
import { StatusPill } from '../../../components/status-pill';

interface CategoryRow {
  id: string; parent_id: string | null; name: string; slug: string; description: string;
  status: string; sort_order: number; product_count: number;
}

const empty = { name: '', slug: '', description: '', parentId: '', status: 'active', sortOrder: 0 };

export function CategoryManager({ initial }: { initial: CategoryRow[] }) {
  const router = useRouter();
  const [rows, setRows] = useState(initial);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);

  const topLevel = rows.filter((row) => !row.parent_id);

  async function reload() {
    const response = await fetch('/api/admin/categories', { credentials: 'same-origin', cache: 'no-store' });
    if (response.ok) setRows((await response.json() as { items: CategoryRow[] }).items);
    router.refresh();
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setErrors({});
    if (form.name.trim().length < 2) { setErrors({ name: 'Enter a category name.' }); return; }
    setPending(true);
    try {
      const response = await fetch(editing ? `/api/admin/categories/${editing}` : '/api/admin/categories', {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          name: form.name.trim(),
          slug: form.slug.trim() || undefined,
          description: form.description.trim(),
          parentId: form.parentId || null,
          status: form.status,
          sortOrder: Number(form.sortOrder) || 0,
        }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setErrors(result.fields ?? {}); setError(result.error ?? 'Could not save the category.'); return; }
      setMessage(editing ? 'Category updated.' : 'Category created.');
      setForm(empty);
      setEditing(null);
      await reload();
    } catch {
      setError('Network problem — please try again.');
    } finally {
      setPending(false);
    }
  }

  async function remove(row: CategoryRow) {
    if (!window.confirm(`Delete “${row.name}”? Categories that are in use are deactivated instead of deleted.`)) return;
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/admin/categories/${row.id}`, { method: 'DELETE', credentials: 'same-origin' });
      const result = await response.json() as { error?: string; message?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not delete the category.');
      setMessage(result.message ?? 'Category deleted.');
      await reload();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete the category.');
    }
  }

  function edit(row: CategoryRow) {
    setEditing(row.id);
    setForm({ name: row.name, slug: row.slug, description: row.description, parentId: row.parent_id ?? '', status: row.status, sortOrder: row.sort_order });
    setErrors({});
    setError('');
    setMessage('');
  }

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Catalogue</p>
      <h1 className="admin-h1">Categories</h1>
      <p className="admin-sub">Categories with products cannot be deleted — they are deactivated so order history stays intact.</p>

      <div aria-live="polite" style={{ marginBottom: 12 }}>
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
      </div>

      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', alignItems: 'start' }}>
        <form onSubmit={submit} className="card card-pad" style={{ display: 'grid', gap: 12 }}>
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>{editing ? 'Edit category' : 'Add category'}</h2>
          <div className="field">
            <label htmlFor="name">Name <span aria-hidden="true">*</span></label>
            <input id="name" className="input" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} aria-invalid={!!errors.name} maxLength={80} />
            {errors.name ? <span className="error-text">{errors.name}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="slug">Slug</label>
            <input id="slug" className="input" value={form.slug} onChange={(event) => setForm({ ...form, slug: event.target.value })} placeholder="auto from name" maxLength={80} />
          </div>
          <div className="field">
            <label htmlFor="description">Description</label>
            <textarea id="description" className="textarea" rows={2} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} maxLength={500} />
          </div>
          <div className="field-row cols-2">
            <div className="field">
              <label htmlFor="parentId">Parent category</label>
              <select id="parentId" className="select" value={form.parentId} onChange={(event) => setForm({ ...form, parentId: event.target.value })}>
                <option value="">None (top level)</option>
                {topLevel.filter((row) => row.id !== editing).map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="sortOrder">Sort order</label>
              <input id="sortOrder" className="input" inputMode="numeric" value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: Number(event.target.value) || 0 })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="status">Status</label>
            <select id="status" className="select" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Saving…' : editing ? 'Save changes' : 'Add category'}</button>
            {editing ? <button type="button" className="btn btn-light" onClick={() => { setEditing(null); setForm(empty); }}>Cancel</button> : null}
          </div>
        </form>

        <section>
          <h2 style={{ margin: '0 0 10px', font: '600 15px var(--font-display)', color: 'var(--navy)' }}>All categories</h2>
          {rows.length === 0 ? (
            <div className="empty-state" style={{ padding: '30px 18px' }}>
              <span className="empty-icon"><Icon name="list" size={19} /></span>
              <h3>No categories yet</h3>
              <p>Add your first category so products can be grouped on the storefront.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Name</th><th>Parent</th><th>Products</th><th>Status</th><th aria-label="Actions" /></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td><strong style={{ color: 'var(--navy)' }}>{row.name}</strong><span style={{ display: 'block', fontSize: 11, color: 'var(--muted)' }}>/{row.slug}</span></td>
                      <td style={{ fontSize: 12.5, color: 'var(--muted)' }}>{rows.find((parent) => parent.id === row.parent_id)?.name ?? '—'}</td>
                      <td>{row.product_count}</td>
                      <td><StatusPill status={row.status} /></td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button type="button" className="btn btn-sm btn-light" onClick={() => edit(row)} aria-label={`Edit ${row.name}`}><Icon name="edit" size={13} /></button>{' '}
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => void remove(row)} aria-label={`Delete ${row.name}`}><Icon name="trash" size={13} /></button>
                      </td>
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
