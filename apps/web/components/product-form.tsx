'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { Icon } from './icon';
import { money } from '../lib/format';

interface Option { id: string; name: string }

export interface ProductFormValues {
  name: string; sku: string; slug: string; description: string;
  brandId: string; categoryId: string; subcategoryId: string; barcode: string;
  unitLabel: string; packSize: string;
  mrpPaise: number; piecePricePaise: number;
  boxPricePaise: number | null; boxUnits: number | null;
  cartonPricePaise: number | null; cartonUnits: number | null;
  minimumQuantity: number; stockQuantity: number; lowStockThreshold: number;
  status: 'draft' | 'active' | 'inactive'; isFeatured: boolean;
}

export const emptyProduct: ProductFormValues = {
  name: '', sku: '', slug: '', description: '',
  brandId: '', categoryId: '', subcategoryId: '', barcode: '',
  unitLabel: 'piece', packSize: '',
  mrpPaise: 0, piecePricePaise: 0, boxPricePaise: null, boxUnits: null,
  cartonPricePaise: null, cartonUnits: null,
  minimumQuantity: 1, stockQuantity: 0, lowStockThreshold: 10,
  status: 'draft', isFeatured: false,
};

/** Rupee input helper: stores integer paise, displays a rupee value. */
function rupees(paise: number | null): string {
  if (paise === null) return '';
  return (paise / 100).toFixed(paise % 100 === 0 ? 0 : 2);
}
function toPaise(value: string): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number * 100) : 0;
}

