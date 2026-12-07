import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '../../components/icon';
import { ProductCard } from '../../components/product-card';
import { apiGetSafe } from '../../lib/api';
import type { ProductCard as ProductCardData, CategorySummary, BrandSummary } from '@shared/index';

export const metadata: Metadata = {
  title: 'All wholesale products',
  description: 'Browse the full Maharani Mart wholesale catalogue with piece and peti pricing for Gaya retailers.',
};

export const dynamic = 'force-dynamic';

interface ProductListResponse {
  items: ProductCardData[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const SORTS = [
  { value: 'featured', label: 'Recommended' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'name_asc', label: 'Name: A–Z' },
  { value: 'newest', label: 'Newest first' },
];

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const q = typeof params.q === 'string' ? params.q : '';
  const category = typeof params.category === 'string' ? params.category : '';
  const brand = typeof params.brand === 'string' ? params.brand : '';
  const sort = typeof params.sort === 'string' ? params.sort : '';
  const page = typeof params.page === 'string' ? params.page : '1';

  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (category) query.set('category', category);
  if (brand) query.set('brand', brand);
  if (sort) query.set('sort', sort);
  if (params.featured === '1') query.set('featured', '1');
  if (params.inStock === '1') query.set('inStock', '1');
  query.set('page', page);
  query.set('pageSize', '24');

  const [result, categories, brands] = await Promise.all([
    apiGetSafe<ProductListResponse>(`/api/products?${query.toString()}`),
    apiGetSafe<{ items: CategorySummary[] }>('/api/categories'),
    apiGetSafe<{ items: BrandSummary[] }>('/api/brands'),
  ]);

  const products = result?.items ?? [];
  const total = result?.total ?? 0;
  const totalPages = result?.totalPages ?? 1;
  const currentPage = result?.page ?? 1;
  const flatCategories = categories?.items ?? [];
  const brandItems = brands?.items ?? [];

  return (
    <div className="container-page" style={{ paddingTop: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>Products</span>
      </nav>

      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
          {q ? `Results for “${q}”` : 'All wholesale products'}
        </h1>
        <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
          {result ? `${total} product${total === 1 ? '' : 's'} in the catalogue` : 'Catalogue unavailable — please retry shortly'}
        </p>
      </header>

      <div style={{ display: 'grid', gap: 20, gridTemplateColumns: 'minmax(0,1fr)' }}>
        {/* filters */}
        <form method="get" action="/products" className="card card-pad" style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="field" style={{ flex: '2 1 220px' }}>
              <label htmlFor="filter-q">Search</label>
              <input id="filter-q" name="q" defaultValue={q} className="input" placeholder="Product, brand or SKU" maxLength={80} />
            </div>
            <div className="field" style={{ flex: '1 1 160px' }}>
              <label htmlFor="filter-category">Category</label>
              <select id="filter-category" name="category" defaultValue={category} className="select">
                <option value="">All categories</option>
                {flatCategories.map((item) => (
                  <option key={item.id} value={item.slug}>{item.name}{item.productCount ? ` (${item.productCount})` : ''}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 160px' }}>
              <label htmlFor="filter-brand">Brand</label>
              <select id="filter-brand" name="brand" defaultValue={brand} className="select">
                <option value="">All brands</option>
                {brandItems.map((item) => (
                  <option key={item.id} value={item.slug}>{item.name}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ flex: '1 1 170px' }}>
              <label htmlFor="filter-sort">Sort by</label>
              <select id="filter-sort" name="sort" defaultValue={sort} className="select">
                {SORTS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <button type="submit" className="btn btn-primary" style={{ minWidth: 110 }}>
              <Icon name="filter" size={15} /> Apply
            </button>
            {(q || category || brand || sort) ? (
              <Link href="/products" className="btn btn-ghost">Clear</Link>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            <label className="checkbox">
              <input type="checkbox" name="inStock" value="1" defaultChecked={params.inStock === '1'} /> In stock only
            </label>
            <label className="checkbox">
              <input type="checkbox" name="featured" value="1" defaultChecked={params.featured === '1'} /> Featured products
            </label>
          </div>
        </form>

        {products.length === 0 ? (
          <div className="empty-state" style={{ padding: '48px 24px' }}>
            <span className="empty-icon"><Icon name={q ? 'search' : 'package'} size={22} /></span>
            <h3>{q ? 'No products matched your search' : 'The catalogue is empty right now'}</h3>
            <p>
              {q
                ? 'Try a different spelling, a shorter term, or clear the filters to see the full catalogue.'
                : 'Our team is preparing the first products. Nothing is shown until real products and pricing are published.'}
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Link href="/products" className="btn btn-light btn-sm">View full catalogue</Link>
              <Link href="/register" className="btn btn-primary btn-sm">Create an account</Link>
            </div>
          </div>
        ) : (
          <>
            <div className="product-grid">
              {products.map((product, index) => <ProductCard key={product.id} product={product} priority={index < 4} />)}
            </div>
            <Pagination currentPage={currentPage} totalPages={totalPages} searchParams={params} />
          </>
        )}
      </div>
    </div>
  );
}

function Pagination({
  currentPage,
  totalPages,
  searchParams,
}: {
  currentPage: number;
  totalPages: number;
  searchParams: Record<string, string | string[] | undefined>;
}) {
  if (totalPages <= 1) return null;
  const build = (target: number) => {
    const next = new URLSearchParams();
    for (const [key, raw] of Object.entries(searchParams)) {
      if (key === 'page' || raw === undefined) continue;
      if (Array.isArray(raw)) raw.forEach((value) => next.append(key, value));
      else next.set(key, raw);
    }
    next.set('page', String(target));
    return `/products?${next.toString()}`;
  };
  const windowStart = Math.max(1, Math.min(currentPage - 2, totalPages - 4));
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, index) => windowStart + index).filter((value) => value >= 1 && value <= totalPages);

  return (
    <nav aria-label="Pagination" style={{ display: 'flex', gap: 6, alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap', marginTop: 8 }}>
      {currentPage > 1 ? <Link href={build(currentPage - 1)} className="btn btn-sm btn-light"><Icon name="chevron-left" size={14} /> Previous</Link> : null}
      {pages.map((value) => (
        <Link
          key={value}
          href={build(value)}
          className={`btn btn-sm ${value === currentPage ? 'btn-dark' : 'btn-light'}`}
          aria-current={value === currentPage ? 'page' : undefined}
        >
          {value}
        </Link>
      ))}
      {currentPage < totalPages ? <Link href={build(currentPage + 1)} className="btn btn-sm btn-light">Next <Icon name="chevron-right" size={14} /></Link> : null}
    </nav>
  );
}
