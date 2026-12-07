'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../../components/icon';

export function OrderStatusControl({
  orderId,
  currentStatus,
  actions,
}: {
  orderId: string;
  currentStatus: string;
  actions: { status: string; label: string; kind: 'primary' | 'light' | 'danger' }[];
}) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [courier, setCourier] = useState('');
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function change(status: string) {
    if (status === 'cancelled' && !window.confirm('Cancel this order? Reserved stock will be returned to inventory.')) return;
    setPending(status);
    setError('');
    setSuccess('');
    try {
      const response = await fetch(`/api/admin/orders/${orderId}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status, note: note.trim(), courierReference: courier.trim() || undefined }),
      });
      const result = await response.json() as { error?: string; status?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not update the order.');
      setSuccess(`Order marked ${result.status ?? status}.`);
      setNote('');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the order.');
    } finally {
      setPending(null);
    }
  }

  if (currentStatus === 'delivered' || currentStatus === 'cancelled') {
    return (
      <p className="alert alert-info" style={{ margin: '10px 0 0' }}>
        <Icon name="info" size={15} />
        <span>This order is {currentStatus}. No further status changes are possible.</span>
      </p>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
      <div className="field">
        <label htmlFor="status-note">Note (visible in history)</label>
        <input id="status-note" className="input" value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder="Confirmed over phone, packing today" />
      </div>
      {actions.some((action) => action.status === 'dispatched') ? (
        <div className="field">
          <label htmlFor="courier">Courier / delivery reference</label>
          <input id="courier" className="input" value={courier} onChange={(event) => setCourier(event.target.value)} maxLength={80} placeholder="Vehicle or delivery person reference" />
        </div>
      ) : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {actions.map((action) => (
          <button
            key={action.status}
            type="button"
            className={`btn btn-sm btn-${action.kind}`}
            disabled={pending !== null}
            onClick={() => void change(action.status)}
          >
            {pending === action.status ? <span className="spinner" aria-hidden="true" /> : null}
            {action.label}
          </button>
        ))}
      </div>
      <div aria-live="polite">
        {error ? <p className="alert alert-error" style={{ margin: 0 }}><Icon name="alert" size={14} /><span>{error}</span></p> : null}
        {success ? <p className="alert alert-success" style={{ margin: 0 }}><Icon name="check-circle" size={14} /><span>{success}</span></p> : null}
      </div>
    </div>
  );
}
