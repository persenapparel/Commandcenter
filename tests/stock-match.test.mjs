// Stock helpers (stock-match.js): size spellings, reading a pasted count, matching an order to Stock.
// Run: node --test tests/stock-match.test.mjs   (no browser, no database)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../stock-match.js');

test('sizes: one spelling for each, youth kept apart from adult', () => {
  const cases = { M: 'M', medium: 'M', 'X-Large': 'XL', XXL: '2XL', '2x': '2XL', xxxl: '3XL', '5XL': '5XL', 'Youth M': 'YM', YM: 'YM', 'y-l': 'YL', 'Youth XL': 'YXL', 'Adult L': 'L', OSFA: 'OS', 'one size': 'OS', 'Youth 2XL': '', banana: '', '': '' };
  for (const [k, v] of Object.entries(cases)) assert.equal(S.sizeOf(k), v, k);
  assert.ok(S.SIZES.indexOf('YXL') < S.SIZES.indexOf('XS'), 'youth sizes listed first');
});

test('paste: one size per line, or a size list, commas or tabs, header skipped, repeats added together', () => {
  const out = S.parseCount([
    'Product,Color,Size,Qty',
    'Gildan 64000 Softstyle Tee, Black, M, 12',
    'Rocky Point Eagles Hoodie\tNavy\tYM 5\tS 3\tL:2',
    '',
    '# a comment line is skipped',
    'gildan 64000 softstyle tee, black, Medium, 3'
  ].join('\n'));
  assert.deepEqual(out.problems, []);
  assert.deepEqual(out.rows.map((r) => [r.product, r.color, r.size, r.quantity]), [
    ['Gildan 64000 Softstyle Tee', 'Black', 'M', 15],
    ['Rocky Point Eagles Hoodie', 'Navy', 'YM', 5],
    ['Rocky Point Eagles Hoodie', 'Navy', 'S', 3],
    ['Rocky Point Eagles Hoodie', 'Navy', 'L', 2]
  ]);
  assert.equal(out.merged.length, 1);
  assert.match(out.merged[0], /lines 2 and 6 added together \(15\)/);
});

test('paste: every bad line is named, with what is wrong', () => {
  const out = S.parseCount('Tee, Black\n, Red, M, 2\nTee, , M, 2\nTee, Red, ZZ 4\nTee, Red, M, 2.5\nTee, Red, M, -1');
  assert.equal(out.rows.length, 0);
  assert.deepEqual(out.problems.map((p) => p.split(':')[0]), ['Line 1', 'Line 2', 'Line 3', 'Line 4', 'Line 5', 'Line 6']);
  assert.match(out.problems[0], /product, color, size, how many/);
  assert.match(out.problems[2], /color is missing/);
  assert.match(out.problems[3], /"ZZ 4" isn't a size and a number/);
});

test('paste: too many sizes at once is a problem, not a silent cut', () => {
  const lines = Array.from({ length: 30 }, (_, i) => `Tee ${i}, Black, S 1, M 1, L 1`).join('\n');
  assert.match(S.parseCount(lines, { max: 50 }).problems.at(-1), /90 sizes in one paste\. Save 50 or fewer/);
});

const STOCK = [
  { product_name: 'Gildan 64000 Softstyle Tee', color: 'Black', size: 'M', quantity: 12 },
  { product_name: 'Gildan 64000 Softstyle Tee', color: 'Black', size: 'S', quantity: 1 },
  { product_name: 'Gildan 64000 Softstyle Tee', color: 'White', size: 'M', quantity: 5 },
  { product_name: 'Gildan 18500 Hoodie', color: 'Navy', size: 'L', quantity: 7 },
  { product_name: 'Gildan 18500 Hoodie', color: 'Navy', size: 'XL', quantity: 0 },
  { product_name: 'Rocky Point Eagles Hoodie', color: 'Navy', size: 'L', quantity: 3, inventory_type: 'sales' },
  { product_name: 'Rocky Point Eagles Hoodie', color: 'Navy', size: 'YM', quantity: 4, inventory_type: 'sales' },
  { product_name: 'Bella Canvas 3001', color: 'Black', size: 'M', quantity: 4 }
];

test('order: the style number, color and size find the blank; another brand of the same kind is only a maybe', () => {
  const m = S.matchOrder([{ name: 'PendLuxe Detailing Tshirts', size: 'M', quantity: 4, description: '64000 Black - Design provided via SMS' }], STOCK);
  const l = m.lines[0];
  assert.equal(l.level, 'exact');
  assert.deepEqual(l.matches.map((x) => [x.product, x.color, x.size, x.have, x.level]), [
    ['Gildan 64000 Softstyle Tee', 'Black', 'M', 12, 'exact'],
    ['Bella Canvas 3001', 'Black', 'M', 4, 'close']
  ]);
  assert.equal(l.have, 12);
  assert.equal(m.have, 4, 'counts no more than the order needs');
});

test('order: the wrong color or size is never offered', () => {
  const m = S.matchOrder([{ name: 'Tees', size: 'L', quantity: 2, description: '64000 White' }], STOCK);
  assert.deepEqual(m.lines[0].matches, []);
});

test('order: finished goods match by their own name; another team in the same color does not', () => {
  const m = S.matchOrder([
    { name: 'Eagles hoodie', size: 'Youth M', quantity: 2 },
    { name: 'Custom Rocky Point Fishing Team hoodie', size: 'L', quantity: 100, description: 'navy-and-white design' }
  ], STOCK);
  assert.deepEqual(m.lines[0].matches.map((x) => [x.product, x.size, x.have, x.level]), [['Rocky Point Eagles Hoodie', 'YM', 4, 'exact']]);
  const fishing = m.lines[1].matches;
  assert.ok(!fishing.some((x) => x.product === 'Rocky Point Eagles Hoodie'), 'a printed Eagles hoodie is not offered for the Fishing Team order');
  assert.deepEqual(fishing.map((x) => [x.product, x.level]), [['Gildan 18500 Hoodie', 'close']], 'the plain navy blank is a maybe');
});

test('order: fee and shipping lines are skipped, empty sizes or zero stock never count', () => {
  const m = S.matchOrder([{ name: '2XL fee', size: 'XXL', quantity: 2 }, { name: 'Shipping', quantity: 1 }, { name: 'Hoodie', size: 'XL', quantity: 1, description: 'Navy 18500' }], STOCK);
  assert.equal(m.lines.length, 1);
  assert.deepEqual(m.lines[0].matches, [], 'the navy XL row has 0');
});

test('order: no size on the line lists every size of the match', () => {
  const m = S.matchOrder([{ name: 'Softstyle tees', quantity: 50, description: '64000 Black' }], STOCK);
  assert.deepEqual(m.lines[0].matches.filter((x) => x.level === 'exact').map((x) => x.size).sort(), ['M', 'S']);
  assert.equal(m.lines[0].have, 13);
});

test('order: odd input does not throw', () => {
  assert.deepEqual(S.matchOrder(null, STOCK).lines, []);
  assert.deepEqual(S.matchOrder([null, {}, { name: 'x', quantity: 'a' }], null).lines, []);
});
