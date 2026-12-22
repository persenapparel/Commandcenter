// Barcodes (barcode.js) and the Stock boxes helpers (stock-boxes.js): codes, scanning, labels, at a glance.
// Run: node --test tests/stock-boxes.test.mjs   (no browser, no database)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const B = require('../barcode.js');
globalThis.PersenBarcode = B;
const SB = require('../stock-boxes.js');

test('barcode: Code 128 set B, with start, check digit and stop', () => {
  // Every pattern is 11 modules (stop 13). Checked against python-barcode for every character used here.
  const m = B.modules('PA000123');
  assert.equal(m.length, 11 * (1 + 8 + 1) + 13);
  assert.ok(m.startsWith('11010010000'), 'start B');
  assert.ok(m.endsWith('1100011101011'), 'stop');
  assert.deepEqual(B.values('PA000123'), [104, 48, 33, 16, 16, 16, 17, 18, 19, 69, 106]);
  // The same string from python-barcode 0.16.1 (it stays in set B for this text).
  assert.equal(B.modules('Hello-1/2 x.Z'), '1101001000011000101000101100100001100101000011001010000100011110101001101110010011100110101110011001100111001011011001100111100100101001100111011101100010110010100001100011101011');
});

test('barcode: refuses what a scanner label should not hold', () => {
  for (const bad of ['', 'é', 'a'.repeat(41), 'a<b']) assert.throws(() => B.values(bad), /can only hold/);
  const svg = B.svg('BX0007');
  assert.match(svg, /^<svg class="pa-barcode"/);
  assert.match(svg, /aria-label="Barcode BX0007"/);
  assert.ok((svg.match(/<rect /g) || []).length > 20);
});

const BOXES = [{ id: 'b1', code: 'BX0001', name: 'Black tees', location: 'Shelf A' }, { id: 'b2', code: 'BX0002', name: 'Eagles' }];
const STOCK = [
  { id: 's1', barcode: 'PA000001', product_name: 'Gildan 64000 Softstyle Tee', color: 'Black', size: 'L', quantity: 9, reorder_at: 5, box_id: 'b1', updated_at: '2026-12-22T23:00:00Z' },
  { id: 's2', barcode: 'PA000002', product_name: 'Gildan 64000 Softstyle Tee', color: 'Black', size: 'M', quantity: 3, reorder_at: 5, box_id: 'b1', updated_at: '2026-12-21T10:00:00Z' },
  { id: 's3', barcode: 'PA000003', product_name: 'Rocky Point Eagles Hoodie', color: 'Navy', size: 'YM', quantity: 4, reorder_at: 2, box_id: 'b2', updated_at: '2026-12-21T10:00:00Z' },
  { id: 's4', barcode: 'PA000004', product_name: 'Christmas Collection Hoodie', color: 'Red', size: 'XL', quantity: 0, reorder_at: 5, box_id: null },
  { id: 's5', barcode: 'PA000005', product_name: 'Christmas Collection Hoodie', color: 'Red', size: 'M', quantity: 2, reorder_at: 5, box_id: null }
];
const CATALOG = [{ name: 'Rocky Point Eagles Hoodie', inventory_type: 'sales' }, { name: 'Christmas Collection Hoodie', inventory_type: 'sales' }];

test('at a glance: pieces, blanks vs finished, boxes, low and out, last counted', () => {
  const f = SB.facts(STOCK, CATALOG, BOXES);
  assert.equal(f.pieces, 18); assert.equal(f.blanks, 12); assert.equal(f.finished, 6);
  assert.equal(f.products, 3); assert.equal(f.sizes, 4); assert.equal(f.boxes, 2);
  assert.equal(f.loose, 1, 'the red M hoodie is not boxed (the empty XL does not count)');
  assert.deepEqual(f.low.map((r) => r.id), ['s5', 's2']);
  assert.equal(f.out, 1);
  assert.equal(f.last, '2026-12-22T23:00:00Z');
  assert.equal(f.most.id, 's1');
  const html = SB.factsHtml(f);
  assert.match(html, /18<\/strong><small>pieces on hand/);
  assert.match(html, /Running low: Christmas Collection Hoodie Red M: 2 · Gildan 64000 Softstyle Tee Black M: 3\./);
  const empty = SB.facts([], [], []);
  assert.equal(empty.pieces, 0); assert.equal(empty.most, null);
  assert.match(SB.factsHtml(empty), /Never<\/strong><small>last counted/);
});

test('scan: a box code opens the box, an item code finds the item and its box, case and spaces ignored', () => {
  const box = SB.findCode(' bx0001 ', STOCK, BOXES);
  assert.equal(box.kind, 'box'); assert.deepEqual(box.rows.map((r) => r.size), ['M', 'L'], 'sizes in size order');
  const item = SB.findCode('pa000003', STOCK, BOXES);
  assert.equal(item.kind, 'item'); assert.equal(item.row.id, 's3'); assert.equal(item.box.name, 'Eagles');
  assert.equal(SB.findCode('PA000005', STOCK, BOXES).box, null);
  assert.equal(SB.findCode('PA999999', STOCK, BOXES), null);
  assert.equal(SB.findCode('', STOCK, BOXES), null);
});

test('labels: one per size or one per piece, sheet or label printer, text escaped', () => {
  const one = SB.labelSheet(STOCK.slice(0, 2));
  assert.equal(one.count, 2);
  assert.match(one.html, /grid-template-columns:repeat\(3,2.625in\)/);
  assert.equal((one.html.match(/class="lab"/g) || []).length, 2);
  assert.match(one.html, /Black · M<\/div><svg/);
  const each = SB.labelSheet(STOCK.slice(0, 2), { copies: 'each', size: 'roll' });
  assert.equal(each.count, 12);
  assert.match(each.html, /size:2.25in 1.25in/);
  assert.equal(SB.labelSheet(STOCK, { copies: 'each', max: 5 }).count, 5, 'stops at the most per print');
  assert.equal(SB.labelSheet([{ ...STOCK[3], quantity: 0 }], { copies: 'each' }).count, 1, 'a size with none still gets one label');
  const bad = SB.labelSheet([{ ...STOCK[0], product_name: '<img src=x onerror=alert(1)>' }]);
  assert.doesNotMatch(bad.html, /<img/);
});

test('box label: name, place, code, pieces and what is inside', () => {
  const html = SB.boxLabel([BOXES[0]], STOCK);
  assert.match(html, /<h1>Black tees<\/h1><p class="loc">Shelf A<\/p><svg/);
  assert.match(html, /BX0001<\/p><p class="sum">12 pieces · 2 sizes<\/p>/);
  assert.match(html, /Gildan 64000 Softstyle Tee · Black · M <b>3<\/b>/);
  assert.equal((SB.boxLabel(BOXES, STOCK).match(/class="box"/g) || []).length, 2, 'one page per box');
});
