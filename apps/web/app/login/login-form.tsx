'use client';

import Link from 'next/link';
import { FormEvent, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { guestCartStore } from '../../lib/guest-cart';
import { mergeGuestCart } from '../../lib/merge-cart';

export default function LoginForm() {
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const router = useRouter();
  const params = useSearchParams();
  const reason = params.get('reason');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: form.get('email'), password: form.get('password') }),
      });
      const result = await response.json() as { error?: string; user?: { role?: string } };
      if (!response.ok) throw new Error(result.error ?? 'Unable to sign in.');
      await mergeGuestCart(guestCartStore.read());
      const requested = params.get('next');
      const destination = requested?.startsWith('/') && !requested.startsWith('//') ? requested : result.user?.role === 'admin' ? '/admin' : '/account';
      router.replace(destination);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to sign in.');
    } finally {
      setPending(false);
    }
  }

  return <form onSubmit={submit} style={{ width: '100%', maxWidth: 420, padding: 28, background: 'white', border: '1px solid var(--line)', borderRadius: 14 }}>
    <label style={{ display: 'block', marginBottom: 16, fontSize: 13, fontWeight: 600 }}>Email address<input name="email" type="email" autoComplete="username" required maxLength={254} style={inputStyle} /></label>
    <label style={{ display: 'block', marginBottom: 18, fontSize: 13, fontWeight: 600 }}>Password<input name="password" type="password" autoComplete="current-password" required maxLength={128} style={inputStyle} /></label>
    {reason === 'admin-required' && <p role="status" style={{ color: '#9b4d13', fontSize: 13 }}>Sign in with an administrator account to access that page.</p>}
    {reason === 'auth-unavailable' && <p role="status" style={{ color: '#9b4d13', fontSize: 13 }}>Authentication is temporarily unavailable. Start the local API and try again.</p>}
    {reason === 'sign-in-to-order' && <p role="status" style={{ color: '#1e40af', fontSize: 13 }}>Sign in to place your order. Your cart is saved on this device.</p>}
    {error && <p role="alert" style={{ color: '#ad2d20', fontSize: 13 }}>{error}</p>}
    <button type="submit" disabled={pending} style={{ width: '100%', padding: 12, border: 0, borderRadius: 9, background: 'var(--orange)', color: 'white', fontWeight: 700, cursor: pending ? 'wait' : 'pointer' }}>{pending ? 'Signing in…' : 'Sign in securely'}</button>
    <p style={{ color: 'var(--muted)', fontSize: 12, lineHeight: 1.6 }}>
      No OTP. Account access is protected by your password and a secure session.
      New here? <Link href="/register" style={{ fontWeight: 600, color: 'var(--orange-deep)' }}>Create a business account</Link>.
    </p>
  </form>;
}

const inputStyle: React.CSSProperties = { display: 'block', width: '100%', marginTop: 7, padding: 12, border: '1px solid var(--line)', borderRadius: 8, background: 'white' };
