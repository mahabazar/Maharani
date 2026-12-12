'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../../components/icon';

interface Option { id: string; name: string }

const TEMPLATE = `name,sku,category,brand,unitLabel,packSize,mrpPaise,piecePricePaise,boxPricePaise,boxUnits,cartonPricePaise,cartonUnits,minimumQuantity,stockQuantity,status
Sample Biscuit 100g,SAMPLE-BISC-100,,,packet,100 g,2000,1800,,,,,,1,0,draft`;

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') { field += '"'; index += 1; } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === ',') { row.push(field); field = ''; continue; }
    if (char === '\n') { row.push(field); rows.push(row); row = []; field = ''; continue; }
    if (char === '\r') continue;
    field += char;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((entry) => entry.some((cell) => cell.trim() !== ''));
}

interface ImportResult { row: number; ok: boolean; name: string; error?: string }

export function CsvImport({ categories, brands }: { categories: Option[]; brands: Option[] }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [results, setResults] = useState<ImportResult[] | null>(null);
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');

  function matchOption(list: Option[], value: string): string | null {
    if (!value.trim()) return null;
    const found = list.find((option) => option.name.toLowerCase() === value.trim().toLowerCase());
    return found?.id ?? null;
  }

  async function run() {
    setError('');
    setResults(null);
    const rows = parseCsv(text);
    if (rows.length < 2) { setError('Paste a header row and at least one product row.'); return; }
    const header = rows[0].map((cell) => cell.trim());
    const body = rows.slice(1);
    if (body.length > 500) { setError('Import at most 500 rows at a time.'); return; }

    setPending(true);
    const output: ImportResult[] = [];
    for (let index = 0; index < body.length; index += 1) {
      const cells = body[index];
      const record: Record<string, string> = {};
      header.forEach((key, position) => { record[key] = (cells[position] ?? '').trim(); });
      const number = (value: string, fallback = 0) => (value === '' ? fallback : Number(value));
      const optionalNumber = (value: string) => (value === '' ? null : Number(value));

      const payload = {
        name: record.name ?? '',
        sku: record.sku ?? '',
        description: record.description ?? '',
        categoryId: matchOption(categories, record.category ?? ''),
        brandId: matchOption(brands, record.brand ?? ''),
        subcategoryId: null,
        barcode: record.barcode || null,
        unitLabel: record.unitLabel || 'piece',
        packSize: record.packSize ?? '',
        mrpPaise: number(record.mrpPaise),
        piecePricePaise: number(record.piecePricePaise),
        boxPricePaise: optionalNumber(record.boxPricePaise ?? ''),
        boxUnits: optionalNumber(record.boxUnits ?? ''),
        cartonPricePaise: optionalNumber(record.cartonPricePaise ?? ''),
        cartonUnits: optionalNumber(record.cartonUnits ?? ''),
        minimumQuantity: number(record.minimumQuantity, 1) || 1,
        stockQuantity: number(record.stockQuantity),
        lowStockThreshold: number(record.lowStockThreshold, 10),
        status: (record.status || 'draft') as 'draft' | 'active' | 'inactive',
        isFeatured: /^(yes|true|1)$/iu.test(record.isFeatured ?? ''),
      };

      try {
        const response = await fetch('/api/admin/products', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify(payload),
        });
        const result = await response.json() as { error?: string; fields?: Record<string, string> };
        if (!response.ok) {
          const detail = result.fields ? Object.entries(result.fields).map(([key, value]) => `${key}: ${value}`).join(' · ') : result.error;
          output.push({ row: index + 2, ok: false, name: payload.name || `Row ${index + 2}`, error: detail ?? 'Rejected' });
        } else {
          output.push({ row: index + 2, ok: true, name: payload.name });
        }
      } catch {
        output.push({ row: index + 2, ok: false, name: payload.name || `Row ${index + 2}`, error: 'Network error' });
      }
      setProgress(index + 1);
    }
    setResults(output);
    setPending(false);
    router.refresh();
  }

  const imported = results?.filter((entry) => entry.ok).length ?? 0;
  const failed = results?.filter((entry) => !entry.ok).length ?? 0;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}

      <div className="card card-pad">
        <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>CSV data</h2>
          <button type="button" className="btn btn-sm btn-light" onClick={() => setText(TEMPLATE)}>Insert template row</button>
        </div>
        <p className="hint" style={{ marginTop: 6 }}>
          Required columns: <code>name, sku, unitLabel, mrpPaise, piecePricePaise</code>. Prices are integer paise.
          Category and brand are matched by name.
        </p>
        <div className="field" style={{ marginTop: 8 }}>
          <label htmlFor="csv" className="sr-only">CSV content</label>
          <textarea
            id="csv"
            className="textarea"
            rows={10}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={TEMPLATE}
            style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" className="btn btn-primary" onClick={run} disabled={pending || !text.trim()}>
            {pending ? <span className="spinner" aria-hidden="true" /> : <Icon name="upload" size={15} />}
            {pending ? `Importing ${progress}…` : 'Validate & import'}
          </button>
          <Link href="/admin/products" className="btn btn-light">Back to products</Link>
        </div>
      </div>

      {results ? (
        <div className="card card-pad">
          <div className="flex items-center justify-between" style={{ flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Import report</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <span className="tag tag-green">{imported} imported</span>
              <span className="tag tag-red">{failed} rejected</span>
            </div>
          </div>
          <div className="table-wrap" style={{ marginTop: 10, maxHeight: 400, overflowY: 'auto' }}>
            <table className="data">
              <thead><tr><th>Row</th><th>Product</th><th>Result</th><th>Details</th></tr></thead>
              <tbody>
                {results.map((entry) => (
                  <tr key={entry.row}>
                    <td>{entry.row}</td>
                    <td>{entry.name}</td>
                    <td>{entry.ok ? <span className="status-pill status-delivered">Created</span> : <span className="status-pill status-cancelled">Rejected</span>}</td>
                    <td style={{ color: entry.ok ? 'var(--muted)' : 'var(--danger)', fontSize: 12 }}>{entry.error ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {imported > 0 ? <p className="hint" style={{ marginTop: 8 }}>Imported products stay hidden unless their status column is <code>active</code>.</p> : null}
        </div>
      ) : null}
    </div>
  );
}
