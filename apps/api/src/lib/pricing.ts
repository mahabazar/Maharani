/**
 * Wholesale pricing engine — pure functions, integer paise only.
 *
 * Nothing in this file trusts client-supplied prices: the Worker loads product
 * and offer rows from D1 and recomputes every line server-side.
 *
 * Purchase modes:
 *  - piece  : `quantity` counts pieces;  unit price is `piece_price_paise`.
 *  - box    : `quantity` counts boxes;   unit price is `box_price_paise`,   units = box_units.
 *  - carton : `quantity` counts cartons; unit price is `carton_price_paise`, units = carton_units.
 *
 * MOQ (`minimum_quantity`) is expressed in pieces. A line is valid when the
 * pieces in that line >= MOQ.
 */

export type PurchaseMode = 'piece' | 'box' | 'carton';

export interface PricedProduct {
  id: string;
  name: string;
  piecePricePaise: number;
  boxPricePaise: number | null;
  boxUnits: number | null;
  cartonPricePaise: number | null;
  cartonUnits: number | null;
  minimumQuantity: number;
  brandId?: string | null;
  categoryId?: string | null;
}

export interface PricingOffer {
  id: string;
  name: string;
  offerType: 'percentage' | 'fixed';
  value: number;
  applyTo: 'cart' | 'product' | 'brand' | 'category';
  targetId: string | null;
  minQuantity: number;
  cartonOnly: boolean;
  priority: number;
}

export interface PricingInputLine {
  product: PricedProduct;
  purchaseMode: PurchaseMode;
  quantity: number;
}

export interface PricedLine {
  productId: string;
  purchaseMode: PurchaseMode;
  quantity: number;
  units: number;
  unitsPerLot: number;
  lotPricePaise: number;
  grossPaise: number;
  discountPaise: number;
  lineTotalPaise: number;
  appliedOfferId: string | null;
  appliedOfferName: string | null;
  minimumQuantity: number;
  minimumMet: boolean;
}

