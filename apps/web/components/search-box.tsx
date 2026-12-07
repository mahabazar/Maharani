'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './icon';
import { money } from '../lib/format';

interface Suggestion {
  products: { id: string; name: string; slug: string; unitLabel: string; piecePricePaise: number }[];
  categories: { id: string; name: string; slug: string }[];
  brands: { id: string; name: string; slug: string }[];
}

export function SearchBox({ initialQuery = '' }: { initialQuery?: string }) {
  const router = useRouter();
  const [value, setValue] = useState(initialQuery);
  const [suggestions, setSuggestions] = useState<Suggestion | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = value.trim();
    if (term.length < 2) {
      // Nothing to fetch; stale suggestions are cleared in the input handler.
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/api/search/suggest?q=${encodeURIComponent(value.trim())}`, {
          signal: controller.signal,
          credentials: 'same-origin',
        });
        if (response.ok) setSuggestions(await response.json() as Suggestion);
      } catch {
        /* aborted or offline: keep the previous suggestions */
      } finally {
        setLoading(false);
      }
    }, 220);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [value]);

  function onChange(next: string) {
    setValue(next);
    setOpen(true);
    if (next.trim().length < 2) {
      setSuggestions(null);
      setLoading(false);
    }
  }

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const query = value.trim();
    setOpen(false);
    router.push(query ? `/products?q=${encodeURIComponent(query)}` : '/products');
  }

  const hasSuggestions = !!suggestions && (
    suggestions.products.length + suggestions.categories.length + suggestions.brands.length > 0
  );

  return (
    <div ref={boxRef} style={{ position: 'relative' }}>
      <form onSubmit={submit} role="search">
        <div className="search-shell">
          <span className="search-icon" aria-hidden="true"><Icon name="search" size={17} /></span>
          <input
            type="search"
            name="q"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onFocus={() => setOpen(true)}
            placeholder="Search products, brands or categories"
            aria-label="Search products"
            autoComplete="off"
            maxLength={80}
          />
        </div>
      </form>

      {open && (value.trim().length >= 2) ? (
        <div
          className="card"
          style={{ position: 'absolute', top: 'calc(100% + 6px)', insetInline: 0, zIndex: 60, padding: 8, maxHeight: 380, overflowY: 'auto', boxShadow: 'var(--shadow-lift)' }}
        >
          {loading && !hasSuggestions ? (
            <div className="stack-2" style={{ padding: 8 }} aria-busy="true">
              <div className="skeleton" style={{ height: 14, width: '70%' }} />
              <div className="skeleton" style={{ height: 14, width: '50%' }} />
            </div>
          ) : null}

          {suggestions?.categories.length ? (
            <SuggestionGroup label="Categories">
              {suggestions.categories.map((category) => (
                <button key={category.id} type="button" className="suggestion" onClick={() => { setOpen(false); router.push(`/categories/${category.slug}`); }}>
                  <Icon name="grid" size={15} /> {category.name}
                </button>
              ))}
            </SuggestionGroup>
          ) : null}

          {suggestions?.brands.length ? (
            <SuggestionGroup label="Brands">
              {suggestions.brands.map((brand) => (
                <button key={brand.id} type="button" className="suggestion" onClick={() => { setOpen(false); router.push(`/brands/${brand.slug}`); }}>
                  <Icon name="tag" size={15} /> {brand.name}
                </button>
              ))}
            </SuggestionGroup>
          ) : null}

          {suggestions?.products.length ? (
            <SuggestionGroup label="Products">
              {suggestions.products.map((product) => (
                <button key={product.id} type="button" className="suggestion" onClick={() => { setOpen(false); router.push(`/products/${product.slug}`); }}>
                  <Icon name="package" size={15} />
                  <span style={{ flex: 1, textAlign: 'left' }}>{product.name}</span>
                  <span style={{ fontWeight: 600 }}>{money(product.piecePricePaise)}</span>
                </button>
              ))}
            </SuggestionGroup>
          ) : null}

          {!loading && !hasSuggestions ? (
            <p style={{ margin: 0, padding: '14px 10px', fontSize: 13, color: 'var(--muted)' }}>
              No matches for “{value.trim()}”. Try a different term.
            </p>
          ) : null}

          {hasSuggestions ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-block"
              style={{ marginTop: 4 }}
              onClick={() => { setOpen(false); router.push(`/products?q=${encodeURIComponent(value.trim())}`); }}
            >
              See all results <Icon name="arrow-right" size={14} />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SuggestionGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ paddingBlock: 4 }}>
      <p style={{ margin: '4px 10px', fontSize: 10.5, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>
        {label}
      </p>
      <div className="stack-2" style={{ gap: 0 }}>{children}</div>
    </div>
  );
}
