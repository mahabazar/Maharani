'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../../components/icon';

export function CustomerStatusControl({ customerId, status }: { customerId: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function toggle() {
    const next = status === 'active' ? 'disabled' : 'active';
    if (next === 'disabled' && !window.confirm('Disable this customer account? They will be signed out immediately.')) return;
    setPending(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/admin/customers/${customerId}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: next }),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not update the account.');
      setMessage(next === 'disabled' ? 'Account disabled.' : 'Account re-enabled.');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the account.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <button type="button" className={`btn btn-sm ${status === 'active' ? 'btn-danger' : 'btn-primary'}`} onClick={toggle} disabled={pending} style={{ justifySelf: 'start' }}>
        {pending ? <span className="spinner spinner-dark" aria-hidden="true" /> : null}
        {status === 'active' ? 'Disable customer account' : 'Re-enable customer account'}
      </button>
      <div aria-live="polite">
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={14} /><span>{error}</span></p> : null}
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={14} /><span>{message}</span></p> : null}
      </div>
    </div>
  );
}