export interface PricedCart {
  lines: PricedLine[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  cartOfferId: string | null;
  cartOfferName: string | null;
  issues: string[];
}

const MAX_LINE_QUANTITY = 10_000;

const roundPaise = (value: number): number => Math.max(0, Math.round(value));

export function unitsPerLot(product: PricedProduct, mode: PurchaseMode): number {
  if (mode === 'box') return product.boxUnits ?? 1;
  if (mode === 'carton') return product.cartonUnits ?? 1;
  return 1;
}

export function modeAvailable(product: PricedProduct, mode: PurchaseMode): boolean {
  if (mode === 'piece') return product.piecePricePaise > 0;
  if (mode === 'box') return (product.boxPricePaise ?? 0) > 0 && (product.boxUnits ?? 0) > 0;
  return (product.cartonPricePaise ?? 0) > 0 && (product.cartonUnits ?? 0) > 0;
}

export function lotPrice(product: PricedProduct, mode: PurchaseMode): number {
  if (mode === 'box') return product.boxPricePaise ?? product.piecePricePaise;
  if (mode === 'carton') return product.cartonPricePaise ?? product.piecePricePaise;
  return product.piecePricePaise;
}

/** Percent saving of a lot vs. the same pieces at piece price, in basis points. */
export function lotSavingBasisPoints(product: PricedProduct, mode: PurchaseMode): number {
  if (mode === 'piece') return 0;
  const unitsInLot = unitsPerLot(product, mode);
  const pieceTotal = product.piecePricePaise * unitsInLot;
  const lotTotal = lotPrice(product, mode);
  if (pieceTotal <= 0 || lotTotal <= 0 || lotTotal >= pieceTotal) return 0;
  return Math.round(((pieceTotal - lotTotal) / pieceTotal) * 10_000);
}

function offerApplies(offer: PricingOffer, line: PricingInputLine, units: number): boolean {
  if (offer.cartonOnly && line.purchaseMode === 'piece') return false;
  if (units < offer.minQuantity) return false;
  if (offer.applyTo === 'product') return offer.targetId === line.product.id;
  if (offer.applyTo === 'brand') return !!line.product.brandId && offer.targetId === line.product.brandId;
  if (offer.applyTo === 'category') return !!line.product.categoryId && offer.targetId === line.product.categoryId;
  return false;
}

export function bestLineOffer(
  line: PricingInputLine,
  units: number,
  grossPaise: number,
  offers: PricingOffer[],
): { offer: PricingOffer; discount: number } | null {
  let best: { offer: PricingOffer; discount: number } | null = null;
  for (const offer of offers) {
    if (offer.applyTo === 'cart' || !offerApplies(offer, line, units)) continue;
    const raw = offer.offerType === 'percentage'
      ? (grossPaise * offer.value) / 10_000 // value is basis points (100 = 1%)
      : offer.value * units; // paise off per piece
    const discount = Math.min(roundPaise(raw), grossPaise);
    if (discount <= 0) continue;
    if (!best || offer.priority > best.offer.priority
      || (offer.priority === best.offer.priority && discount > best.discount)) {
      best = { offer, discount };
    }
  }
  return best;
}

export function priceCart(lines: PricingInputLine[], offers: PricingOffer[]): PricedCart {
  const issues: string[] = [];
  const priced: PricedLine[] = [];

  for (const line of lines) {
    const { product, purchaseMode, quantity } = line;
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > MAX_LINE_QUANTITY) {
      issues.push(`Choose a valid quantity for ${product.name}.`);
      continue;
    }
    if (!modeAvailable(product, purchaseMode)) {
      issues.push(`${product.name} is not available in that purchase option.`);
      continue;
    }
    const perLot = unitsPerLot(product, purchaseMode);
    const units = perLot * quantity;
    const lot = lotPrice(product, purchaseMode);
    const grossPaise = roundPaise(lot * quantity);
    const minimumMet = units >= product.minimumQuantity;
    if (!minimumMet) {
      issues.push(`${product.name} needs at least ${product.minimumQuantity} pieces (selected ${units}).`);
    }
    const best = minimumMet ? bestLineOffer(line, units, grossPaise, offers) : null;
    const discount = best?.discount ?? 0;
    priced.push({
      productId: product.id,
      purchaseMode,
      quantity,
      units,
      unitsPerLot: perLot,
      lotPricePaise: lot,
      grossPaise,
      discountPaise: discount,
      lineTotalPaise: grossPaise - discount,
      appliedOfferId: best?.offer.id ?? null,
      appliedOfferName: best?.offer.name ?? null,
      minimumQuantity: product.minimumQuantity,
      minimumMet,
    });
  }

  const subtotal = priced.reduce((sum, line) => sum + line.grossPaise, 0);
  const lineDiscount = priced.reduce((sum, line) => sum + line.discountPaise, 0);
  const afterLines = subtotal - lineDiscount;

  let cartOffer: PricingOffer | null = null;
  let cartDiscount = 0;
  const totalUnits = priced.reduce((sum, line) => sum + line.units, 0);
  for (const offer of offers) {
    if (offer.applyTo !== 'cart' || totalUnits < offer.minQuantity) continue;
    const raw = offer.offerType === 'percentage' ? (afterLines * offer.value) / 10_000 : offer.value;
    const discount = Math.min(roundPaise(raw), afterLines);
    if (discount <= 0) continue;
    if (!cartOffer || offer.priority > cartOffer.priority
      || (offer.priority === cartOffer.priority && discount > cartDiscount)) {
      cartOffer = offer;
      cartDiscount = discount;
    }
  }

  return {
    lines: priced,
    subtotalPaise: subtotal,
    discountPaise: lineDiscount + cartDiscount,
    totalPaise: Math.max(0, afterLines - cartDiscount),
    cartOfferId: cartOffer?.id ?? null,
    cartOfferName: cartOffer?.name ?? null,
    issues,
  };
}

/* -------------------------------- delivery ------------------------------- */

/** Structural pincode check only — eligibility always comes from D1 `pincodes`. */
export function isValidPincode(value: string): boolean {
  return /^[1-9][0-9]{5}$/u.test(value);
}

/** MM-YYMMDD-XXXXXX order number. */
export function buildOrderNumber(nowMs: number, randomHex: string): string {
  const date = new Date(nowMs);
  const stamp = [
    String(date.getUTCFullYear()).slice(2),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('');
  return `MM-${stamp}-${randomHex.slice(0, 6).toUpperCase()}`;
}
