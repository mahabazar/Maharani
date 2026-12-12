import Link from 'next/link';
import { Icon } from '../components/icon';

export default function NotFound() {
  return (
    <div className="container-page" style={{ paddingTop: 48, paddingBottom: 48 }}>
      <div className="empty-state" style={{ padding: '60px 24px', maxWidth: 560, margin: '0 auto' }}>
        <span className="empty-icon"><Icon name="search" size={22} /></span>
        <h3>We could not find that page</h3>
        <p>The page may have moved, or the product is no longer part of the catalogue.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <Link href="/products" className="btn btn-primary btn-sm">Browse products</Link>
          <Link href="/" className="btn btn-light btn-sm">Go to homepage</Link>
        </div>
      </div>
    </div>
  );
}
