import { Suspense } from 'react';
import LoginForm from './login-form';

export default function LoginPage() {
  return <main style={{ minHeight: '100vh', padding: 24, display: 'grid', placeItems: 'center', background: 'var(--paper)' }}>
    <div style={{ width: '100%', maxWidth: 480 }}>
      <a href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 22 }}><span className="brand-mark">M</span><span className="brand-name">Maharani Mart<span className="brand-sub">Wholesale for business</span></span></a>
      <h1 style={{ font: '500 32px Georgia,serif', margin: '4px 0 8px' }}>Welcome back</h1><p style={{ color: 'var(--muted)', margin: '0 0 22px' }}>Sign in to your Maharani Mart account.</p>
      <Suspense fallback={<p>Loading sign-in…</p>}><LoginForm /></Suspense>
    </div>
  </main>;
}
