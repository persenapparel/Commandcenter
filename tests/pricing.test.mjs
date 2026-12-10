// Unit tests for pricing.js (no browser, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../pricing.js');
const S = P.normalize({});

test('gang sheet layout: 4 fronts or 2 backs across a 22" sheet', () => {
  const f = P.sheetLength([{ w: 4.5, h: 4.5, count: 8 }], { width: 22, gap: 0.5 });
  assert.equal(f.fits[0].across, 4); assert.equal(f.inches, 10);
  const b = P.sheetLength([{ w: 10, h: 10, count: 3 }], { width: 22, gap: 0.5 });
  assert.equal(b.fits[0].across, 2); assert.equal(b.inches, 21);
  assert.equal(P.sheetLength([{ w: 30, h: 30, count: 1 }], { width: 22, gap: 0.5 }).inches, Infinity);
});

test('cheapest sheets cover the length and prefer cheaper long sheets', () => {
  const r = P.cheapestSheets(200, S.ninja); // 16.7 ft
  assert.ok(r.feet * 12 >= 200);
  const sum = r.sheets.reduce((n, ft) => n + ft * 12 * 22 * S.ninja.sheets.find((s) => s.ft === ft).rate, 0);
  assert.ok(Math.abs(sum - r.cost) < 0.05);
  assert.equal(P.cheapestSheets(0, S.ninja).cost, 0);
});

test('price per shirt never goes up with quantity, always covers cost plus minimum profit', () => {
  for (const g of S.garments) for (const ids of [['front'], ['back'], ['front', 'back']]) {
    const rows = P.sheet(S, g.id, ids);
    for (let i = 1; i < rows.length; i++) assert.ok(rows[i].price <= rows[i - 1].price, `${g.id} ${ids} q${rows[i].qty}`);
    for (const r of rows) assert.ok(r.price - r.costEach >= S.minProfit - 0.01, `${g.id} ${ids} q${r.qty} profit ${r.price - r.costEach}`);
  }
});

test('one shirt shares a sheet instead of paying for a whole one', () => {
  const one = P.quote(S, 'tee', 1, ['front', 'back']);
  assert.equal(one.cost.sheets.shared, true);
  assert.ok(one.cost.transfers < 8, 'transfers for one shirt ' + one.cost.transfers);
  assert.ok(one.price < 40 && one.price > 20, 'one tee front+back ' + one.price);
});

test('India supplier is used only from its minimum quantity and only when cheaper', () => {
  const s = P.normalize({ garments: [{ id: 'tee', name: 'T-shirt', cost: 4.5, cost2x: 6, cost3x: 7.5, india: 3 }], india: { extraPlacement: 0.75, shippingEach: 2.5, dutyPct: 20, orderFee: 50 } });
  assert.equal(P.quote(s, 'tee', 99, ['front']).india, null);
  const q = P.quote(s, 'tee', 200, ['front', 'back']);
  assert.equal(q.cost.source, 'india');
  // landed = (3 + 0.75 extra) * 1.2 duty + 2.5 ship + 50/200
  assert.equal(q.costEach, Math.round(((3 + 0.75) * 1.2 + 2.5 + 0.25) * 100) / 100);
  assert.equal(P.quote(s, 'tee', 200, ['front', 'back'], 'inhouse').cost.source, 'inhouse');
});

test('line items: one line per size with 2XL/3XL extra, and the private cost', () => {
  const li = P.lineItems(S, 'tee', { S: 2, M: 3, XXL: 1, XXXL: 1 }, ['front'], { design: 'Logo' });
  assert.equal(li.qty, 7); assert.deepEqual(li.items.map((x) => x.size), ['S', 'M', 'XXL', 'XXXL']);
  const base = li.items[0].unit_price;
  assert.equal(li.items[2].unit_price, base + S.up2x); assert.equal(li.items[3].unit_price, base + S.up3x);
  assert.ok(li.items.every((x) => !('cost' in x) && !('cost_each' in x)), 'cost must not go on the invoice');
  assert.ok(li.cost > 0 && li.cost < li.subtotal);
  assert.equal(P.lineItems(S, 'tee', {}, ['front']), null);
});

test('profit report: known costs, losses and thin jobs; drafts, voids and estimates skipped', () => {
  const inv = [
    { id: 'a', invoice_number: 'A', document_type: 'Invoice', status: 'Sent', subtotal: 200, discount_amount: 0, created_at: '2026-12-01' },
    { id: 'b', invoice_number: 'B', document_type: 'Invoice', status: 'Paid', subtotal: 100, discount_amount: 10, created_at: '2026-12-02' },
    { id: 'c', invoice_number: 'C', document_type: 'Invoice', status: 'Sent', subtotal: 50, discount_amount: 0, created_at: '2026-12-03' },
    { id: 'd', document_type: 'Invoice', status: 'Draft', subtotal: 9 }, { id: 'e', document_type: 'Estimate', status: 'Sent', subtotal: 9 }, { id: 'f', document_type: 'Invoice', status: 'Void', subtotal: 9 },
  ];
  const r = P.profitReport(inv, [{ invoice_id: 'a', amount: 50 }], { a: 120, b: 95 });
  assert.equal(r.rows.length, 3); assert.equal(r.known, 2); assert.equal(r.unknown, 1);
  assert.equal(r.rows.find((x) => x.id === 'b').flag, 'loss');
  assert.equal(r.rows.find((x) => x.id === 'a').flag, 'ok'); assert.equal(r.rows.find((x) => x.id === 'a').paid, 50);
  assert.equal(r.profit, 80 - 5);
});

