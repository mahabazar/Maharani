import { GUEST_CART_KEY } from './guest-cart';

interface GuestLine {
  productId: string;
  quantity: number;
  purchaseMode: 'piece' | 'box' | 'carton';
}

/**
 * Merges the device-local guest cart into the signed-in server cart.
 * The Worker re-validates every line (stock, MOQ, price) before storing it.
 */
export async function mergeGuestCart(lines: GuestLine[]): Promise<void> {
  if (!Array.isArray(lines) || lines.length === 0) return;
  try {
    const response = await fetch('/api/customer/cart/merge', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ items: lines.slice(0, 100) }),
    });
    if (response.ok) {
      try { window.localStorage.removeItem(GUEST_CART_KEY); } catch { /* ignore */ }
    }
  } catch {
    /* Merge is best-effort; the guest cart stays on the device. */
  }
}
