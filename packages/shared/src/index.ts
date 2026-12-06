/** Runtime-neutral contracts shared between the browser UI and Worker. */
export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cod';

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface MoneyAmount {
  /** Integer paise; never use floating-point rupees for calculations. */
  paise: number;
  currency: 'INR';
}
