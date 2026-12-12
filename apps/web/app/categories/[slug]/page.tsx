import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '../../../components/icon';
import { ProductCard } from '../../../components/product-card';
import { apiGetSafe } from '../../../lib/api';
import type { CategorySummary, ProductCard as ProductCardData } from '@shared/index';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await apiGetSafe<{ items: CategorySummary[] }>('/api/categories');
  const category = (data?.items ?? []).find((item) => item.slug === slug);
  if (!category) return { title: 'Category not found' };
  return {
    title: `${category.name} wholesale`,
    description: `Buy ${category.name.toLowerCase()} at wholesale prices from Maharani Mart, Gaya. Cash on delivery.`,
  };
}

export default async function CategoryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const search = await searchParams;
  const sort = typeof search.sort === 'string' ? search.sort : '';
  const page = typeof search.page === 'string' ? search.page : '1';
  const [categoryData, productData] = await Promise.all([
    apiGetSafe<{ items: CategorySummary[] }>('/api/categories'),
    apiGetSafe<{ items: ProductCardData[]; total: number; page: number; totalPages: number }>(
      `/api/products?category=${encodeURIComponent(slug)}&page=${page}&pageSize=24${sort ? `&sort=${sort}` : ''}`,
    ),
  ]);
  const category = (categoryData?.items ?? []).find((item) => item.slug === slug);
  if (!category) notFound();

  const products = productData?.items ?? [];
  const total = productData?.total ?? 0;

  return (
    <div className="container-page" style={{ paddingTop: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <Link href="/">Home</Link><span aria-hidden="true">/</span>
        <Link href="/categories">Categories</Link><span aria-hidden="true">/</span>
        <span style={{ color: 'var(--navy)' }}>{category.name}</span>
      </nav>

      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
          {category.name}
        </h1>
        <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
          {category.description || `Wholesale ${category.name.toLowerCase()} for shops in Gaya, Bihar.`} · {total} product{total === 1 ? '' : 's'}
        </p>
        {category.children && category.children.length > 0 ? (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 12 }}>
            {category.children.map((child) => (
              <Link key={child.id} href={`/categories/${child.slug}`} className="tag tag-navy" style={{ padding: '5px 10px' }}>
                {child.name} ({child.productCount ?? 0})
              </Link>
            ))}
          </div>
        ) : null}
      </header>

      <form method="get" style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <label className="sr-only" htmlFor="sort">Sort products</label>
        <select id="sort" name="sort" defaultValue={sort} className="select" style={{ maxWidth: 240 }}>
          <option value="">Recommended</option>
          <option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option>
          <option value="name_asc">Name: A–Z</option>
          <option value="newest">Newest first</option>
        </select>
        <button type="submit" className="btn btn-light">Apply sort</button>
      </form>

      {products.length === 0 ? (
        <div className="empty-state" style={{ padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="package" size={22} /></span>
          <h3>No products in this category yet</h3>
          <p>Products appear here as soon as the Maharani Mart team publishes them with verified wholesale pricing.</p>
          <Link href="/products" className="btn btn-light btn-sm">View all products</Link>
        </div>
      ) : (
        <>
          <div className="product-grid">{products.map((product, index) => <ProductCard key={product.id} product={product} priority={index < 4} />)}</div>
          {productData && productData.totalPages > 1 ? (
            <nav aria-label="Pagination" style={{ display: 'flex', gap: 6, justifyContent: 'center', marginTop: 18, flexWrap: 'wrap' }}>
              {Array.from({ length: Math.min(productData.totalPages, 8) }, (_, index) => index + 1).map((value) => (
                <Link
                  key={value}
                  href={`/categories/${slug}?page=${value}${sort ? `&sort=${sort}` : ''}`}
                  className={`btn btn-sm ${value === productData.page ? 'btn-dark' : 'btn-light'}`}
                >
                  {value}
                </Link>
              ))}
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
