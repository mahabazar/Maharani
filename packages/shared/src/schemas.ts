/**
 * Validation schemas shared by the Worker API and the web forms.
 * Runtime-neutral (no Node or Worker globals).
 */
import { object, v } from './validate.ts';

export const PHONE_PATTERN = /^[0-9]{10}$/u;
export const PINCODE_PATTERN = /^[1-9][0-9]{5}$/u;
export const SKU_PATTERN = /^[A-Za-z0-9._-]+$/u;

export const loginSchema = object({
  email: v.email(),
  password: v.string({ min: 1, max: 128, message: 'Enter your password.' }),
});

export const registerSchema = object({
  email: v.email(),
  password: v.password(),
  contactName: v.string({ min: 2, max: 80, message: 'Enter the contact person name.' }),
  businessName: v.string({ min: 0, max: 120 }).default(''),
  phone: v.string({ min: 10, max: 10, pattern: PHONE_PATTERN, message: 'Enter a valid 10-digit mobile number.' }),
});

export const profileSchema = object({
  contactName: v.string({ min: 2, max: 80, message: 'Enter the contact person name.' }),
  businessName: v.string({ min: 0, max: 120 }).default(''),
  phone: v.string({ min: 10, max: 10, pattern: PHONE_PATTERN, message: 'Enter a valid 10-digit mobile number.' }),
});

export const changePasswordSchema = object({
  currentPassword: v.string({ min: 1, max: 128 }),
  newPassword: v.password(),
});

export const addressSchema = object({
  label: v.string({ max: 40 }).default(''),
  recipientName: v.string({ min: 2, max: 80, message: 'Enter the recipient name.' }),
  phone: v.string({ min: 10, max: 10, pattern: PHONE_PATTERN, message: 'Enter a valid 10-digit mobile number.' }),
  line1: v.string({ min: 4, max: 160, message: 'Enter the shop / building address.' }),
  line2: v.string({ max: 160 }).default(''),
  locality: v.string({ min: 2, max: 80, message: 'Enter the locality or area.' }),
  pincode: v.string({ min: 6, max: 6, pattern: PINCODE_PATTERN, message: 'Enter a valid 6-digit pincode.' }),
  isDefault: v.bool().default(false),
});

export const cartAddSchema = object({
  productId: v.string({ min: 1, max: 60 }),
  purchaseMode: v.enum(['piece', 'box', 'carton'] as const).default('piece'),
  quantity: v.int({ min: 1, max: 10_000, message: 'Choose a valid quantity.' }),
});

export const cartUpdateSchema = object({
  productId: v.string({ min: 1, max: 60 }),
  purchaseMode: v.enum(['piece', 'box', 'carton'] as const).optional(),
  quantity: v.int({ min: 0, max: 10_000, message: 'Choose a valid quantity.' }),
});

export const checkoutSchema = object({
  addressId: v.string({ min: 1, max: 60 }),
  idempotencyKey: v.string({ min: 12, max: 80, pattern: /^[A-Za-z0-9_-]+$/u, message: 'Invalid checkout token.' }),
  note: v.string({ max: 300 }).default(''),
});

export const pincodeSchema = object({
  pincode: v.string({ min: 6, max: 6, pattern: PINCODE_PATTERN, message: 'Enter a valid 6-digit pincode.' }),
  areaName: v.string({ min: 2, max: 80, message: 'Enter the area name.' }),
  active: v.bool().default(true),
  deliveryFeePaise: v.int({ min: 0, max: 100_000_000 }).default(0),
  minimumOrderPaise: v.int({ min: 0, max: 100_000_000 }).default(0),
});

export const categorySchema = object({
  name: v.string({ min: 2, max: 80, message: 'Enter a category name.' }),
  slug: v.string({ max: 80 }).optional(),
  description: v.string({ max: 500 }).default(''),
  parentId: v.nullable(v.string({ max: 60 })),
  status: v.enum(['active', 'inactive'] as const).default('active'),
  sortOrder: v.int({ min: 0, max: 10_000 }).default(0),
});

export const brandSchema = object({
  name: v.string({ min: 1, max: 80, message: 'Enter a brand name.' }),
  slug: v.string({ max: 80 }).optional(),
  description: v.string({ max: 500 }).default(''),
  status: v.enum(['active', 'inactive'] as const).default('active'),
  sortOrder: v.int({ min: 0, max: 10_000 }).default(0),
});

