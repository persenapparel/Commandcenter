// Supply receipts: reading a Ninja Transfers order email and splitting it across orders. Run: node tests/receipt-reader.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../receipt-reader.js');

// Layout of a real Ninja Transfers "Order NT-… confirmed" email (names and address left out).
const ninja = [
  'Ninja Transfers', '', 'ORDER #NT-1000001', 'Thank you for your purchase!', '', 'Order summary', '',
  '[img]\tGildan G185 Adult Heavy Blend 50/50 Hooded Sweatshirt × 2', 'BLACK / M', '$27.54',
  '[img]\tTeam 365 TT11L Men\'s Zone Performance Long-Sleeve T-Shirt × 1', 'WHITE / M', '$9.04',
  '[img]\tGildan G185 Adult Heavy Blend 50/50 Hooded Sweatshirt × 2', 'WHITE / 2XL', '$33.70',
  '[img]\tGildan G185 Adult Heavy Blend 50/50 Hooded Sweatshirt × 2', 'WHITE / M', '$23.14',
  '[img]\tDTF Gang Sheet Builder × 1', '20 Feet / VIVID AF', 'Reorder this design', '$129.99',
  '', 'Subtotal\t$223.41', 'Shipping\t$21.88', 'Taxes\t$17.36', 'Total\t$262.65 USD', '', 'Customer information'
].join('\n');

const rc = R.parseReceipt(ninja);
assert.equal(rc.vendor, 'Ninja Transfers');
assert.equal(rc.ref, 'NT-1000001');
assert.equal(rc.items.length, 5);
assert.deepEqual(rc.items.map((i) => [i.type, i.color, i.size, i.qty, i.price]), [
  ['blanks', 'black', 'M', 2, 27.54], ['blanks', 'white', 'M', 1, 9.04], ['blanks', 'white', '2XL', 2, 33.7],
  ['blanks', 'white', 'M', 2, 23.14], ['transfers', '', '', 1, 129.99]]);
assert.equal(rc.items[4].gang, true); assert.equal(rc.items[4].ft, 20);
assert.equal(rc.items[1].kind, 'longsleeve');
assert.equal(rc.total, 262.65); assert.equal(rc.shipping, 21.88); assert.equal(rc.tax, 17.36);
assert.equal(rc.ok, true, 'items add up to the subtotal');

// Small "by size" order.
const small = R.parseReceipt('ORDER #NT-1000002\n[img]\tDTF Transfers By Size × 1\nStyle #80-89\n$5.81\nSubtotal\t$5.81\nShipping\t$21.88\nTaxes\t$2.42\nTotal\t$30.11');
assert.equal(small.items.length, 1); assert.equal(small.items[0].type, 'transfers'); assert.equal(small.total, 30.11);

// Orders like the ones on the Orders page.
const design = 'Design: Left chest + full back';
const orders = [
  { kind: 'invoice', id: 'a', number: 'PA-INV-1', name: 'Customer A', created: '2026-12-12T10:00:00Z', stage: 'making', lines: [
    { name: 'Hoodie Size M', qty: 2, size: 'M', garment: 'White hoodie', detail: 'White hoodie · ' + design },
    { name: 'Hoodie Size XXL', qty: 2, size: 'XXL', garment: 'White hoodie', detail: 'White hoodie · ' + design },
    { name: 'Performance long sleeve Size M', qty: 1, size: 'M', garment: 'White athletic long-sleeve tee', detail: 'White athletic long-sleeve tee · ' + design },
    { name: '2XL fee', qty: 0, fee: true }] },
  { kind: 'invoice', id: 'b', number: 'PA-INV-2', name: 'Customer B', created: '2026-12-10T10:00:00Z', stage: 'new', lines: [
    { name: 'Tshirts Size M', qty: 4, size: 'M', garment: 'Black tee', detail: 'Design: Logo front 4x4 - 10x10 back' }] },
  { kind: 'invoice', id: 'c', number: 'PA-INV-3', name: 'Done order', created: '2026-11-01T10:00:00Z', stage: 'done', lines: [
    { name: 'Hoodie Size M', qty: 2, size: 'M', garment: 'Black hoodie' }] },
];
const picks = R.suggest({ ...rc, date: '2026-12-13' }, orders);
// White hoodies and the long sleeve go to Customer A; the black hoodies match no open order (B wants tees) so stay as stock.
assert.deepEqual(picks.blanks, [[], [{ ref: 'invoice:a', qty: 1 }], [{ ref: 'invoice:a', qty: 2 }], [{ ref: 'invoice:a', qty: 2 }], []]);
assert.ok(picks.gang.includes('invoice:a') && picks.gang.includes('invoice:b') && !picks.gang.includes('invoice:c'));

const p = R.plan(rc, orders, picks, {});
const cents = (n) => Math.round(n * 100);
assert.equal(cents(p.toOrders) + cents(p.stock), cents(262.65), 'every cent of the receipt is somewhere');
assert.equal(cents(Object.values(p.perOrder).reduce((a, b) => a + b, 0)), cents(p.toOrders));
assert.equal(p.over, false);
assert.ok(p.perOrder['invoice:a'] > p.perOrder['invoice:b'], 'A has the blanks and a share of the sheet');
const sheet = p.items.filter((i) => /Gang Sheet/.test(i.name));
assert.equal(sheet.length, 2, 'the gang sheet is split into one line per order');
// A has 5 pieces with a left chest and a full back; B has 4 with a 4x4 front and a 10x10 back. The sheet is shared by print area.
const areaA = R.printArea(orders[0]), areaB = R.printArea(orders[1]);
assert.ok(areaA > areaB);
assert.ok(Math.abs(sheet[0].withFees / sheet[1].withFees - areaA / areaB) < 0.02, 'split by print area');

// Shares always add up.
assert.deepEqual(R.shareCents(10, [1, 1, 1]).map(cents), [334, 333, 333]);
assert.equal(R.normSize('XXL'), '2XL');
console.log('receipt-reader: all good');
