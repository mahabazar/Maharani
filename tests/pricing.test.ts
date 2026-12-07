import test from 'node:test';
import assert from 'node:assert/strict';
import {
  priceCart, modeAvailable, unitsPerLot, lotSavingBasisPoints, buildOrderNumber, isValidPincode,
  type PricedProduct, type PricingOffer,
} from '../apps/api/src/lib/pricing.ts';

const product = (overrides: Partial<PricedProduct> = {}): PricedProduct => ({
  id: 'p1',
  name: 'Tata Salt 1kg',
  piecePricePaise: 2700,
  boxPricePaise: null,
  boxUnits: null,
  cartonPricePaise: 24000,
  cartonUnits: 10,
  minimumQuantity: 10,
  brandId: 'b1',
  categoryId: 'c1',
  ...overrides,
});

const offer = (overrides: Partial<PricingOffer> = {}): PricingOffer => ({
  id: 'o1', name: 'Test offer', offerType: 'percentage', value: 500,
  applyTo: 'cart', targetId: null, minQuantity: 0, cartonOnly: false, priority: 0,
  ...overrides,
});

test('pricing: piece mode multiplies the piece price', () => {
  const result = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 12 }], []);
  assert.equal(result.lines[0].units, 12);
  assert.equal(result.lines[0].grossPaise, 12 * 2700);
  assert.equal(result.subtotalPaise, 32400);
  assert.equal(result.totalPaise, 32400);
  assert.equal(result.issues.length, 0);
});

test('pricing: carton mode uses carton price and expands units', () => {
  const result = priceCart([{ product: product(), purchaseMode: 'carton', quantity: 3 }], []);
  assert.equal(result.lines[0].units, 30);
  assert.equal(result.lines[0].unitsPerLot, 10);
  assert.equal(result.lines[0].grossPaise, 3 * 24000);
});

test('pricing: box mode is supported when the product defines it', () => {
  const p = product({ boxPricePaise: 5200, boxUnits: 2 });
  const result = priceCart([{ product: p, purchaseMode: 'box', quantity: 2 }], []);
  assert.equal(result.lines[0].units, 4);
  assert.equal(result.lines[0].grossPaise, 10400);
});

test('pricing: unavailable purchase modes are reported, not silently priced', () => {
  const p = product({ boxPricePaise: null, boxUnits: null });
  assert.equal(modeAvailable(p, 'box'), false);
  const result = priceCart([{ product: p, purchaseMode: 'box', quantity: 1 }], []);
  assert.equal(result.lines.length, 0);
  assert.match(result.issues[0], /not available in that purchase option/u);
});

test('pricing: MOQ is evaluated in pieces, so a single carton can satisfy it', () => {
  const p = product({ minimumQuantity: 20, cartonUnits: 10, cartonPricePaise: 24000 });
  const tooFew = priceCart([{ product: p, purchaseMode: 'piece', quantity: 5 }], []);
  assert.equal(tooFew.lines[0].minimumMet, false);
  assert.match(tooFew.issues[0], /at least 20 pieces/u);

  const viaCarton = priceCart([{ product: p, purchaseMode: 'carton', quantity: 2 }], []);
  assert.equal(viaCarton.lines[0].minimumMet, true);
  assert.equal(viaCarton.issues.length, 0);
});

test('pricing: invalid quantities are rejected rather than coerced', () => {
  for (const quantity of [0, -5, 1.5, 10_001]) {
    const result = priceCart([{ product: product(), purchaseMode: 'piece', quantity }], []);
    assert.equal(result.lines.length, 0, `quantity ${quantity} must be rejected`);
    assert.ok(result.issues.length > 0);
  }
});

test('pricing: percentage offers use basis points and never exceed the line value', () => {
  const result = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 10 }],
    [offer({ value: 1000 })]);
  assert.equal(result.discountPaise, 2700); // 10%
  assert.equal(result.totalPaise, 27000 - 2700);

  const absurd = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 10 }],
    [offer({ value: 20_000 })]);
  assert.equal(absurd.totalPaise, 0, 'discount is clamped at the cart value');
});

test('pricing: product offers only apply to their target product', () => {
  const other = product({ id: 'p2' });
  const result = priceCart(
    [
      { product: product({ id: 'p1' }), purchaseMode: 'piece', quantity: 10 },
      { product: other, purchaseMode: 'piece', quantity: 10 },
    ],
    [offer({ applyTo: 'product', targetId: 'p1', value: 500, priority: 5 })],
  );
  const p1 = result.lines.find((line) => line.productId === 'p1')!;
  const p2 = result.lines.find((line) => line.productId === 'p2')!;
  assert.equal(p1.discountPaise, Math.round(27000 * 0.05));
  assert.equal(p2.discountPaise, 0);
});

