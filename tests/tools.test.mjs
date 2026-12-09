// Persen Tools logic (tools.js). Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const T = require('../tools.js');

test('shipping: weight from garments + packaging, USPS retail by zone, cheapest first', () => {
  const r = T.shipping([{ type: 'hoodie', qty: 2 }], { region: 'ne' });
  assert.equal(r.zone, 3);
  assert.equal(r.oz, 42);
  assert.equal(r.lbs, 2.63);
  const ga = r.options.find((o) => o.key === 'ga');
  assert.equal(ga.price, 13.15, 'Ground Advantage retail 3 lb, zone 3');
  assert.equal(r.options.find((o) => o.key === 'pm').price, 14.5, 'Priority Mail retail 3 lb, zone 3');
  assert.equal(r.cheapest.key, 'ga');
  assert.ok(r.options.some((o) => o.key === 'fr1' && o.price === 15), 'padded flat rate envelope');
  assert.ok(!r.options.some((o) => o.key === 'local'), 'local delivery only on Long Island');
});

test('shipping: light orders use the 8 oz price; Long Island gets pickup and local delivery', () => {
  const r = T.shipping([{ type: 'tee', qty: 1 }], { region: 'li' });
  assert.equal(r.oz, 8);
  assert.equal(r.options.find((o) => o.key === 'ga').price, 8.4);
  assert.equal(r.options.find((o) => o.key === 'local').price, 5);
  assert.equal(r.options[0].key, 'pickup');
});

test('shipping: over 5 lb asks to weigh at usps.com, flat rate boxes still offered', () => {
  const r = T.shipping([{ type: 'hoodie', qty: 6 }], { region: 'wc' });
  assert.ok(r.lbs > 5);
  assert.ok(r.options.some((o) => o.key === 'heavy'));
  assert.ok(r.options.some((o) => o.key === 'fr4' && o.price === 36.1));
});

test('pricing: cost, margin, quantity break and quarter rounding', () => {
  const r = T.price({ type: 'hoodie', qty: 24, methods: { dtf: 1 } });
  assert.equal(r.costEach, 21.5); // 15 blank + 4.50 DTF + 2 labor
  assert.equal(r.discountPct, 10);
  assert.equal(r.priceEach, 35.25); // 21.5 / 0.55 = 39.09 → ×0.9 = 35.18 → 35.25
  assert.equal(r.total, 846);
  assert.equal(r.priceEach * 4 % 1, 0, 'quarter-dollar price');
  assert.equal(T.price({ type: 'tee', qty: 1, methods: {}, blankCost: '10' }).blank, 10, 'blank cost override');
});

test('payment request lists every way to pay and the invoice number', () => {
  const r = T.paymentRequest({ name: 'Dana Lee', number: 'PA-2026-0102', due: 260, dueDate: 'Dec 15' });
  assert.equal(r.subject, 'Payment for invoice PA-2026-0102 — $260.00');
  assert.match(r.body, /^Hi Dana,/);
  for (const w of ['Venmo: @persenapparel', 'Apple Cash: (631) 644-0633', 'Cash at pickup', 'Check payable to Persen Apparel']) assert.match(r.body, new RegExp(w.replace(/[()$.]/g, '\\$&')));
  assert.match(r.text, /PA-2026-0102/);
  assert.doesNotMatch(r.body, /card/i);
});
