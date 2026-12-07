import Link from 'next/link';
import { Icon } from './icon';
import { mediaUrl, money, percentOff, lotSavingPercent } from '../lib/format';
import type { ProductCard as ProductCardData } from '@shared/index';

/**
 * Product tile. Prices are display-only: the cart re-prices every line on the
 * server from D1 before an order is created.
 */
export function ProductCard({ product, priority = false }: { product: ProductCardData; priority?: boolean }) {
  const discount = percentOff(product.mrpPaise, product.piecePricePaise);
  const cartonSaving = product.cartonPricePaise && product.cartonUnits
    ? lotSavingPercent(product.piecePricePaise, product.cartonPricePaise, product.cartonUnits)
    : 0;
  const outOfStock = !product.inStock;

  return (
    <article className="product-card">
      <Link href={`/products/${product.slug}`} className="product-media" aria-label={product.name}>
        {product.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={mediaUrl(product.image.objectKey) ?? ''}
            alt={product.image.altText || product.name}
            loading={priority ? 'eager' : 'lazy'}
            decoding="async"
            width={400}
            height={400}
          />
        ) : (
          <div className="placeholder" aria-hidden="true">
            <Icon name="package" size={40} />
          </div>
        )}
        {product.lowStock && product.inStock ? <span className="badge-stock">Only {product.stockQuantity} left</span> : null}
        {!product.inStock ? <span className="badge-stock" style={{ color: '#b91c1c' }}>Out of stock</span> : null}
        {product.isFeatured ? <span className="badge-flag">Featured</span> : null}
      </Link>

      <div className="product-body">
        {product.brand ? <span className="product-brand">{product.brand.name}</span> : null}
        <h3 className="product-name">
          <Link href={`/products/${product.slug}`}>{product.name}</Link>
        </h3>
        <span className="product-pack">
          {product.packSize ? `${product.packSize} · ` : ''}per {product.unitLabel}
        </span>

        <div className="product-price-row">
          <span className="product-price">{money(product.piecePricePaise)}</span>
          {discount > 0 ? (
            <>
              <span className="product-mrp">{money(product.mrpPaise)}</span>
              <span className="tag tag-green">{discount}% off</span>
            </>
          ) : null}
        </div>

        {product.cartonPricePaise && product.cartonUnits ? (
          <span className="product-unit">
            Peti of {product.cartonUnits}: <strong style={{ color: 'var(--navy)' }}>{money(product.cartonPricePaise)}</strong>
            {cartonSaving > 0 ? <span className="tag tag-orange" style={{ marginLeft: 6 }}>save {cartonSaving}%</span> : null}
          </span>
        ) : null}

        <div className="product-meta">
          {product.minimumQuantity > 1 ? <span className="tag tag-grey">Min {product.minimumQuantity} pcs</span> : null}
          {product.category ? <span className="tag tag-navy">{product.category.name}</span> : null}
        </div>

        <Link
          href={`/products/${product.slug}`}
          className="btn btn-sm btn-light btn-block"
          style={{ marginTop: 9 }}
          aria-disabled={outOfStock}
        >
          {outOfStock ? 'View product' : 'View wholesale prices'}
        </Link>
      </div>
    </article>
  );
}

export function ProductGrid({ products }: { products: ProductCardData[] }) {
  return (
    <div className="product-grid">
      {products.map((product, index) => <ProductCard key={product.id} product={product} priority={index < 4} />)}
    </div>
  );
}

export function ProductCardSkeleton() {
  return (
    <div className="skeleton-card" aria-hidden="true">
      <div className="skeleton skeleton-media" />
      <div style={{ paddingBottom: 14 }}>
        <div className="skeleton skeleton-line" style={{ width: '40%' }} />
        <div className="skeleton skeleton-line" style={{ width: '85%' }} />
        <div className="skeleton skeleton-line" style={{ width: '55%' }} />
      </div>
    </div>
  );
}
