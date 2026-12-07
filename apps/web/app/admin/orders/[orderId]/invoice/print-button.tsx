'use client';

import { Icon } from '../../../../../components/icon';

export function PrintButton() {
  return (
    <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()}>
      <Icon name="print" size={14} /> Print invoice
    </button>
  );
}
