/** Runtime-neutral contracts shared between the browser UI and Worker. */
export type OrderStatus = 'pending' | 'confirmed' | 'processing' | 'dispatched' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cod';
export type PurchaseMode = 'piece' | 'box' | 'carton';
export type ProductStatus = 'draft' | 'active' | 'inactive';
export type ActiveStatus = 'active' | 'inactive';

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface MoneyAmount {
  /** Integer paise; never use floating-point rupees for calculations. */
  paise: number;
  currency: 'INR';
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface ApiErrorBody {
  error: string;
  fields?: Record<string, string>;
}

/* ------------------------------- catalog -------------------------------- */

export interface CategorySummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  parentId: string | null;
  imageKey: string | null;
  productCount?: number;
  sortOrder?: number;
  children?: CategorySummary[];
}

export interface BrandSummary {
  id: string;
  name: string;
  slug: string;
  logoKey: string | null;
  description: string;
  productCount?: number;
}

export interface ProductImage {
  id: string;
  objectKey: string;
  altText: string;
}

export interface ProductCard {
  id: string;
  name: string;
  slug: string;
  sku: string;
  unitLabel: string;
  packSize: string;
  mrpPaise: number;
  piecePricePaise: number;
  boxPricePaise: number | null;
  boxUnits: number | null;
  cartonPricePaise: number | null;
  cartonUnits: number | null;
  minimumQuantity: number;
  stockQuantity: number;
  inStock: boolean;
  lowStock: boolean;
  brand: { id: string; name: string; slug: string } | null;
  category: { id: string; name: string; slug: string } | null;
  image: ProductImage | null;
  isFeatured: boolean;
}

export interface ProductDetail extends ProductCard {
  description: string;
  barcode: string | null;
  status: ProductStatus;
  images: ProductImage[];
  offers: PublicOffer[];
  related: ProductCard[];
}

export interface PublicOffer {
  id: string;
  name: string;
  title: string;
  offerType: 'percentage' | 'fixed';
  value: number;
  applyTo: 'cart' | 'product' | 'brand' | 'category';
  targetId: string | null;
  minQuantity: number;
  cartonOnly: boolean;
  startsAt: number | null;
  endsAt: number | null;
}

/* -------------------------------- pricing ------------------------------- */

export interface PricingTier {
  mode: PurchaseMode;
  unitsPerLot: number;
  unitPricePaise: number;
  lotPricePaise: number;
  available: boolean;
}

export interface CartLine {
  productId: string;
  name: string;
  slug: string;
  sku: string;
  purchaseMode: PurchaseMode;
  quantity: number;
  units: number;
  unitPricePaise: number;
  lotPricePaise: number;
  grossPaise: number;
  discountPaise: number;
  lineTotalPaise: number;
  minimumQuantity: number;
  minimumMet: boolean;
  stockAvailable: boolean;
  stockQuantity: number;
  imageKey: string | null;
  appliedOffer: string | null;
}

export interface CartTotals {
  lines: CartLine[];
  itemCount: number;
  subtotalPaise: number;
  discountPaise: number;
  deliveryFeePaise: number;
  totalPaise: number;
  issues: string[];
  meetsMinimumOrder: boolean;
  minimumOrderPaise: number;
}

/* --------------------------------- orders ------------------------------- */

export interface OrderSummary {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  totalPaise: number;
  itemCount: number;
  createdAt: number;
}

export interface AddressRecord {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string;
  locality: string;
  city: string;
  district: string;
  state: string;
  pincode: string;
  isDefault: boolean;
}

/* -------------------------------- helpers ------------------------------- */

const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: rupees % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(unixSeconds: number): string {
  return dateFormatter.format(new Date(unixSeconds * 1000));
}

export const PURCHASE_MODE_LABEL: Record<PurchaseMode, string> = {
  piece: 'Per piece',
  box: 'Per box',
  carton: 'Per carton / peti',
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  processing: 'Processing',
  dispatched: 'Dispatched',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const ORDER_STATUS_FLOW: Record<OrderStatus, OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['dispatched', 'cancelled'],
  dispatched: ['delivered', 'cancelled'],
  delivered: [],
  cancelled: [],
};
