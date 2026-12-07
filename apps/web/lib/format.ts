/** Display helpers shared by server and client components. */

const inr = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const inrDecimal = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Integer paise -> "₹1,23,456" (no decimals unless the paise part is non-zero). */
export function money(paise: number | null | undefined): string {
  const value = Number(paise ?? 0);
  if (!Number.isFinite(value)) return '₹0';
  const rupees = value / 100;
  return `₹${Number.isInteger(rupees) ? inr.format(rupees) : inrDecimal.format(rupees)}`;
}

/** Per-piece equivalent of a lot price, e.g. ₹2,400 / 10 pcs -> ₹240. */
export function perUnit(paise: number, units: number): string {
  if (!units) return money(paise);
  return money(Math.round(paise / units));
}

export function date(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function dateTime(unixSeconds: number | null | undefined): string {
  if (!unixSeconds) return '—';
  return new Date(unixSeconds * 1000).toLocaleString('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export function percentOff(mrpPaise: number, pricePaise: number): number {
  if (!mrpPaise || pricePaise >= mrpPaise) return 0;
  return Math.round(((mrpPaise - pricePaise) / mrpPaise) * 100);
}

export function lotSavingPercent(piecePricePaise: number, lotPricePaise: number, units: number): number {
  const pieces = piecePricePaise * units;
  if (!pieces || lotPricePaise >= pieces) return 0;
  return Math.round(((pieces - lotPricePaise) / pieces) * 100);
}

export const STATUS_LABEL: Record<string, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  active: 'Active',
  inactive: 'Inactive',
  draft: 'Draft',
  disabled: 'Disabled',
};

export const MODE_LABEL: Record<string, string> = {
  piece: 'piece',
  box: 'box',
  carton: 'carton / peti',
};

export function initials(value: string): string {
  return value
    .split(/\s+/u)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function pincodeHint(pincode: string): string {
  return /^[1-9][0-9]{5}$/u.test(pincode) ? pincode : '';
}

/**
 * Public URL for a stored image object key.
 *
 * Object keys are opaque (`products/<id>/<random>.webp`); the Worker serves
 * them from `/api/media/<key>` after checking the key is registered in D1.
 * Never renders a bare key as a src — that produced broken images before.
 */
export function mediaUrl(objectKey: string | null | undefined): string | null {
  if (!objectKey) return null;
  // Already a URL (legacy rows or an external CDN) — leave untouched.
  if (/^(https?:)?\/\//iu.test(objectKey) || objectKey.startsWith('/')) return objectKey;
  return `/api/media/${objectKey.split('/').map(encodeURIComponent).join('/')}`;
}
