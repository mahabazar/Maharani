'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../components/icon';
import { guestCartStore } from '../../lib/guest-cart';
import { mergeGuestCart } from '../../lib/merge-cart';

export function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [fields, setFields] = useState({ contactName: '', businessName: '', phone: '', email: '', password: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [pending, setPending] = useState(false);

  function update(key: keyof typeof fields, value: string) {
    setFields((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: '' }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setFormError('');
    const nextErrors: Record<string, string> = {};
    if (fields.contactName.trim().length < 2) nextErrors.contactName = 'Enter the contact person name.';
    if (!/^[0-9]{10}$/u.test(fields.phone.trim())) nextErrors.phone = 'Enter a valid 10-digit mobile number.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(fields.email.trim())) nextErrors.email = 'Enter a valid email address.';
    if (fields.password.length < 12) nextErrors.password = 'Use at least 12 characters.';
    if (fields.password !== fields.confirm) nextErrors.confirm = 'Both passwords must match.';
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    setPending(true);
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          email: fields.email.trim(),
          password: fields.password,
          contactName: fields.contactName.trim(),
          businessName: fields.businessName.trim(),
          phone: fields.phone.trim(),
        }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) {
        setErrors(result.fields ?? {});
        setFormError(result.error ?? 'Could not create your account.');
        return;
      }
      await mergeGuestCart(guestCartStore.read());
      const next = params.get('next');
      const destination = next && next.startsWith('/') && !next.startsWith('//') ? next : '/account';
      router.replace(destination);
      router.refresh();
    } catch {
      setFormError('Network problem — please check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="card card-pad" style={{ display: 'grid', gap: 14 }} noValidate>
      <div>
        <h2 style={{ margin: 0, font: '600 19px var(--font-display)', color: 'var(--navy)' }}>Create account</h2>
        <p style={{ margin: '4px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>Already registered? <Link href="/login" style={{ color: 'var(--orange-deep)', fontWeight: 600 }}>Sign in</Link></p>
      </div>

      <div className="field">
        <label htmlFor="contactName">Contact person <span aria-hidden="true">*</span></label>
        <input id="contactName" className="input" autoComplete="name" value={fields.contactName} onChange={(event) => update('contactName', event.target.value)} aria-invalid={!!errors.contactName} required maxLength={80} />
        {errors.contactName ? <span className="error-text">{errors.contactName}</span> : null}
      </div>

      <div className="field">
        <label htmlFor="businessName">Business / shop name</label>
        <input id="businessName" className="input" autoComplete="organization" value={fields.businessName} onChange={(event) => update('businessName', event.target.value)} maxLength={120} />
        <span className="hint">Optional, but helps us identify your shop on orders.</span>
      </div>

      <div className="field">
        <label htmlFor="phone">Mobile number <span aria-hidden="true">*</span></label>
        <input id="phone" className="input" inputMode="numeric" autoComplete="tel-national" placeholder="10 digits" value={fields.phone} onChange={(event) => update('phone', event.target.value.replace(/\D/gu, '').slice(0, 10))} aria-invalid={!!errors.phone} required />
        {errors.phone ? <span className="error-text">{errors.phone}</span> : null}
      </div>

      <div className="field">
        <label htmlFor="email">Email address <span aria-hidden="true">*</span></label>
        <input id="email" className="input" type="email" autoComplete="email" value={fields.email} onChange={(event) => update('email', event.target.value)} aria-invalid={!!errors.email} required maxLength={254} />
        {errors.email ? <span className="error-text">{errors.email}</span> : null}
      </div>

      <div className="field-row cols-2">
        <div className="field">
          <label htmlFor="password">Password <span aria-hidden="true">*</span></label>
          <input id="password" className="input" type="password" autoComplete="new-password" value={fields.password} onChange={(event) => update('password', event.target.value)} aria-invalid={!!errors.password} required minLength={12} maxLength={128} />
          {errors.password ? <span className="error-text">{errors.password}</span> : <span className="hint">12–128 characters.</span>}
        </div>
        <div className="field">
          <label htmlFor="confirm">Confirm password <span aria-hidden="true">*</span></label>
          <input id="confirm" className="input" type="password" autoComplete="new-password" value={fields.confirm} onChange={(event) => update('confirm', event.target.value)} aria-invalid={!!errors.confirm} required maxLength={128} />
          {errors.confirm ? <span className="error-text">{errors.confirm}</span> : null}
        </div>
      </div>

      {formError ? <p className="alert alert-error" role="alert" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{formError}</span></p> : null}

      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? <span className="spinner" aria-hidden="true" /> : null}
        {pending ? 'Creating account…' : 'Create my account'}
      </button>

      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--muted)', lineHeight: 1.6 }}>
        By creating an account you agree to our <Link href="/policies/terms" style={{ textDecoration: 'underline' }}>terms</Link> and{' '}
        <Link href="/policies/privacy" style={{ textDecoration: 'underline' }}>privacy policy</Link>. No OTP or WhatsApp verification is used.
      </p>
    </form>
  );
}
