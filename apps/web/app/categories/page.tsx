import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '../../components/icon';
import { apiGetSafe } from '../../lib/api';
import type { CategorySummary } from '@shared/index';

export const metadata: Metadata = {
  title: 'Wholesale categories',
  description: 'Browse wholesale FMCG categories available from Maharani Mart in Gaya, Bihar.',
};

export const dynamic = 'force-dynamic';

export default async function CategoriesPage() {
  const data = await apiGetSafe<{ items: CategorySummary[] }>('/api/categories');
  const categories = data?.items ?? [];

  return (
    <div className="container-page" style={{ paddingTop: 22 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>Categories</span>
      </nav>
      <h1 style={{ margin: '0 0 6px', font: '600 clamp(22px,3vw,30px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
        Shop by category
      </h1>
      <p style={{ margin: '0 0 20px', fontSize: 13.5, color: 'var(--muted)' }}>
        Categories are published by the Maharani Mart team. Only categories with live products are shown with counts.
      </p>

      {categories.length === 0 ? (
        <div className="empty-state" style={{ padding: '48px 24px' }}>
          <span className="empty-icon"><Icon name="grid" size={22} /></span>
          <h3>No categories published yet</h3>
          <p>The catalogue is being prepared. Real categories appear here as soon as products are added — nothing is invented in the meantime.</p>
          <Link href="/products" className="btn btn-light btn-sm">Browse the catalogue</Link>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))' }}>
          {categories.map((category) => (
            <article key={category.id} className="card card-pad" style={{ display: 'grid', gap: 8, alignContent: 'start' }}>
              <span style={{ width: 38, height: 38, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--orange-soft)', color: 'var(--orange-deep)' }}>
                <Icon name="grid" size={18} />
              </span>
              <h2 style={{ margin: 0, font: '600 16px/1.3 var(--font-display)', color: 'var(--navy)' }}>
                <Link href={`/categories/${category.slug}`}>{category.name}</Link>
              </h2>
              {category.description ? <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>{category.description}</p> : null}
              <p style={{ margin: 0, fontSize: 12, color: 'var(--muted)' }}>{category.productCount ?? 0} products</p>
              {category.children && category.children.length > 0 ? (
                <ul style={{ margin: '2px 0 0', paddingLeft: 16, display: 'grid', gap: 4, fontSize: 12.5 }}>
                  {category.children.slice(0, 6).map((child) => (
                    <li key={child.id}><Link href={`/categories/${child.slug}`} style={{ color: 'var(--orange-deep)' }}>{child.name}</Link></li>
                  ))}
                </ul>
              ) : null}
              <Link href={`/categories/${category.slug}`} className="btn btn-sm btn-light" style={{ marginTop: 4, justifySelf: 'start' }}>
                Browse <Icon name="chevron-right" size={13} />
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