test('normalize keeps old or partial settings working', () => {
  const s = P.normalize({ tiers: [{ min: 12, margin: 40 }], garments: [{ name: 'X', cost: '5' }], ninja: { sheets: [] } });
  assert.equal(s.tiers[0].min, 1); assert.equal(s.garments[0].cost, 5); assert.ok(s.ninja.sheets.length > 0);
});

test('customer price is the same whoever makes it; only my cost and profit change', () => {
  const s = P.normalize({ garments: [{ id: 'tee', name: 'T-shirt', cost: 4.5, india: 3 }] });
  const here = P.quote(s, 'tee', 200, ['front', 'back'], 'inhouse'), away = P.quote(s, 'tee', 200, ['front', 'back'], 'india'), best = P.quote(s, 'tee', 200, ['front', 'back']);
  assert.equal(here.price, away.price); assert.equal(best.price, here.price);
  assert.ok(away.costEach < here.costEach && away.profitEach > here.profitEach);
  const a = P.lineItems(s, 'tee', { M: 150, L: 50 }, ['front'], { source: 'india' }), b = P.lineItems(s, 'tee', { M: 150, L: 50 }, ['front'], { source: 'inhouse' });
  assert.deepEqual(a.items, b.items); assert.ok(a.cost < b.cost);
  assert.equal(P.DEFAULTS.india.dutyPct, 0, 'no supplier numbers are prefilled');
});

test('every price keeps at least the minimum profit per shirt', () => {
  const s = P.normalize({});
  for (const g of s.garments) for (const r of P.sheet(s, g.id, ['front', 'back'])) assert.ok(r.profitEach >= s.minProfit - 0.001, g.id + ' ' + r.qty);
  assert.equal(s.minProfit, 6);
});

test('blanks to order subtract what inventory already has, any size spelling', () => {
  const b = P.blankOrder({ S: 2, M: 10, XL: 1, XXL: 3 }, [{ size: 'Medium', quantity: 2 }, { size: 's', quantity: 5 }, { size: '2XL', quantity: 1 }, { size: 'XXL', quantity: 1 }, { size: 'L', quantity: 9 }]);
  assert.deepEqual(b.rows.map((r) => [r.size, r.need, r.have, r.order]), [['S', 2, 5, 0], ['M', 10, 2, 8], ['XL', 1, 0, 1], ['XXL', 3, 2, 1]]);
  assert.equal(b.order, 10); assert.equal(b.have, 6); assert.equal(b.need, 16);
  assert.equal(P.blankOrder({ M: 3 }, []).order, 3);
  assert.equal(P.sizeKey('X-Large'), 'XL'); assert.equal(P.sizeKey('3x'), 'XXXL'); assert.equal(P.sizeKey('OSFA'), null);
});

test('design size: typed-in sizes and repeated sizes are priced by their real area', () => {
  const s = P.normalize({});
  const small = P.quote(s, 'tee', 24, ['front']), full = P.quote(s, 'tee', 24, ['front-full']), custom = P.quote(s, 'tee', 24, [{ name: 'Front', w: 10, h: 10 }]);
  assert.ok(full.costEach > small.costEach); assert.equal(custom.costEach, full.costEach);
  const sleeves = P.quote(s, 'tee', 24, ['sleeve', 'sleeve']);
  assert.ok(sleeves.cost.transfers > P.quote(s, 'tee', 24, ['sleeve']).cost.transfers);
  assert.equal(P.placementsOf(s, [{ w: 99, h: 0 }])[0].w, 30);
  // Old saved settings keep their sizes and get the new ones added.
  const old = P.normalize({ placements: [{ id: 'front', name: 'Front (4.5" chest)', w: 4, h: 4 }, { id: 'back', name: 'Back', w: 10, h: 10 }] });
  assert.equal(old.placements.find((p) => p.id === 'front').w, 4); assert.ok(old.placements.some((p) => p.id === 'front-full'));
  assert.equal(old.placements.find((p) => p.id === 'back').spot, 'back');
});