export const productSchema = object({
  name: v.string({ min: 2, max: 160, message: 'Enter a product name.' }),
  sku: v.string({ min: 1, max: 40, pattern: SKU_PATTERN, message: 'SKU may only use letters, numbers, dot, dash or underscore.' }),
  slug: v.string({ max: 80 }).optional(),
  description: v.string({ max: 4000 }).default(''),
  brandId: v.nullable(v.string({ max: 60 })),
  categoryId: v.nullable(v.string({ max: 60 })),
  subcategoryId: v.nullable(v.string({ max: 60 })),
  barcode: v.nullable(v.string({ max: 32 })),
  unitLabel: v.string({ min: 1, max: 30, message: 'Enter a unit (piece, pouch, bottle…).' }),
  packSize: v.string({ max: 40 }).default(''),
  mrpPaise: v.int({ min: 0, max: 100_000_000, message: 'Enter a valid MRP.' }),
  piecePricePaise: v.int({ min: 0, max: 100_000_000, message: 'Enter a valid piece price.' }),
  boxPricePaise: v.nullable(v.int({ min: 0, max: 100_000_000 })),
  boxUnits: v.nullable(v.int({ min: 1, max: 100_000 })),
  cartonPricePaise: v.nullable(v.int({ min: 0, max: 100_000_000 })),
  cartonUnits: v.nullable(v.int({ min: 1, max: 100_000 })),
  minimumQuantity: v.int({ min: 1, max: 100_000, message: 'Minimum order quantity must be at least 1.' }).default(1),
  stockQuantity: v.int({ min: 0, max: 1_000_000 }).default(0),
  lowStockThreshold: v.int({ min: 0, max: 1_000_000 }).default(10),
  status: v.enum(['active', 'inactive', 'draft'] as const).default('draft'),
  isFeatured: v.bool().default(false),
}).refine((value) => {
  const issues: { path: (string | number)[]; message: string }[] = [];
  const boxPaired = (value.boxPricePaise === null) === (value.boxUnits === null);
  if (!boxPaired) {
    issues.push({ path: [value.boxPricePaise === null ? 'boxPricePaise' : 'boxUnits'], message: 'Enter both the box price and the pieces per box, or leave both blank.' });
  }
  const cartonPaired = (value.cartonPricePaise === null) === (value.cartonUnits === null);
  if (!cartonPaired) {
    issues.push({ path: [value.cartonPricePaise === null ? 'cartonPricePaise' : 'cartonUnits'], message: 'Enter both the carton price and the pieces per carton, or leave both blank.' });
  }
  if (value.piecePricePaise > value.mrpPaise) {
    issues.push({ path: ['piecePricePaise'], message: 'Wholesale piece price cannot exceed MRP.' });
  }
  if (value.boxPricePaise !== null && value.boxUnits !== null && value.boxPricePaise >= value.piecePricePaise * value.boxUnits) {
    issues.push({ path: ['boxPricePaise'], message: 'Box price should be lower than the same pieces at piece price.' });
  }
  if (value.cartonPricePaise !== null && value.cartonUnits !== null) {
    if (value.cartonPricePaise >= value.piecePricePaise * value.cartonUnits) {
      issues.push({ path: ['cartonPricePaise'], message: 'Carton price should be lower than the same pieces at piece price.' });
    }
    if (value.boxUnits !== null && value.boxPricePaise !== null && value.cartonUnits <= value.boxUnits) {
      issues.push({ path: ['cartonUnits'], message: 'A carton must contain more pieces than a box.' });
    }
  }
  return issues;
});

export const stockAdjustmentSchema = object({
  delta: v.int({ min: -1_000_000, max: 1_000_000, message: 'Enter a non-zero adjustment.' }),
  reason: v.enum(['adjustment', 'received', 'import'] as const).default('adjustment'),
  note: v.string({ max: 200 }).default(''),
});

export const orderStatusSchema = object({
  status: v.enum(['pending', 'confirmed', 'processing', 'dispatched', 'delivered', 'cancelled'] as const),
  note: v.string({ max: 300 }).default(''),
  courierReference: v.string({ max: 80 }).optional(),
});

export const bannerSchema = object({
  title: v.string({ min: 2, max: 120, message: 'Enter a banner title.' }),
  destinationPath: v.string({ max: 200 }).default(''),
  objectKey: v.string({ max: 200 }).optional(),
  active: v.bool().default(false),
  startsAt: v.timestamp(),
  endsAt: v.timestamp(),
  sortOrder: v.int({ min: 0, max: 1000 }).default(0),
});

export const offerSchema = object({
  name: v.string({ min: 2, max: 80, message: 'Enter an offer name.' }),
  title: v.string({ max: 120 }).default(''),
  offerType: v.enum(['percentage', 'fixed'] as const),
  value: v.int({ min: 1, max: 10_000_000 }),
  applyTo: v.enum(['cart', 'product', 'brand', 'category'] as const).default('cart'),
  targetId: v.nullable(v.string({ max: 60 })),
  minQuantity: v.int({ min: 0, max: 100_000 }).default(0),
  cartonOnly: v.bool().default(false),
  priority: v.int({ min: 0, max: 100 }).default(0),
  active: v.bool().default(false),
  startsAt: v.timestamp(),
  endsAt: v.timestamp(),
});

export const businessSettingsSchema = object({
  name: v.string({ min: 2, max: 120 }),
  tagline: v.string({ max: 160 }).default(''),
  phone: v.string({ max: 20 }).default(''),
  email: v.string({ max: 160 }).default(''),
  address: v.string({ max: 300 }).default(''),
  supportHours: v.string({ max: 120 }).default(''),
  gstin: v.string({ max: 20 }).default(''),
});

export const deliverySettingsSchema = object({
  freeAbovePaise: v.int({ min: 0, max: 100_000_000 }).default(0),
  defaultFeePaise: v.int({ min: 0, max: 100_000_000 }).default(0),
  minimumOrderPaise: v.int({ min: 0, max: 100_000_000 }).default(0),
});

export const orderSettingsSchema = object({
  allowCustomerCancel: v.bool().default(true),
  pendingReminder: v.string({ max: 200 }).default(''),
});
