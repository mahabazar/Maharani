/**
 * Guest cart (pre-sign-in) kept in localStorage.
 *
 * This is a convenience only: nothing here is trusted. On sign-in the lines are
 * POSTed to `/api/customer/cart/merge`, where the Worker re-validates stock,
 * MOQ and pricing before anything is stored.
 */
export const GUEST_CART_KEY = 'maharani.guest-cart.v1';

export interface GuestLine {
  productId: string;
  quantity: number;
  purchaseMode: 'piece' | 'box' | 'carton';
}

function read(): GuestLine[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(GUEST_CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is GuestLine => {
      if (typeof item !== 'object' || item === null) return false;
      const candidate = item as Record<string, unknown>;
      return typeof candidate.productId === 'string'
        && Number.isInteger(candidate.quantity)
        && ['piece', 'box', 'carton'].includes(String(candidate.purchaseMode));
    }).slice(0, 100);
  } catch {
    return [];
  }
}

function write(lines: GuestLine[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GUEST_CART_KEY, JSON.stringify(lines.slice(0, 100)));
    window.dispatchEvent(new Event('maharani:guest-cart'));
  } catch {
    /* storage unavailable (private mode) — cart simply stays empty */
  }
}

export const guestCartStore = {
  read,
  count(): number {
    return read().reduce((sum, line) => sum + line.quantity, 0);
  },
  add(line: GuestLine): void {
    const lines = read();
    const existing = lines.find((entry) => entry.productId === line.productId && entry.purchaseMode === line.purchaseMode);
    if (existing) existing.quantity = Math.min(10_000, existing.quantity + line.quantity);
    else lines.push(line);
    write(lines);
  },
  update(productId: string, quantity: number): void {
    const lines = read().map((line) => (line.productId === productId ? { ...line, quantity } : line));
    write(lines.filter((line) => line.quantity > 0));
  },
  remove(productId: string): void {
    write(read().filter((line) => line.productId !== productId));
  },
  clear(): void {
    write([]);
  },
};