test('S&S catalog: searchable, grouped, and old saved lists still get the new items', () => {
  const s = P.normalize({});
  assert.ok(s.garments.length >= 50);
  for (const id of ['g5000', 'g18500', 'st350', 'g8800', 'r112']) assert.ok(s.garments.some((g) => g.id === id), id);
  assert.ok(P.findGarments(s, 'gildan 18500').some((g) => g.id === 'g18500'));
  assert.ok(P.categories(s).includes('Polos') && P.categories(s).includes('Performance'));
  const old = P.normalize({ garments: [{ id: 'tee', name: 'My tee', cost: 3 }], removed: ['g5000'] });
  assert.equal(old.garments[0].name, 'My tee', 'owner garments stay first and unchanged');
  assert.ok(!old.garments.some((g) => g.id === 'g5000'), 'removed items stay removed');
  assert.ok(old.garments.some((g) => g.id === 'g18500'), 'new catalog items are added');
});

test('size add-ons 2XL +2.50, 3XL +4, 4XL +5.50, 5XL +7; older saved up2x/up3x still read', () => {
  const li = P.lineItems({}, 'g5000', { M: 1, XXL: 1, XXXL: 1, XXXXL: 1, XXXXXL: 1 }, ['front-full']);
  const by = Object.fromEntries(li.items.map((x) => [x.size, x.unit_price]));
  assert.deepEqual([by.XXL - by.M, by.XXXL - by.M, by.XXXXL - by.M, by.XXXXXL - by.M], [2.5, 4, 5.5, 7]);
  const old = P.normalize({ up2x: 3, up3x: 5 });
  assert.equal(old.ups.XXL, 3); assert.equal(old.ups.XXXL, 5);
  assert.equal(P.sizeKey('5XL'), 'XXXXXL');
});

test('100+ pieces: marked for the owner to price, with the bulk supplier hint; owner price is used', () => {
  const q = P.quote({}, 'hoodie', 120, ['front-full']);
  assert.equal(q.ownerPrice, true); assert.equal(q.bulkHint, 15);
  assert.equal(P.quote({}, 'tee', 99, ['front-full']).ownerPrice, false);
  const li = P.lineItems({}, 'tee', { M: 100, XXL: 20 }, ['front-full'], { price: 10 });
  assert.equal(li.ownerSet, true);
  assert.equal(li.items.find((x) => x.size === 'M').unit_price, 10);
  assert.equal(li.items.find((x) => x.size === 'XXL').unit_price, 12.5);
});

test('hats and bags are one size: no size add-ons', () => {
  const li = P.lineItems({}, 'r112', { S: 10, XXL: 2 }, ['front']);
  assert.equal(li.items.length, 1); assert.equal(li.items[0].size, 'One size'); assert.equal(li.items[0].quantity, 12);
});

test('orders under 50 pieces always keep at least 50% profit, even if the tiers are set lower', () => {
  for (const g of S.garments) for (const r of P.sheet(S, g.id, ['front-full'], [1, 6, 12, 24, 48])) assert.ok(r.price >= 2 * r.costEach - 0.01, `${g.id} q${r.qty}`);
  const low = P.normalize({ tiers: [{ min: 1, margin: 20 }] });
  assert.ok(P.quote(low, 'tee', 49, ['front-full']).marginPct >= 50);
  assert.equal(P.quote(low, 'tee', 50, ['front-full']).tier.margin, 20);
});

test('every quantity 1-99: never more per piece than a smaller order, and under 50 pieces at least 50% profit', () => {
  for (const g of S.garments) for (const ids of [['front'], ['front-full'], ['front', 'back']]) {
    let prev = Infinity;
    for (let n = 1; n < S.ownerPriceMin; n++) {
      const r = P.quote(S, g.id, n, ids);
      assert.ok(r.price <= prev, `${g.id} ${ids} ${n}: ${r.price} > ${prev}`); prev = r.price;
      assert.ok(r.price - r.costEach >= S.minProfit - 0.01);
      if (n < 50) assert.ok(r.price >= 2 * r.costEach - 0.01, `${g.id} ${ids} ${n}`);
    }
  }
});

test('discounts: in-person shows +pct then takes it off (pays the normal price); extra % or $ comes off after', () => {
  const L = [{ qty: 12, unit: 20 }, { qty: 2, unit: 22.5 }];
  const a = P.discountQuote(L, { inPerson: true });
  assert.equal(a.total, 285); assert.equal(a.lines[0].unit, 22.22); assert.ok(a.listSubtotal > 285);
  assert.equal(a.invoice.discount_type, 'Fixed'); assert.equal(Math.round((a.listSubtotal - a.invoice.discount_amount) * 100), 28500);
  const b = P.discountQuote(L, { type: 'Percent', value: 10 });
  assert.equal(b.total, 256.5); assert.deepEqual(b.invoice, { discount_type: 'Percent', discount_value: 10, discount_amount: 28.5 });
  const c = P.discountQuote(L, { inPerson: true, type: 'Fixed', value: 1000 });
  assert.equal(c.total, 0, 'a $ discount never goes below zero');
  assert.equal(P.discountQuote(L, {}).discountAmount, 0);
});
