'use client';

import Link from 'next/link';
import { Icon } from '../components/icon';

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="container-page" style={{ paddingTop: 48, paddingBottom: 48 }}>
      <div className="empty-state" style={{ padding: '60px 24px', maxWidth: 560, margin: '0 auto' }}>
        <span className="empty-icon" style={{ background: '#fef2f2', color: '#b91c1c' }}><Icon name="alert" size={22} /></span>
        <h3>Something went wrong</h3>
        <p>This page could not be loaded. Please retry — if the problem continues, try again shortly.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={reset}>Try again</button>
          <Link href="/" className="btn btn-light btn-sm">Go to homepage</Link>
        </div>
      </div>
    </div>
  );
}