export function ProductForm({
  initial,
  productId,
  categories,
  brands,
  stockHistory,
}: {
  initial: ProductFormValues;
  productId?: string;
  categories: Option[];
  brands: Option[];
  stockHistory?: { delta: number; quantity_after: number; reason: string; note: string; created_at: number }[];
}) {
  const router = useRouter();
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [pending, setPending] = useState(false);
  const [adjust, setAdjust] = useState({ delta: '', reason: 'received', note: '' });
  const [adjusting, setAdjusting] = useState(false);
  const [history, setHistory] = useState(stockHistory ?? []);

  const cartonUnitPrice = useMemo(() => {
    if (!form.cartonPricePaise || !form.cartonUnits) return null;
    return Math.round(form.cartonPricePaise / form.cartonUnits);
  }, [form.cartonPricePaise, form.cartonUnits]);
  const saving = useMemo(() => {
    if (!form.piecePricePaise) return 0;
    if (cartonUnitPrice !== null) return Math.max(0, Math.round(((form.piecePricePaise - cartonUnitPrice) / form.piecePricePaise) * 100));
    if (form.boxPricePaise && form.boxUnits) {
      const unit = form.boxPricePaise / form.boxUnits;
      return Math.max(0, Math.round(((form.piecePricePaise - unit) / form.piecePricePaise) * 100));
    }
    return 0;
  }, [form.piecePricePaise, form.boxPricePaise, form.boxUnits, cartonUnitPrice]);

  function set<K extends keyof ProductFormValues>(key: K, value: ProductFormValues[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: '' }));
    setFormError('');
    setSuccess('');
  }

  function payload() {
    return {
      name: form.name.trim(),
      sku: form.sku.trim(),
      slug: form.slug.trim() || undefined,
      description: form.description.trim(),
      brandId: form.brandId || null,
      categoryId: form.categoryId || null,
      subcategoryId: form.subcategoryId || null,
      barcode: form.barcode.trim() || null,
      unitLabel: form.unitLabel.trim(),
      packSize: form.packSize.trim(),
      mrpPaise: form.mrpPaise,
      piecePricePaise: form.piecePricePaise,
      boxPricePaise: form.boxPricePaise,
      boxUnits: form.boxUnits,
      cartonPricePaise: form.cartonPricePaise,
      cartonUnits: form.cartonUnits,
      minimumQuantity: form.minimumQuantity,
      stockQuantity: form.stockQuantity,
      lowStockThreshold: form.lowStockThreshold,
      status: form.status,
      isFeatured: form.isFeatured,
    };
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    setSuccess('');
    setErrors({});
    setPending(true);
    try {
      const response = await fetch(productId ? `/api/admin/products/${productId}` : '/api/admin/products', {
        method: productId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(payload()),
      });
      const result = await response.json() as { id?: string; error?: string; fields?: Record<string, string> };
      if (!response.ok) {
        setErrors(result.fields ?? {});
        setFormError(result.error ?? 'Could not save this product.');
        return;
      }
      setSuccess(productId ? 'Product saved.' : 'Product created.');
      router.refresh();
      if (!productId && result.id) router.replace(`/admin/products/${result.id}`);
    } catch {
      setFormError('Network problem — please try again.');
    } finally {
      setPending(false);
    }
  }

  async function adjustStock(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    setSuccess('');
    const delta = Number(adjust.delta);
    if (!Number.isInteger(delta) || delta === 0) { setFormError('Enter a non-zero whole number for the adjustment.'); return; }
    setAdjusting(true);
    try {
      const response = await fetch(`/api/admin/products/${productId}/stock`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ delta, reason: adjust.reason, note: adjust.note }),
      });
      const result = await response.json() as { quantity?: number; error?: string; fields?: Record<string, string> };
      if (!response.ok) { setFormError(result.fields?.delta ?? result.error ?? 'Could not adjust stock.'); return; }
      setForm((current) => ({ ...current, stockQuantity: result.quantity ?? current.stockQuantity }));
      setHistory((current) => [{ delta, quantity_after: result.quantity ?? 0, reason: adjust.reason, note: adjust.note, created_at: Math.floor(Date.now() / 1000) }, ...current]);
      setAdjust({ delta: '', reason: adjust.reason, note: '' });
      setSuccess(`Stock adjusted. New quantity: ${result.quantity}.`);
      router.refresh();
    } catch {
      setFormError('Network problem — please try again.');
    } finally {
      setAdjusting(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div aria-live="polite">
        {formError ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{formError}</span></p> : null}
        {success ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{success}</span></p> : null}
      </div>

      <form onSubmit={submit} style={{ display: 'grid', gap: 16 }}>
        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Basics</h2>
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="name">Product name <span aria-hidden="true">*</span></label>
            <input id="name" className="input" value={form.name} onChange={(event) => set('name', event.target.value)} aria-invalid={!!errors.name} maxLength={160} />
            {errors.name ? <span className="error-text">{errors.name}</span> : null}
          </div>
          <div className="field-row cols-3" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="sku">SKU <span aria-hidden="true">*</span></label>
              <input id="sku" className="input" value={form.sku} onChange={(event) => set('sku', event.target.value.toUpperCase())} aria-invalid={!!errors.sku} maxLength={40} />
              {errors.sku ? <span className="error-text">{errors.sku}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="slug">URL slug</label>
              <input id="slug" className="input" value={form.slug} onChange={(event) => set('slug', event.target.value)} placeholder="auto from name" maxLength={80} />
              {errors.slug ? <span className="error-text">{errors.slug}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="barcode">Barcode (optional)</label>
              <input id="barcode" className="input" value={form.barcode} onChange={(event) => set('barcode', event.target.value)} maxLength={32} />
              {errors.barcode ? <span className="error-text">{errors.barcode}</span> : null}
            </div>
          </div>
          <div className="field" style={{ marginTop: 12 }}>
            <label htmlFor="description">Description</label>
            <textarea id="description" className="textarea" rows={4} value={form.description} onChange={(event) => set('description', event.target.value)} maxLength={4000} />
            {errors.description ? <span className="error-text">{errors.description}</span> : null}
          </div>
        </section>

        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Organisation</h2>
          <div className="field-row cols-3" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="categoryId">Category</label>
              <select id="categoryId" className="select" value={form.categoryId} onChange={(event) => set('categoryId', event.target.value)}>
                <option value="">No category</option>
                {categories.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
              {errors.categoryId ? <span className="error-text">{errors.categoryId}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="brandId">Brand</label>
              <select id="brandId" className="select" value={form.brandId} onChange={(event) => set('brandId', event.target.value)}>
                <option value="">No brand</option>
                {brands.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
              {errors.brandId ? <span className="error-text">{errors.brandId}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="unitLabel">Unit <span aria-hidden="true">*</span></label>
              <input id="unitLabel" className="input" value={form.unitLabel} onChange={(event) => set('unitLabel', event.target.value)} placeholder="piece, pouch, bottle" aria-invalid={!!errors.unitLabel} maxLength={30} />
              {errors.unitLabel ? <span className="error-text">{errors.unitLabel}</span> : null}
            </div>
          </div>
          <div className="field" style={{ marginTop: 12, maxWidth: 260 }}>
            <label htmlFor="packSize">Pack size label</label>
            <input id="packSize" className="input" value={form.packSize} onChange={(event) => set('packSize', event.target.value)} placeholder="1 kg, 500 ml, 12 pcs" maxLength={40} />
          </div>
        </section>

        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Wholesale pricing</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--muted)' }}>
            Prices are stored in paise. Carton and box prices must be cheaper than the same pieces at piece price.
          </p>
          <div className="field-row cols-3" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="mrp">MRP (₹) <span aria-hidden="true">*</span></label>
              <input id="mrp" className="input" inputMode="decimal" value={rupees(form.mrpPaise)} onChange={(event) => set('mrpPaise', toPaise(event.target.value))} aria-invalid={!!errors.mrpPaise} />
              {errors.mrpPaise ? <span className="error-text">{errors.mrpPaise}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="piecePrice">Piece price (₹) <span aria-hidden="true">*</span></label>
              <input id="piecePrice" className="input" inputMode="decimal" value={rupees(form.piecePricePaise)} onChange={(event) => set('piecePricePaise', toPaise(event.target.value))} aria-invalid={!!errors.piecePricePaise} />
              {errors.piecePricePaise ? <span className="error-text">{errors.piecePricePaise}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="minimumQuantity">Minimum order (pieces) <span aria-hidden="true">*</span></label>
              <input id="minimumQuantity" className="input" inputMode="numeric" value={form.minimumQuantity} onChange={(event) => set('minimumQuantity', Math.max(1, Number(event.target.value) || 1))} aria-invalid={!!errors.minimumQuantity} />
              {errors.minimumQuantity ? <span className="error-text">{errors.minimumQuantity}</span> : null}
            </div>
          </div>

          <div className="field-row cols-2" style={{ marginTop: 14 }}>
            <fieldset style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, margin: 0 }}>
              <legend className="label" style={{ paddingInline: 4 }}>Box option (optional)</legend>
              <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr' }}>
                <div className="field">
                  <label htmlFor="boxUnits">Pieces per box</label>
                  <input id="boxUnits" className="input" inputMode="numeric" value={form.boxUnits ?? ''} onChange={(event) => set('boxUnits', event.target.value ? Math.max(1, Number(event.target.value) || 1) : null)} aria-invalid={!!errors.boxUnits} />
                  {errors.boxUnits ? <span className="error-text">{errors.boxUnits}</span> : null}
                </div>
                <div className="field">
                  <label htmlFor="boxPrice">Box price (₹)</label>
                  <input id="boxPrice" className="input" inputMode="decimal" value={rupees(form.boxPricePaise)} onChange={(event) => set('boxPricePaise', event.target.value ? toPaise(event.target.value) : null)} aria-invalid={!!errors.boxPricePaise} />
                  {errors.boxPricePaise ? <span className="error-text">{errors.boxPricePaise}</span> : null}
                </div>
              </div>
            </fieldset>

            <fieldset style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 12, margin: 0 }}>
              <legend className="label" style={{ paddingInline: 4 }}>Carton / peti option (optional)</legend>
              <div style={{ display: 'grid', gap: 8, gridTemplateColumns: '1fr 1fr' }}>
                <div className="field">
                  <label htmlFor="cartonUnits">Pieces per carton</label>
                  <input id="cartonUnits" className="input" inputMode="numeric" value={form.cartonUnits ?? ''} onChange={(event) => set('cartonUnits', event.target.value ? Math.max(1, Number(event.target.value) || 1) : null)} aria-invalid={!!errors.cartonUnits} />
                  {errors.cartonUnits ? <span className="error-text">{errors.cartonUnits}</span> : null}
                </div>
                <div className="field">
                  <label htmlFor="cartonPrice">Carton price (₹)</label>
                  <input id="cartonPrice" className="input" inputMode="decimal" value={rupees(form.cartonPricePaise)} onChange={(event) => set('cartonPricePaise', event.target.value ? toPaise(event.target.value) : null)} aria-invalid={!!errors.cartonPricePaise} />
                  {errors.cartonPricePaise ? <span className="error-text">{errors.cartonPricePaise}</span> : null}
                </div>
              </div>
            </fieldset>
          </div>

          <div className="alert alert-info" style={{ marginTop: 12 }}>
            <Icon name="info" size={15} />
            <span>
              Effective carton unit price: <strong>{cartonUnitPrice !== null ? money(cartonUnitPrice) : '—'}</strong>
              {saving > 0 ? ` · customers save about ${saving}% buying a full carton.` : ''}
            </span>
          </div>
        </section>

        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Stock &amp; visibility</h2>
          <div className="field-row cols-3" style={{ marginTop: 12 }}>
            <div className="field">
              <label htmlFor="stockQuantity">Available stock (pieces)</label>
              <input id="stockQuantity" className="input" inputMode="numeric" value={form.stockQuantity} onChange={(event) => set('stockQuantity', Math.max(0, Math.round(Number(event.target.value) || 0)))} aria-invalid={!!errors.stockQuantity} />
              {errors.stockQuantity ? <span className="error-text">{errors.stockQuantity}</span> : null}
            </div>
            <div className="field">
              <label htmlFor="lowStockThreshold">Low-stock threshold</label>
              <input id="lowStockThreshold" className="input" inputMode="numeric" value={form.lowStockThreshold} onChange={(event) => set('lowStockThreshold', Math.max(0, Math.round(Number(event.target.value) || 0)))} />
            </div>
            <div className="field">
              <label htmlFor="status">Status</label>
              <select id="status" className="select" value={form.status} onChange={(event) => set('status', event.target.value as ProductFormValues['status'])}>
                <option value="draft">Draft (hidden)</option>
                <option value="active">Active (live on storefront)</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>
          <label className="checkbox" style={{ marginTop: 12 }}>
            <input type="checkbox" checked={form.isFeatured} onChange={(event) => set('isFeatured', event.target.checked)} />
            Feature this product on the homepage
          </label>
        </section>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? <span className="spinner" aria-hidden="true" /> : <Icon name="check" size={15} />}
            {pending ? 'Saving…' : productId ? 'Save changes' : 'Create product'}
          </button>
          <Link href="/admin/products" className="btn btn-light">Back to products</Link>
        </div>
      </form>

      {productId ? (
        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Stock adjustment</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--muted)' }}>Use negative numbers for shrinkage or damages. Every adjustment is recorded.</p>
          <form onSubmit={adjustStock} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 10 }}>
            <div className="field" style={{ flex: '0 1 120px' }}>
              <label htmlFor="delta">Change</label>
              <input id="delta" className="input" inputMode="numeric" placeholder="+50 / -2" value={adjust.delta} onChange={(event) => setAdjust({ ...adjust, delta: event.target.value })} />
            </div>
            <div className="field" style={{ flex: '0 1 160px' }}>
              <label htmlFor="reason">Reason</label>
              <select id="reason" className="select" value={adjust.reason} onChange={(event) => setAdjust({ ...adjust, reason: event.target.value })}>
                <option value="received">Goods received</option>
                <option value="adjustment">Adjustment</option>
                <option value="import">Import</option>
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 200px' }}>
              <label htmlFor="note">Note</label>
              <input id="note" className="input" value={adjust.note} onChange={(event) => setAdjust({ ...adjust, note: event.target.value })} maxLength={200} />
            </div>
            <button type="submit" className="btn btn-dark" disabled={adjusting}>{adjusting ? 'Applying…' : 'Apply adjustment'}</button>
          </form>

          {history.length > 0 ? (
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data">
                <thead><tr><th>Change</th><th>After</th><th>Reason</th><th>Note</th><th>When</th></tr></thead>
                <tbody>
                  {history.slice(0, 10).map((row, index) => (
                    <tr key={`${row.created_at}-${index}`}>
                      <td style={{ fontWeight: 600, color: row.delta > 0 ? 'var(--success)' : 'var(--danger)' }}>{row.delta > 0 ? '+' : ''}{row.delta}</td>
                      <td>{row.quantity_after}</td>
                      <td style={{ textTransform: 'capitalize' }}>{row.reason.replace('_', ' ')}</td>
                      <td style={{ color: 'var(--muted)' }}>{row.note || '—'}</td>
                      <td style={{ color: 'var(--muted)', fontSize: 11.5 }}>{new Date(row.created_at * 1000).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
