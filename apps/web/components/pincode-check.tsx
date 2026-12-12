'use client';

import { useState } from 'react';
import { Icon } from './icon';
import { money } from '../lib/format';

interface CheckResult {
  serviceable: boolean;
  areaName: string | null;
  minimumOrderPaise: number;
  deliveryFeePaise: number;
}

/**
 * Delivery eligibility check. The answer always comes from the Worker, which
 * reads the admin-managed `pincodes` table — the browser cannot decide this.
 */
export function PincodeCheckClient({ compact = false }: { compact?: boolean }) {
  const [pincode, setPincode] = useState('');
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);

  async function check(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setResult(null);
    if (!/^[1-9][0-9]{5}$/u.test(pincode.trim())) {
      setError('Enter a valid 6-digit pincode.');
      return;
    }
    setPending(true);
    try {
      const response = await fetch(`/api/delivery/check?pincode=${encodeURIComponent(pincode.trim())}`, { credentials: 'same-origin' });
      if (!response.ok) throw new Error('Could not check this pincode. Please try again.');
      setResult(await response.json() as CheckResult);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not check this pincode.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div style={{ minWidth: compact ? 0 : 300, flex: '0 1 360px' }}>
      <form onSubmit={check} style={{ display: 'flex', gap: 8 }}>
        <label className="sr-only" htmlFor="pincode-check">Delivery pincode</label>
        <input
          id="pincode-check"
          className="input"
          inputMode="numeric"
          autoComplete="postal-code"
          maxLength={6}
          placeholder="Enter your 6-digit pincode"
          value={pincode}
          onChange={(event) => setPincode(event.target.value.replace(/\D/gu, ''))}
          aria-invalid={!!error}
        />
        <button type="submit" className="btn btn-dark" disabled={pending}>
          {pending ? <span className="spinner" aria-hidden="true" /> : null}
          {pending ? 'Checking' : 'Check'}
        </button>
      </form>

      <div aria-live="polite" style={{ marginTop: 8 }}>
        {error ? <p className="error-text" style={{ margin: 0 }}>{error}</p> : null}
        {result ? (
          result.serviceable ? (
            <p className="alert alert-success" style={{ margin: 0 }}>
              <Icon name="check-circle" size={16} />
              <span>
                We deliver to <strong>{result.areaName}</strong> ({pincode}).
                {result.minimumOrderPaise > 0 ? ` Minimum order ${money(result.minimumOrderPaise)}.` : ''}
                {result.deliveryFeePaise > 0 ? ` Delivery fee ${money(result.deliveryFeePaise)}.` : ' No delivery fee.'}
              </span>
            </p>
          ) : (
            <p className="alert alert-warning" style={{ margin: 0 }}>
              <Icon name="alert" size={16} />
              <span>We do not deliver to {pincode} yet. Delivery is currently limited to enabled Gaya areas.</span>
            </p>
          )
        ) : null}
      </div>
    </div>
  );
}
