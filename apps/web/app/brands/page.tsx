import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '../../components/icon';
import { apiGetSafe } from '../../lib/api';
import type { BrandSummary } from '@shared/index';

export const metadata: Metadata = {
  title: 'Wholesale brands',
  description: 'Brands stocked by Maharani Mart for retailers in Gaya, Bihar.',
};

export const dynamic = 'force-dynamic';

export default async function BrandsPage() {
  const data = await apiGetSafe<{ items: BrandSummary[] }>('/api/brands');
  const brands = data?.items ?? [];

  return (
    <div className="container-page" style={{ paddingTop: 22 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>Brands</span>
      </nav>
      <h1 style={{ margin: '0 0 6px', font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>Brands</h1>
      <p style={{ margin: '0 0 20px', fontSize: 13.5, color: 'var(--muted)' }}>Order your regular brands at wholesale rates.</p>

      {brands.length === 0 ? (
        <div className="empty-state" style={{ padding: '48px 24px' }}>
          <span className="empty-icon"><Icon name="tag" size={22} /></span>
          <h3>No brands published yet</h3>
          <p>Brands appear here once the Maharani Mart team adds real brand records and products.</p>
          <Link href="/products" className="btn btn-light btn-sm">Browse the catalogue</Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
          {brands.map((brand) => (
            <Link key={brand.id} href={`/brands/${brand.slug}`} className="card" style={{ padding: 16, display: 'flex', alignItems: 'center', gap: 10 }}>
              {brand.logoKey ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={brand.logoKey} alt={brand.name} width={40} height={40} style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'contain', background: '#f8fafc' }} />
              ) : (
                <span style={{ width: 40, height: 40, borderRadius: 8, display: 'grid', placeItems: 'center', background: '#f1f5f9', color: 'var(--navy)' }}>
                  <Icon name="tag" size={17} />
                </span>
              )}
              <span style={{ display: 'grid' }}>
                <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>{brand.name}</strong>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{brand.productCount ?? 0} products</span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
