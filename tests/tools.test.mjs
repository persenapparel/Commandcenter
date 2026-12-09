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

test('production board groups existing statuses and flags late and rush orders', () => {
  const cols = T.board(
    [{ id: 'm1', title: 'Hoodies', quantity: 24, status: 'Awaiting proof', due_date: '2026-12-11' }, { id: 'm2', title: 'Tees', status: 'In production', due_date: '2026-12-08' }, { id: 'm3', title: 'Old', status: 'Cancelled' }],
    [{ id: 'w1', title: 'Web hoodie', status: 'Shipped' }], '2026-12-09');
  const by = Object.fromEntries(cols.map((c) => [c.key, c.cards.map((x) => x.id)]));
  assert.deepEqual(by.art, ['m1']); assert.deepEqual(by.production, ['m2']); assert.deepEqual(by.ready, ['w1']);
  assert.ok(!Object.values(by).flat().includes('m3'), 'cancelled orders are hidden');
  assert.equal(cols.find((c) => c.key === 'art').cards[0].rush, true);
  assert.equal(cols.find((c) => c.key === 'production').cards[0].late, true);
  assert.equal(T.moveStatus('Awaiting proof', 1), 'Approved');
  assert.equal(T.moveStatus('Ready for pickup', 1), 'Completed');
  assert.equal(T.moveStatus('Received', -1), 'Received');
});

test('blank order builder totals by style, color and size and skips services', () => {
  const r = T.blanks([
    { invoice_number: 'A', line_items: [{ name: 'Gildan 18500 hoodie', description: 'Forest green', size: 'M', quantity: 4 }, { name: 'Gildan 18500 hoodie', description: 'Forest green', size: 'XL', quantity: 2 }, { name: 'Shipping', quantity: 1 }] },
    { invoice_number: 'B', line_items: [{ name: 'gildan 18500 hoodie', description: 'forest green', size: 'M', quantity: 3 }, { name: 'Bella tee', description: 'Navy', size: 'S', quantity: 5 }] }]);
  assert.equal(r.total, 14);
  assert.equal(r.skipped, 1);
  assert.deepEqual(r.sizes, ['S', 'M', 'XL']);
  assert.deepEqual(r.rows[0].sizes, { M: 7, XL: 2 });
  assert.match(T.blanksText(r), /Gildan 18500 hoodie — Forest green: M ×7, XL ×2 \(total 9\)/);
});

test('event planner: break-even, expected profit, bring-by-size and real profit', () => {
  const p = T.eventPlan({ boothFee: 60, otherCosts: 25, products: [{ name: 'Christmas hoodie', price: 45, cost: 22, expected: 20 }], actualRevenue: '675', soldPieces: '15' });
  assert.equal(p.fixed, 85);
  assert.equal(p.breakEvenPieces, 4);
  assert.equal(p.profit, 375);
  assert.equal(p.bring[0].target, 26);
  assert.equal(Object.values(p.bring[0].by).reduce((a, b) => a + b, 0), 26);
  assert.deepEqual(p.actual, { revenue: 675, cogs: 330, profit: 260 });
});

test('deposits live as one line in the public notes and track what is paid', () => {
  const notes = T.withDeposit('Thanks for your order!', 50, 480);
  assert.equal(notes, 'Deposit: 50% ($240.00) due before production starts.\nThanks for your order!');
  assert.equal(T.depositPct(notes), 50);
  assert.equal(T.withDeposit(notes, 25, 480).split('\n')[0], 'Deposit: 25% ($120.00) due before production starts.', 'changing replaces the line');
  assert.equal(T.withDeposit(notes, 0, 480), 'Thanks for your order!', 'removing keeps the rest');
  const inv = { document_type: 'Invoice', total: 480, public_notes: notes };
  assert.deepEqual(T.deposit(inv, 100), { pct: 50, amount: 240, paid: 100, due: 140, met: false, balanceAfter: 240 });
  assert.equal(T.deposit(inv, 240).met, true);
  assert.equal(T.deposit({ ...inv, document_type: 'Estimate' }, 0), null);
  assert.equal(T.deposit({ total: 480, public_notes: 'Deposit: 50% maybe' }, 0), null, 'only the exact line counts');
});

test('payment requests ask for the deposit first when it is not paid', () => {
  const inv = { total: 480, public_notes: T.withDeposit('', 50, 480) };
  const r = T.paymentRequest({ name: 'Dana', number: 'PA-1', due: 480, dep: T.deposit(inv, 0) });
  assert.equal(r.subject, 'Deposit for order PA-1 — $240.00');
  assert.match(r.body, /50% deposit of \$240\.00 before production starts\. The remaining \$240\.00 is due at pickup\./);
  assert.equal(T.paymentRequest({ name: 'Dana', number: 'PA-1', due: 240, dep: T.deposit(inv, 240) }).subject, 'Payment for invoice PA-1 — $240.00');
});
