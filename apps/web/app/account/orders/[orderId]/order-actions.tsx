'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../../components/icon';

/** Reorder + cancel actions. Both are re-authorized server-side. */
export function OrderActions({ orderId, status }: { orderId: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<'reorder' | 'cancel' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function reorder() {
    setPending('reorder');
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/customer/orders/${orderId}/reorder`, { method: 'POST', credentials: 'same-origin' });
      const result = await response.json() as { added?: number; skipped?: string[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not reorder.');
      if ((result.added ?? 0) === 0) {
        setError(result.skipped?.[0] ?? 'None of these items are available right now.');
        return;
      }
      setMessage(`${result.added} item${result.added === 1 ? '' : 's'} added to your cart.`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not reorder.');
    } finally {
      setPending(null);
    }
  }

  async function cancel() {
    if (!window.confirm('Cancel this order? Stock will be released back to the store.')) return;
    setPending('cancel');
    setError('');
    setMessage('');
    try {
      const response = await fetch(`/api/customer/orders/${orderId}/cancel`, { method: 'POST', credentials: 'same-origin' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not cancel this order.');
      setMessage('Order cancelled.');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not cancel this order.');
    } finally {
      setPending(null);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn btn-primary btn-sm" onClick={reorder} disabled={pending !== null}>
          {pending === 'reorder' ? <span className="spinner" aria-hidden="true" /> : <Icon name="refresh" size={14} />}
          {pending === 'reorder' ? 'Adding…' : 'Reorder these items'}
        </button>
        {status === 'pending' ? (
          <button type="button" className="btn btn-danger btn-sm" onClick={cancel} disabled={pending !== null}>
            {pending === 'cancel' ? <span className="spinner spinner-dark" aria-hidden="true" /> : <Icon name="close" size={13} />}
            Cancel order
          </button>
        ) : null}
      </div>
      <div aria-live="polite">
        {message ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={14} /><span>{message}</span></p> : null}
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={14} /><span>{error}</span></p> : null}
      </div>
    </div>
  );
}
