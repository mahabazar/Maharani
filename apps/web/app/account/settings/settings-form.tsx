'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';

export function SettingsForm({ profile, email }: { profile: { businessName: string; contactName: string; phone: string } | null; email: string }) {
  const router = useRouter();
  const [form, setForm] = useState({
    contactName: profile?.contactName ?? '',
    businessName: profile?.businessName ?? '',
    phone: profile?.phone ?? '',
  });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState<'profile' | 'password' | null>(null);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setErrors({});
    if (form.contactName.trim().length < 2) { setErrors({ contactName: 'Enter the contact person name.' }); return; }
    if (!/^[0-9]{10}$/u.test(form.phone.trim())) { setErrors({ phone: 'Enter a valid 10-digit mobile number.' }); return; }
    setPending('profile');
    try {
      const response = await fetch('/api/customer/profile', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ ...form, contactName: form.contactName.trim(), phone: form.phone.trim() }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setErrors(result.fields ?? {}); setError(result.error ?? 'Could not save your profile.'); return; }
      setMessage('Profile updated.');
      router.refresh();
    } catch {
      setError('Network problem — please try again.');
    } finally {
      setPending(null);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');
    setErrors({});
    if (passwords.newPassword.length < 12) { setErrors({ newPassword: 'Use at least 12 characters.' }); return; }
    if (passwords.newPassword !== passwords.confirm) { setErrors({ confirm: 'Both passwords must match.' }); return; }
    setPending('password');
    try {
      const response = await fetch('/api/customer/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ currentPassword: passwords.currentPassword, newPassword: passwords.newPassword }),
      });
      const result = await response.json() as { error?: string; fields?: Record<string, string> };
      if (!response.ok) { setErrors(result.fields ?? {}); setError(result.error ?? 'Could not change your password.'); return; }
      setMessage('Password changed. Other devices have been signed out.');
      setPasswords({ currentPassword: '', newPassword: '', confirm: '' });
    } catch {
      setError('Network problem — please try again.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="stack-4">
      <header>
        <h1 style={{ margin: 0, font: '600 clamp(21px,2.6vw,27px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>Account settings</h1>
        <p style={{ margin: '5px 0 0', fontSize: 13.5, color: 'var(--muted)' }}>Update your business details and password.</p>
      </header>

      <div aria-live="polite">
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={15} /><span>{message}</span></p> : null}
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={15} /><span>{error}</span></p> : null}
      </div>

      <form onSubmit={saveProfile} className="card card-pad" style={{ display: 'grid', gap: 14 }} noValidate>
        <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Business profile</h2>
        <div className="field">
          <label htmlFor="email">Email address</label>
          <input id="email" className="input" value={email} readOnly disabled />
          <span className="hint">Contact support to change the email on your account.</span>
        </div>
        <div className="field-row cols-2">
          <div className="field">
            <label htmlFor="contactName">Contact person <span aria-hidden="true">*</span></label>
            <input id="contactName" className="input" value={form.contactName} onChange={(event) => setForm({ ...form, contactName: event.target.value })} aria-invalid={!!errors.contactName} maxLength={80} />
            {errors.contactName ? <span className="error-text">{errors.contactName}</span> : null}
          </div>
          <div className="field">
            <label htmlFor="businessName">Business / shop name</label>
            <input id="businessName" className="input" value={form.businessName} onChange={(event) => setForm({ ...form, businessName: event.target.value })} maxLength={120} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="phone">Mobile number <span aria-hidden="true">*</span></label>
          <input id="phone" className="input" inputMode="numeric" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value.replace(/\D/gu, '').slice(0, 10) })} aria-invalid={!!errors.phone} />
          {errors.phone ? <span className="error-text">{errors.phone}</span> : null}
        </div>
        <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={pending !== null}>
          {pending === 'profile' ? <span className="spinner" aria-hidden="true" /> : null}
          {pending === 'profile' ? 'Saving…' : 'Save profile'}
        </button>
      </form>

      <form onSubmit={changePassword} className="card card-pad" style={{ display: 'grid', gap: 14 }} noValidate>
        <h2 style={{ margin: 0, font: '600 16px var(--font-display)', color: 'var(--navy)' }}>Change password</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--muted)' }}>
          For your security, all other signed-in devices are signed out when you change your password.
        </p>
        <div className="field">
          <label htmlFor="currentPassword">Current password <span aria-hidden="true">*</span></label>
          <input id="currentPassword" className="input" type="password" autoComplete="current-password" value={passwords.currentPassword} onChange={(event) => setPasswords({ ...passwords, currentPassword: event.target.value })} aria-invalid={!!errors.currentPassword} />
          {errors.currentPassword ? <span className="error-text">{errors.currentPassword}</span> : null}
        </div>
        <div className="field-row cols-2">
          <div className="field">
            <label htmlFor="newPassword">New password <span aria-hidden="true">*</span></label>
            <input id="newPassword" className="input" type="password" autoComplete="new-password" value={passwords.newPassword} onChange={(event) => setPasswords({ ...passwords, newPassword: event.target.value })} aria-invalid={!!errors.newPassword} />
            {errors.newPassword ? <span className="error-text">{errors.newPassword}</span> : <span className="hint">12–128 characters.</span>}
          </div>
          <div className="field">
            <label htmlFor="confirmPassword">Confirm new password <span aria-hidden="true">*</span></label>
            <input id="confirmPassword" className="input" type="password" autoComplete="new-password" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} aria-invalid={!!errors.confirm} />
            {errors.confirm ? <span className="error-text">{errors.confirm}</span> : null}
          </div>
        </div>
        <button type="submit" className="btn btn-dark" style={{ justifySelf: 'start' }} disabled={pending !== null}>
          {pending === 'password' ? <span className="spinner" aria-hidden="true" /> : null}
          {pending === 'password' ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </div>
  );
}
