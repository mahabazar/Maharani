import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '../../../components/icon';
import { ProductCard } from '../../../components/product-card';
import { apiGetSafe } from '../../../lib/api';
import type { BrandSummary, ProductCard as ProductCardData } from '@shared/index';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await apiGetSafe<{ items: BrandSummary[] }>('/api/brands');
  const brand = (data?.items ?? []).find((item) => item.slug === slug);
  if (!brand) return { title: 'Brand not found' };
  return { title: `${brand.name} wholesale`, description: `Buy ${brand.name} products at wholesale prices from Maharani Mart, Gaya.` };
}

export default async function BrandPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const search = await searchParams;
  const page = typeof search.page === 'string' ? search.page : '1';
  const [brandData, productData] = await Promise.all([
    apiGetSafe<{ items: BrandSummary[] }>('/api/brands'),
    apiGetSafe<{ items: ProductCardData[]; total: number; page: number; totalPages: number }>(
      `/api/products?brand=${encodeURIComponent(slug)}&page=${page}&pageSize=24`,
    ),
  ]);
  const brand = (brandData?.items ?? []).find((item) => item.slug === slug);
  if (!brand) notFound();

  const products = productData?.items ?? [];
  return (
    <div className="container-page" style={{ paddingTop: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <Link href="/">Home</Link><span aria-hidden="true">/</span>
        <Link href="/brands">Brands</Link><span aria-hidden="true">/</span>
        <span style={{ color: 'var(--navy)' }}>{brand.name}</span>
      </nav>
      <header style={{ marginBottom: 16 }}>
        <h1 style={{ margin: 0, font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>{brand.name}</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>
          {brand.description || `Wholesale ${brand.name} products.`} · {productData?.total ?? 0} products
        </p>
      </header>
      {products.length === 0 ? (
        <div className="empty-state" style={{ padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="package" size={22} /></span>
          <h3>No products for this brand yet</h3>
          <p>Products will appear here once they are published with wholesale pricing.</p>
          <Link href="/products" className="btn btn-light btn-sm">View all products</Link>
        </div>
      ) : (
        <div className="product-grid">{products.map((product, index) => <ProductCard key={product.id} product={product} priority={index < 4} />)}</div>
      )}
    </div>
  );
}
