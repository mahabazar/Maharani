import Link from 'next/link';
import { Icon } from './icon';

export interface FooterBusiness {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  supportHours: string;
  gstin: string;
}

export function SiteFooter({ business }: { business: FooterBusiness }) {
  return (
    <footer className="site-footer">
      <div className="container-page">
        <div className="footer-grid">
          <div className="footer-brand">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="brand-mark" aria-hidden="true">M</span>
              <span className="brand-name">
                {business.name}
                <span className="brand-sub">{business.tagline || 'Wholesale for business'}</span>
              </span>
            </div>
            <p className="footer-note">
              A wholesale-first storefront for retailers, kirana shops and businesses in Gaya, Bihar.
              Transparent piece and peti pricing, cash on delivery, and delivery only to the areas we serve.
            </p>
            <ul style={{ marginTop: 16, display: 'grid', gap: 8 }}>
              {business.phone ? (
                <li style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                  <Icon name="phone" size={15} /> <a href={`tel:${business.phone}`}>{business.phone}</a>
                </li>
              ) : null}
              {business.email ? (
                <li style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                  <Icon name="mail" size={15} /> <a href={`mailto:${business.email}`}>{business.email}</a>
                </li>
              ) : null}
              {business.address ? (
                <li style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13 }}>
                  <Icon name="pin" size={15} /> <span>{business.address}</span>
                </li>
              ) : null}
              {business.supportHours ? (
                <li style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                  <Icon name="clock" size={15} /> <span>{business.supportHours}</span>
                </li>
              ) : null}
            </ul>
          </div>

          <div>
            <h4>Shop</h4>
            <ul>
              <li><Link href="/products">All products</Link></li>
              <li><Link href="/categories">Categories</Link></li>
              <li><Link href="/brands">Brands</Link></li>
              <li><Link href="/cart">Wholesale cart</Link></li>
            </ul>
          </div>

          <div>
            <h4>Your account</h4>
            <ul>
              <li><Link href="/login">Sign in</Link></li>
              <li><Link href="/register">Create an account</Link></li>
              <li><Link href="/account/orders">Order history</Link></li>
              <li><Link href="/account/addresses">Delivery addresses</Link></li>
            </ul>
          </div>

          <div>
            <h4>Policies</h4>
            <ul>
              <li><Link href="/policies/wholesale">Wholesale pricing</Link></li>
              <li><Link href="/policies/delivery">Delivery &amp; pincodes</Link></li>
              <li><Link href="/policies/returns">Returns &amp; cancellation</Link></li>
              <li><Link href="/policies/privacy">Privacy</Link></li>
              <li><Link href="/policies/terms">Terms of service</Link></li>
            </ul>
          </div>
        </div>

        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} {business.name}. All rights reserved.</span>
          <span>
            {business.gstin ? `GSTIN ${business.gstin} · ` : ''}
            Cash on delivery · Delivery in Gaya, Bihar only
          </span>
        </div>
      </div>
    </footer>
  );
}
