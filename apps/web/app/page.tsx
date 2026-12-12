import Link from 'next/link';
import { Icon } from '../components/icon';
import { ProductGrid } from '../components/product-card';
import { apiGetSafe } from '../lib/api';
import { mediaUrl } from '../lib/format';
import { PincodeCheckClient } from '../components/pincode-check';
import type { CategorySummary, ProductCard as ProductCardData, BrandSummary } from '@shared/index';

interface Storefront {
  counts: { products: number; categories: number; brands: number };
  featured: ProductCardData[];
  bestSellers: ProductCardData[];
  banners: { id: string; title: string; objectKey: string; destinationPath: string | null }[];
}

interface CategoryList { items: CategorySummary[] }
interface BrandList { items: BrandSummary[] }

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [storefront, categories, brands] = await Promise.all([
    apiGetSafe<Storefront>('/api/storefront'),
    apiGetSafe<CategoryList>('/api/categories'),
    apiGetSafe<BrandList>('/api/brands'),
  ]);

  const counts = storefront?.counts ?? { products: 0, categories: 0, brands: 0 };
  const featured = storefront?.featured ?? [];
  const bestSellers = storefront?.bestSellers ?? [];
  const banners = storefront?.banners ?? [];
  const topCategories = (categories?.items ?? []).filter((category) => (category.productCount ?? 0) > 0).slice(0, 8);
  const topBrands = (brands?.items ?? []).filter((brand) => (brand.productCount ?? 0) > 0).slice(0, 10);
  const isEmptyCatalog = counts.products === 0;

  return (
    <div className="container-page" style={{ paddingBottom: 24 }}>
      {/* ---------------------------------- hero --------------------------------- */}
      <section className="hero" style={{ marginTop: 16 }} aria-labelledby="hero-title">
        <div className="hero-copy">
          <span className="hero-eyebrow"><Icon name="store" size={13} /> Wholesale for Gaya retailers</span>
          <h1 id="hero-title">Stock your shop at honest wholesale prices.</h1>
          <p>
            Browse the full catalogue with clear piece, box and peti pricing, order the quantity your
            shop actually needs, and pay cash on delivery — inside Gaya, Bihar.
          </p>
          <div className="hero-actions">
            <Link href="/products" className="btn btn-primary btn-lg">
              Start buying wholesale <Icon name="arrow-right" size={16} />
            </Link>
            <Link href="/register" className="btn btn-outline-light btn-lg">Create a business account</Link>
          </div>
          <div className="hero-facts">
            <div className="hero-fact"><b>{counts.products}</b><span>Products listed</span></div>
            <div className="hero-fact"><b>{counts.brands}</b><span>Brands</span></div>
            <div className="hero-fact"><b>COD</b><span>Cash on delivery</span></div>
            <div className="hero-fact"><b>Gaya only</b><span>Serviceable pincodes</span></div>
          </div>
        </div>
      </section>

      {/* ------------------------------ delivery check --------------------------- */}
      <section className="card card-pad" style={{ marginTop: 14 }} aria-labelledby="pincode-title">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center', justifyContent: 'space-between' }}>
          <div>
            <h2 id="pincode-title" style={{ margin: 0, font: '600 16px/1.3 var(--font-display)', color: 'var(--navy)' }}>
              Do we deliver to your shop?
            </h2>
            <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--muted)' }}>
              We deliver only to the Gaya areas enabled by our team. Check your pincode before ordering.
            </p>
          </div>
          <PincodeCheckClient />
        </div>
      </section>

      {/* ---------------------------- promotional banners ------------------------ */}
      {banners.length > 0 ? (
        <section className="section" aria-label="Promotions">
          <div style={{ display: 'grid', gap: 12, gridTemplateColumns: banners.length > 1 ? 'repeat(auto-fit, minmax(280px, 1fr))' : '1fr' }}>
            {banners.map((banner) => (
              <Link
                key={banner.id}
                href={banner.destinationPath || '/products'}
                className="card"
                style={{ overflow: 'hidden', position: 'relative', minHeight: 140, display: 'grid', alignItems: 'end' }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl(banner.objectKey) ?? ''} alt={banner.title} loading="lazy" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />
                <span
                  style={{
                    position: 'relative', padding: '14px 16px', color: '#fff', fontWeight: 600, fontSize: 15,
                    background: 'linear-gradient(to top, rgb(15 23 42 / .82), transparent)',
                  }}
                >
                  {banner.title}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* ----------------------------- featured categories ---------------------- */}
      <section className="section" aria-labelledby="categories-title">
        <div className="section-head">
          <div>
            <h2 id="categories-title">Shop by category</h2>
            <p>Everything your shelves need, organised the way a shopkeeper thinks.</p>
          </div>
          <Link href="/categories" className="section-link">All categories <Icon name="chevron-right" size={14} /></Link>
        </div>
        {topCategories.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 10 }}>
            {topCategories.map((category) => (
              <Link key={category.id} href={`/categories/${category.slug}`} className="card" style={{ padding: 14, display: 'grid', gap: 8, alignContent: 'start' }}>
                <span style={{ width: 38, height: 38, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--orange-soft)', color: 'var(--orange-deep)' }}>
                  <Icon name="grid" size={18} />
                </span>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy)' }}>{category.name}</span>
                <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{category.productCount} products</span>
              </Link>
            ))}
          </div>
        ) : (
          <EmptyCatalog
            title="Categories will appear here"
            body="Our team is adding the first categories to the catalogue. Nothing is shown until real products are available."
            cta={{ href: '/categories', label: 'Browse categories' }}
          />
        )}
      </section>

      {/* ------------------------------ featured products ----------------------- */}
      {featured.length > 0 ? (
        <section className="section" aria-labelledby="featured-title">
          <div className="section-head">
            <div>
              <h2 id="featured-title">Featured for wholesale</h2>
              <p>Hand-picked products with clear piece and peti pricing.</p>
            </div>
            <Link href="/products?featured=1" className="section-link">See all <Icon name="chevron-right" size={14} /></Link>
          </div>
          <ProductGrid products={featured} />
        </section>
      ) : null}

      {/* ------------------------------- best sellers -------------------------- */}
      {bestSellers.length > 0 ? (
        <section className="section" aria-labelledby="best-title">
          <div className="section-head">
            <div>
              <h2 id="best-title">Best sellers</h2>
              <p>Products other Gaya retailers reorder the most.</p>
            </div>
            <Link href="/products?sort=newest" className="section-link">Shop all <Icon name="chevron-right" size={14} /></Link>
          </div>
          <ProductGrid products={bestSellers} />
        </section>
      ) : (
        <section className="section" aria-labelledby="best-title">
          <div className="section-head">
            <div>
              <h2 id="best-title">Best sellers</h2>
              <p>This section fills in automatically once real orders start arriving.</p>
            </div>
          </div>
          <EmptyCatalog
            title="No best sellers yet"
            body="We only show best sellers after real customer orders. No invented rankings, no fake reviews."
            cta={{ href: '/products', label: 'Browse catalogue' }}
          />
        </section>
      )}

      {/* -------------------------------- brands ------------------------------- */}
      {topBrands.length > 0 ? (
        <section className="section" aria-labelledby="brands-title">
          <div className="section-head">
            <div>
              <h2 id="brands-title">Brands in stock</h2>
              <p>Order your regular brands without the market trip.</p>
            </div>
            <Link href="/brands" className="section-link">All brands <Icon name="chevron-right" size={14} /></Link>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 }}>
            {topBrands.map((brand) => (
              <Link key={brand.id} href={`/brands/${brand.slug}`} className="card" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ width: 34, height: 34, borderRadius: 8, display: 'grid', placeItems: 'center', background: '#f1f5f9', color: 'var(--navy)' }}>
                  <Icon name="tag" size={16} />
                </span>
                <span style={{ display: 'grid' }}>
                  <strong style={{ fontSize: 13.5, color: 'var(--navy)' }}>{brand.name}</strong>
                  <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>{brand.productCount} products</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* -------------------------- wholesale benefits ------------------------- */}
      <section className="section" aria-labelledby="benefits-title">
        <div className="section-head">
          <div>
            <h2 id="benefits-title">Built for the way shops actually buy</h2>
            <p>Clear rules, validated totals, and no surprises at delivery.</p>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12 }}>
          <Benefit icon="box" title="Piece, box or peti" body="Every product shows each pack option with the pieces inside, so you know exactly what arrives." />
          <Benefit icon="rupee" title="Server-validated totals" body="Prices, discounts and MOQ are recalculated on our servers at checkout. What you see is what you pay." />
          <Benefit icon="truck" title="Gaya-only delivery" body="We deliver only to pincodes enabled by our team. Check delivery before you order." />
          <Benefit icon="shield" title="Cash on delivery" body="Pay when the goods reach your shop. No card, no online payment, no hidden charges." />
        </div>
      </section>

      {/* --------------------------- business information --------------------- */}
      <section className="section card card-pad" aria-labelledby="business-title">
        <div style={{ display: 'grid', gap: 24, gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
          <div>
            <h2 id="business-title" style={{ margin: 0, font: '600 20px/1.25 var(--font-display)', color: 'var(--navy)' }}>
              A wholesale partner for Gaya businesses
            </h2>
            <p style={{ margin: '10px 0 0', fontSize: 13.5, color: '#475569', lineHeight: 1.7 }}>
              Maharani Mart is a B2B wholesale marketplace for FMCG goods. Retailers, kirana shops and
              small businesses place orders directly on the website and pay cash on delivery.
              Read the full rules on our wholesale pricing, delivery and returns policies.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 16 }}>
              <Link href="/wholesale" className="btn btn-light btn-sm">How wholesale pricing works</Link>
              <Link href="/delivery" className="btn btn-light btn-sm">Delivery areas</Link>
            </div>
          </div>
          <div style={{ display: 'grid', gap: 10 }}>
            <InfoRow icon="check" label="Ordering" value="Directly on this website — no OTP, no WhatsApp" />
            <InfoRow icon="rupee" label="Payment" value="Cash on delivery only" />
            <InfoRow icon="pin" label="Delivery" value="Configured areas of Gaya, Bihar" />
            <InfoRow icon="package" label="Catalogue" value="Managed live by the Maharani Mart team" />
          </div>
        </div>
      </section>

      {isEmptyCatalog ? (
        <section className="section" aria-labelledby="empty-title">
          <div className="empty-state" style={{ padding: '48px 24px' }}>
            <span className="empty-icon"><Icon name="package" size={22} /></span>
            <h3 id="empty-title">The catalogue is being prepared</h3>
            <p>
              Maharani Mart has not published products yet. As soon as the team adds real products with
              verified wholesale pricing, they will appear here — with no demo items in the meantime.
            </p>
            <Link href="/register" className="btn btn-primary btn-sm" style={{ marginTop: 6 }}>Create your business account</Link>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Benefit({ icon, title, body }: { icon: 'box' | 'rupee' | 'truck' | 'shield'; title: string; body: string }) {
  return (
    <article className="card" style={{ padding: 18 }}>
      <span style={{ width: 38, height: 38, borderRadius: 10, display: 'grid', placeItems: 'center', background: 'var(--orange-soft)', color: 'var(--orange-deep)' }}>
        <Icon name={icon} size={18} />
      </span>
      <h3 style={{ margin: '12px 0 6px', font: '600 15px/1.3 var(--font-display)', color: 'var(--navy)' }}>{title}</h3>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)', lineHeight: 1.6 }}>{body}</p>
    </article>
  );
}

function InfoRow({ icon, label, value }: { icon: 'check' | 'rupee' | 'pin' | 'package'; label: string; value: string }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', background: '#fafaf9', borderRadius: 10 }}>
      <span style={{ color: 'var(--orange-deep)', marginTop: 2 }}><Icon name={icon} size={16} /></span>
      <span style={{ display: 'grid', gap: 1 }}>
        <strong style={{ fontSize: 12, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--muted)' }}>{label}</strong>
        <span style={{ fontSize: 13.5, color: 'var(--navy)' }}>{value}</span>
      </span>
    </div>
  );
}

function EmptyCatalog({ title, body, cta }: { title: string; body: string; cta?: { href: string; label: string } }) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><Icon name="package" size={20} /></span>
      <h3>{title}</h3>
      <p>{body}</p>
      {cta ? <Link href={cta.href} className="btn btn-light btn-sm">{cta.label}</Link> : null}
    </div>
  );
}