test('pricing: brand and category offers honour their targets', () => {
  const result = priceCart([{ product: product({ brandId: 'b1', categoryId: 'c1' }), purchaseMode: 'piece', quantity: 10 }],
    [offer({ id: 'brand', applyTo: 'brand', targetId: 'b1', value: 500 })]);
  assert.ok(result.lines[0].discountPaise > 0);

  const miss = priceCart([{ product: product({ brandId: 'b1' }), purchaseMode: 'piece', quantity: 10 }],
    [offer({ applyTo: 'brand', targetId: 'b-other', value: 500 })]);
  assert.equal(miss.lines[0].discountPaise, 0);
});

test('pricing: carton-only offers skip piece lines', () => {
  const offers = [offer({ applyTo: 'product', targetId: 'p1', cartonOnly: true, value: 500 })];
  const pieces = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 10 }], offers);
  assert.equal(pieces.discountPaise, 0);
  const cartons = priceCart([{ product: product(), purchaseMode: 'carton', quantity: 1 }], offers);
  assert.ok(cartons.discountPaise > 0);
});

test('pricing: offer minimum quantities gate application', () => {
  const result = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 10 }],
    [offer({ minQuantity: 50, value: 1000 })]);
  assert.equal(result.discountPaise, 0);
});

test('pricing: only the best line offer is applied (priority, then amount)', () => {
  const lineOffer = { applyTo: 'product' as const, targetId: 'p1' };
  const result = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 10 }], [
    offer({ id: 'small', value: 100, priority: 0, ...lineOffer }),
    offer({ id: 'big', value: 2000, priority: 0, ...lineOffer }),
    offer({ id: 'priority', value: 100, priority: 9, ...lineOffer }),
  ]);
  assert.equal(result.lines[0].appliedOfferId, 'priority');
});

test('pricing: cart-level offer stacks on top of line discounts', () => {
  const result = priceCart([{ product: product(), purchaseMode: 'piece', quantity: 10 }], [
    offer({ id: 'line', applyTo: 'product', targetId: 'p1', value: 1000 }),
    offer({ id: 'cart', applyTo: 'cart', value: 1000 }),
  ]);
  // 10% line discount then 10% cart discount on the remainder.
  const afterLine = 27000 - 2700;
  assert.equal(result.subtotalPaise, 27000);
  assert.equal(result.discountPaise, 2700 + Math.round(afterLine * 0.1));
  assert.equal(result.totalPaise, afterLine - Math.round(afterLine * 0.1));
});

test('pricing: MRP is never used to compute payable amounts', () => {
  const p = product({ piecePricePaise: 2000 });
  const result = priceCart([{ product: p, purchaseMode: 'piece', quantity: 5 }], []);
  assert.equal(result.totalPaise, 10000, 'payable uses piece price, not MRP');
});

test('pricing: units per lot and lot savings are derived correctly', () => {
  const p = product();
  assert.equal(unitsPerLot(p, 'piece'), 1);
  assert.equal(unitsPerLot(p, 'carton'), 10);
  // 10 pieces at 2700 = 27000 vs carton 24000 -> ~11.11% saving
  const saving = lotSavingBasisPoints(p, 'carton');
  assert.ok(saving > 1000 && saving < 1200, `expected ~1111 bps, got ${saving}`);
  assert.equal(lotSavingBasisPoints(p, 'piece'), 0);
  assert.equal(lotSavingBasisPoints(product({ cartonPricePaise: 99999 }), 'carton'), 0, 'no negative savings');
});

test('pricing: order numbers are well-formed and unique per entropy', () => {
  const number = buildOrderNumber(Date.UTC(2026, 11, 7, 10, 0, 0), 'abcdef123456');
  assert.equal(number, 'MM-261207-ABCDEF');
  const other = buildOrderNumber(Date.UTC(2026, 11, 7), '123456ffffff');
  assert.notEqual(number, other);
});

test('pricing: pincode structural validation', () => {
  assert.equal(isValidPincode('823001'), true);
  assert.equal(isValidPincode('012345'), false, 'leading zero is invalid');
  assert.equal(isValidPincode('82300'), false);
  assert.equal(isValidPincode('8230011'), false);
  assert.equal(isValidPincode('82A001'), false);
});
