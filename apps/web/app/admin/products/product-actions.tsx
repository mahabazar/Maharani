'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Icon } from '../../../components/icon';

/** Quick activate / deactivate actions (server re-authorized on every call). */
export function ProductTableActions({ productId, status }: { productId: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function toggle(next: 'active' | 'inactive') {
    setPending(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/products/${productId}/status`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: next }),
      });
      if (!response.ok) {
        const result = await response.json() as { error?: string };
        throw new Error(result.error ?? 'Could not update the product.');
      }
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not update the product.');
    } finally {
      setPending(false);
    }
  }

  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <Link href={`/admin/products/${productId}`} className="btn btn-sm btn-light" aria-label="Edit product"><Icon name="edit" size={13} /></Link>
      {status === 'active' ? (
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => void toggle('inactive')} title="Deactivate">
          <Icon name="x-circle" size={13} />
        </button>
      ) : (
        <button type="button" className="btn btn-sm btn-ghost" disabled={pending} onClick={() => void toggle('active')} title="Activate">
          <Icon name="check-circle" size={13} />
        </button>
      )}
      {error ? <span className="error-text" role="alert">{error}</span> : null}
    </span>
  );
}
