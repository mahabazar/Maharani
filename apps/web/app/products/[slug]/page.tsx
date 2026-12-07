import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Icon } from '../../../components/icon';
import { ProductCard } from '../../../components/product-card';
import { AddToCart } from '../../../components/add-to-cart';
import { apiGetSafe } from '../../../lib/api';
import { mediaUrl, money, percentOff, lotSavingPercent } from '../../../lib/format';
import type { ProductDetail } from '@shared/index';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const product = await apiGetSafe<ProductDetail>(`/api/products/${encodeURIComponent(slug)}`);
  if (!product) return { title: 'Product not found' };
  const description = product.description
    ? product.description.slice(0, 155)
    : `${product.name} at wholesale prices${product.packSize ? ` — ${product.packSize}` : ''}. Cash on delivery in Gaya, Bihar.`;
  return {
    title: product.name,
    description,
    openGraph: {
      title: product.name,
      description,
      images: product.image ? [{ url: mediaUrl(product.image.objectKey) ?? '' }] : undefined,
    },
  };
}

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const product = await apiGetSafe<ProductDetail>(`/api/products/${encodeURIComponent(slug)}`);
  if (!product) notFound();

  const discount = percentOff(product.mrpPaise, product.piecePricePaise);
  const cartonSaving = product.cartonPricePaise && product.cartonUnits
    ? lotSavingPercent(product.piecePricePaise, product.cartonPricePaise, product.cartonUnits)
    : 0;

  const options = [
    {
      mode: 'piece' as const,
      label: 'Single piece',
      sublabel: `1 ${product.unitLabel}`,
      price: product.piecePricePaise,
      units: 1,
      enabled: product.piecePricePaise > 0,
    },
    ...(product.boxPricePaise && product.boxUnits ? [{
      mode: 'box' as const,
      label: 'Box',
      sublabel: `${product.boxUnits} ${product.unitLabel}s per box`,
      price: product.boxPricePaise,
      units: product.boxUnits,
      enabled: true,
    }] : []),
    ...(product.cartonPricePaise && product.cartonUnits ? [{
      mode: 'carton' as const,
      label: 'Carton / peti',
      sublabel: `${product.cartonUnits} ${product.unitLabel}s per carton`,
      price: product.cartonPricePaise,
      units: product.cartonUnits,
      enabled: true,
    }] : []),
  ];

  return (
    <div className="container-page" style={{ paddingTop: 20 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 14, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <Link href="/">Home</Link><span aria-hidden="true">/</span>
        <Link href="/products">Products</Link>
        {product.category ? (<><span aria-hidden="true">/</span><Link href={`/categories/${product.category.slug}`}>{product.category.name}</Link></>) : null}
        <span aria-hidden="true">/</span><span style={{ color: 'var(--navy)' }}>{product.name}</span>
      </nav>

      <div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', alignItems: 'start' }}>
        {/* gallery */}
        <div style={{ display: 'grid', gap: 10 }}>
          <div className="card" style={{ overflow: 'hidden', aspectRatio: '1 / 1', display: 'grid', placeItems: 'center', background: '#f8f7f5' }}>
            {product.images.length > 0 ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={mediaUrl(product.images[0].objectKey) ?? ''} alt={product.images[0].altText || product.name} width={800} height={800} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <div style={{ color: '#cbd5e1', display: 'grid', placeItems: 'center', gap: 8 }}>
                <Icon name="package" size={64} />
                <span style={{ fontSize: 12.5 }}>Product image coming soon</span>
              </div>
            )}
          </div>
          {product.images.length > 1 ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))', gap: 8 }}>
              {product.images.slice(1, 6).map((image) => (
                <div key={image.id} className="card" style={{ overflow: 'hidden', aspectRatio: '1/1' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mediaUrl(image.objectKey) ?? ''} alt={image.altText || product.name} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* buy box */}
        <div style={{ display: 'grid', gap: 14 }}>
          {product.brand ? (
            <Link href={`/brands/${product.brand.slug}`} className="product-brand" style={{ color: 'var(--orange-deep)' }}>{product.brand.name}</Link>
          ) : null}
          <h1 style={{ margin: 0, font: '600 clamp(21px,2.6vw,28px)/1.25 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>
            {product.name}
          </h1>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="tag tag-grey">SKU {product.sku}</span>
            {product.packSize ? <span className="tag tag-grey">{product.packSize}</span> : null}
            {product.inStock ? (
              product.lowStock
                ? <span className="tag tag-orange">Only {product.stockQuantity} in stock</span>
                : <span className="tag tag-green">In stock</span>
            ) : <span className="tag tag-red">Out of stock</span>}
            {product.minimumQuantity > 1 ? <span className="tag tag-navy">Min order {product.minimumQuantity} pcs</span> : null}
          </div>

          <div className="card card-pad" style={{ display: 'grid', gap: 14 }}>
            <div>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', textTransform: 'uppercase', color: 'var(--muted)' }}>
                Wholesale piece price
              </span>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, marginTop: 4, flexWrap: 'wrap' }}>
                <strong style={{ font: '600 30px/1 var(--font-display)', color: 'var(--navy)' }}>{money(product.piecePricePaise)}</strong>
                <span style={{ fontSize: 13, color: 'var(--muted)' }}>per {product.unitLabel}</span>
                {discount > 0 ? (
                  <>
                    <span style={{ fontSize: 14, color: '#94a3b8', textDecoration: 'line-through' }}>MRP {money(product.mrpPaise)}</span>
                    <span className="tag tag-green">{discount}% below MRP</span>
                  </>
                ) : null}
              </div>
            </div>

            {options.length > 1 ? (
              <div style={{ display: 'grid', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy)' }}>Buy by pack size</span>
                <div style={{ display: 'grid', gap: 6 }}>
                  {options.filter((option) => option.enabled).map((option) => (
                    <div key={option.mode} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '9px 12px', border: '1px solid var(--line)', borderRadius: 9, background: '#fcfcfb' }}>
                      <span style={{ display: 'grid', gap: 1 }}>
                        <strong style={{ fontSize: 13, color: 'var(--navy)' }}>{option.label}</strong>
                        <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{option.sublabel} · {money(Math.round(option.price / option.units))} / {product.unitLabel}</span>
                      </span>
                      <strong style={{ fontSize: 14, color: 'var(--navy)' }}>{money(option.price)}</strong>
                    </div>
                  ))}
                </div>
                {cartonSaving > 0 ? (
                  <p className="alert alert-success" style={{ margin: 0 }}>
                    <Icon name="percent" size={15} />
                    <span>Best value: a carton saves about {cartonSaving}% versus buying the same pieces individually.</span>
                  </p>
                ) : null}
              </div>
            ) : null}

            <AddToCart
              productId={product.id}
              productName={product.name}
              stockQuantity={product.stockQuantity}
              minimumQuantity={product.minimumQuantity}
              unitLabel={product.unitLabel}
              options={options.filter((option) => option.enabled).map((option) => ({
                mode: option.mode, label: option.label, sublabel: option.sublabel, pricePaise: option.price, units: option.units,
              }))}
            />

            <div style={{ display: 'grid', gap: 8, paddingTop: 4 }}>
              <Assurance icon="truck" text="Cash on delivery — pay only when goods reach your shop" />
              <Assurance icon="pin" text="Delivered only to enabled Gaya pincodes" />
              <Assurance icon="shield" text="Totals are re-verified on our servers before the order is placed" />
            </div>
          </div>

          {product.offers.length > 0 ? (
            <div className="card card-pad">
              <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>Running offers</h2>
              <ul style={{ margin: '10px 0 0', paddingLeft: 18, display: 'grid', gap: 6, fontSize: 13, color: '#475569' }}>
                {product.offers.map((offer) => (
                  <li key={offer.id}>
                    <strong style={{ color: 'var(--navy)' }}>{offer.name}</strong>
                    {' — '}
                    {offer.offerType === 'percentage' ? `${(offer.value / 100).toFixed(offer.value % 100 === 0 ? 0 : 2)}% off` : `${money(offer.value)} off per piece`}
                    {offer.minQuantity > 0 ? ` on ${offer.minQuantity}+ pieces` : ''}
                    {offer.cartonOnly ? ' (carton orders only)' : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>

      {/* description & specs */}
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', marginTop: 26 }}>
        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Product details</h2>
          <p style={{ margin: '10px 0 0', fontSize: 13.5, color: '#475569', lineHeight: 1.7, whiteSpace: 'pre-line' }}>
            {product.description || 'The Maharani Mart team has not added a description for this product yet.'}
          </p>
        </section>
        <section className="card card-pad">
          <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Packing &amp; pricing</h2>
          <dl style={{ margin: '10px 0 0', display: 'grid', gap: 8, fontSize: 13 }}>
            <Spec label="Unit" value={product.unitLabel} />
            <Spec label="Pack size" value={product.packSize || '—'} />
            <Spec label="Pieces per box" value={product.boxUnits ? String(product.boxUnits) : 'Not sold by box'} />
            <Spec label="Pieces per carton" value={product.cartonUnits ? String(product.cartonUnits) : 'Not sold by carton'} />
            <Spec label="Minimum order" value={`${product.minimumQuantity} ${product.unitLabel}${product.minimumQuantity === 1 ? '' : 's'}`} />
            {product.barcode ? <Spec label="Barcode" value={product.barcode} /> : null}
            <Spec label="Category" value={product.category?.name ?? '—'} />
          </dl>
        </section>
      </div>

      {product.related.length > 0 ? (
        <section className="section" aria-labelledby="related-title">
          <div className="section-head">
            <div><h2 id="related-title">More from this category</h2></div>
          </div>
          <div className="product-grid">
            {product.related.map((item) => <ProductCard key={item.id} product={item} />)}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Assurance({ icon, text }: { icon: 'truck' | 'pin' | 'shield'; text: string }) {
  return (
    <p style={{ margin: 0, display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12.5, color: 'var(--muted)' }}>
      <span style={{ color: 'var(--orange-deep)', marginTop: 1 }}><Icon name={icon} size={15} /></span>
      {text}
    </p>
  );
}

function Spec({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, paddingBottom: 7, borderBottom: '1px solid #f1f5f9' }}>
      <dt style={{ color: 'var(--muted)' }}>{label}</dt>
      <dd style={{ margin: 0, fontWeight: 500, color: 'var(--navy)', textAlign: 'right' }}>{value}</dd>
    </div>
  );
}
