// Unit tests for pricing.js (no browser, no network).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const P = createRequire(import.meta.url)('../pricing.js');
const S = P.normalize({});
// What a customer pays per piece in one size: the garment line plus its size-fee line (if any).
const each = (li, size) => li.items.filter((x) => x.size === size).reduce((n, x) => n + x.unit_price, 0);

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
    // 100+ made by the bulk supplier use the markup by order size instead of the minimum profit.
    // Dollars mode (default): every shirt makes at least the profit set for its order size.
    for (const r of rows) if (!r.bulk) assert.ok(r.price - r.costEach >= P.profitFor(S, r.qty) - 0.01, `${g.id} ${ids} q${r.qty} profit ${r.price - r.costEach}`);
    for (const r of rows) if (r.bulk) assert.ok(r.bulk.profitEach > 0 && r.bulk.youEach >= r.bulk.handling, `${g.id} ${ids} q${r.qty} bulk profit`);
  }
});

test('one shirt shares a sheet instead of paying for a whole one', () => {
  const one = P.quote(S, 'tee', 1, ['front', 'back']);
  assert.equal(one.cost.sheets.shared, true);
  assert.ok(one.cost.transfers < 8, 'transfers for one shirt ' + one.cost.transfers);
  assert.ok(one.price < 40 && one.price > 15, 'one tee front+back ' + one.price);
});

test('India supplier is used only from its minimum quantity and only when cheaper', () => {
  const s = P.normalize({ garments: [{ id: 'tee', name: 'T-shirt', cost: 4.5, cost2x: 6, cost3x: 7.5, india: 3 }], india: { auto: true, extraPlacement: 0.75, shippingEach: 2.5, dutyPct: 20, orderFee: 50 } });
  assert.equal(P.quote(s, 'tee', 99, ['front']).india, null);
  const q = P.quote(s, 'tee', 200, ['front', 'back']);
  assert.equal(q.cost.source, 'india');
  // landed = (3 + 0.75 extra) * 1.2 duty + 2.5 ship + 50/200
  assert.equal(q.costEach, Math.round(((3 + 0.75) * 1.2 + 2.5 + 0.25) * 100) / 100);
  assert.equal(P.quote(s, 'tee', 200, ['front', 'back'], 'inhouse').cost.source, 'inhouse');
});

test('line items: one line per size at the same price, then a separate size-fee line for 2XL/3XL', () => {
  const li = P.lineItems(S, 'tee', { S: 2, M: 3, XXL: 1, XXXL: 1 }, ['front'], { design: 'Logo' });
  assert.equal(li.qty, 7); assert.deepEqual(li.items.map((x) => x.size), ['S', 'M', 'XXL', 'XXXL', 'XXL', 'XXXL']);
  const base = li.items[0].unit_price;
  assert.ok(li.items.slice(0, 4).every((x) => x.unit_price === base && !x.fee), 'every size is the same garment price');
  assert.deepEqual(li.items.slice(4).map((x) => [x.name, x.quantity, x.unit_price, x.fee]), [['2XL size fee', 1, S.up2x, true], ['3XL size fee', 1, S.up3x, true]]);
  assert.equal(each(li, 'XXL'), base + S.up2x); assert.equal(each(li, 'XXXL'), base + S.up3x);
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
  // Below the 100+ bulk pricing (here: supplier from 50 pieces), the price comes from making it yourself.
  const s = P.normalize({ garments: [{ id: 'tee', name: 'T-shirt', cost: 4.5, india: 3 }], india: { minQty: 50 } });
  const here = P.quote(s, 'tee', 80, ['front', 'back'], 'inhouse'), away = P.quote(s, 'tee', 80, ['front', 'back'], 'india'), best = P.quote(s, 'tee', 80, ['front', 'back']);
  assert.equal(here.price, away.price); assert.equal(best.price, here.price);
  assert.ok(away.costEach < here.costEach && away.profitEach > here.profitEach);
  const a = P.lineItems(s, 'tee', { M: 60, L: 20 }, ['front'], { source: 'india' }), b = P.lineItems(s, 'tee', { M: 60, L: 20 }, ['front'], { source: 'inhouse' });
  assert.deepEqual(a.items, b.items); assert.ok(a.cost < b.cost);
  assert.equal(P.DEFAULTS.india.dutyPct, 0, 'no supplier numbers are prefilled');
});

test('every price keeps at least the minimum profit per shirt (% mode)', () => {
  const s = P.normalize({ profitMode: 'percent' });
  for (const g of s.garments) for (const r of P.sheet(s, g.id, ['front', 'back'])) if (!r.bulk) assert.ok(r.profitEach >= s.minProfit - 0.001, g.id + ' ' + r.qty);
  assert.equal(s.minProfit, 4);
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
  const by = Object.fromEntries(P.SIZES.map((z) => [z, each(li, z)]));
  assert.deepEqual([by.XXL - by.M, by.XXXL - by.M, by.XXXXL - by.M, by.XXXXXL - by.M], [2.5, 4, 5.5, 7]);
  const old = P.normalize({ up2x: 3, up3x: 5 });
  assert.equal(old.ups.XXL, 3); assert.equal(old.ups.XXXL, 5);
  assert.equal(P.sizeKey('5XL'), 'XXXXXL');
});

test('100+ pieces (Harsh suggestions on): suggested from the bulk supplier, owner can change it; no supplier cost = owner types it', () => {
  const H = { india: { auto: true } };
  const q = P.quote(H, 'hoodie', 120, ['front-full']);
  assert.equal(q.ownerPrice, true); assert.equal(q.suggested, true); assert.equal(q.needsPrice, false); assert.equal(q.bulkHint, 12);
  const crew = P.quote(H, 'crew', 120, ['front-full']);
  assert.equal(crew.needsPrice, true, 'no bulk supplier price for crewnecks yet');
  assert.equal(P.quote({}, 'tee', 99, ['front-full']).ownerPrice, false);
  const li = P.lineItems({}, 'tee', { M: 100, XXL: 20 }, ['front-full'], { price: 10 });
  assert.equal(li.ownerSet, true);
  assert.equal(li.items.find((x) => x.size === 'M').unit_price, 10);
  assert.equal(each(li, 'XXL'), 12.5);
});

test('hats and bags are one size: no size add-ons', () => {
  const li = P.lineItems({}, 'r112', { S: 10, XXL: 2 }, ['front']);
  assert.equal(li.items.length, 1); assert.equal(li.items[0].size, 'One size'); assert.equal(li.items[0].quantity, 12);
});

test('the optional small-order floor still works when the owner turns it on (off by default since Dec 11)', () => {
  assert.equal(S.smallOrderQty, 1); assert.equal(S.smallOrderMargin, 0);
  const low = P.normalize({ tiers: [{ min: 1, margin: 20 }], smallOrderQty: 50, smallOrderMargin: 50, pricingVersion: 3, profitMode: 'percent' });
  assert.ok(P.quote(low, 'tee', 49, ['front-full']).marginPct >= 50);
  assert.equal(P.quote(low, 'tee', 50, ['front-full']).tier.margin, 20);
});

test('every quantity 1-99: never more per piece than a smaller order, and at least the minimum profit', () => {
  for (const g of S.garments) for (const ids of [['front'], ['front-full'], ['front', 'back']]) {
    let prev = Infinity;
    for (let n = 1; n < S.ownerPriceMin; n++) {
      const r = P.quote(S, g.id, n, ids);
      assert.ok(r.price <= prev, `${g.id} ${ids} ${n}: ${r.price} > ${prev}`); prev = r.price;
      assert.ok(r.price - r.costEach >= S.minProfit - 0.01);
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

test('100+ bulk price: supplier cost + shipping + handling, plus profit by order size, rounded up', () => {
  const s = P.normalize({ maxStepDrop: 0, india: { auto: true } }); // the Harsh formula on its own (smooth scale off)
  // Owner's numbers: tee $7, long sleeve $10, hoodie $12 DTF / $17 embroidery; $1.50 handling; $1 shipping estimate.
  const tee = P.quote(s, 'g5000', 100, ['front-full']);
  assert.deepEqual([tee.bulk.base, tee.bulk.ship, tee.bulk.handling, tee.bulk.markupPct], [7, 1, 1.5, 25]);
  assert.equal(tee.price, 12);             // (7 + 1 + 1.5) × 1.25 = 11.88 → 12.00
  assert.equal(tee.bulk.youEach, 4);       // handling 1.50 + profit 2.50
  assert.equal(P.quote(s, 'g5400', 100, ['front-full']).price, 16);     // (10+1+1.5)×1.25 = 15.63 → 16.00
  // Hoodies are raised 15% (they sell for more everywhere): (12+1+1.5)×1.25×1.15 = 20.84 → 21.00
  assert.equal(P.quote(s, 'g18500', 100, ['front-full']).price, 21);
  const emb = P.quote(s, 'g18500', 100, ['front'], 'best', undefined, { deco: 'emb' });
  assert.equal(emb.bulk.deco, 'emb'); assert.equal(emb.price, 28.5);   // (17+1+1.5)×1.25×1.15 = 28.03 → 28.50
  // Profit steps down as orders get bigger.
  assert.deepEqual([100, 250, 500, 1000].map((q) => P.quote(s, 'g5000', q, ['front-full']).price), [12, 11.5, 11, 11]);
  // Real shipping for the order is split across the pieces.
  const shipped = P.quote(s, 'g5000', 100, ['front-full'], 'best', undefined, { shipping: 150 });
  assert.equal(shipped.bulk.ship, 1.5); assert.equal(shipped.bulk.shipEstimated, false); assert.equal(shipped.price, 12.5);
  // Picking "make it myself" keeps the in-house price.
  assert.equal(P.quote(s, 'g5000', 100, ['front-full'], 'inhouse').bulk, null);
});
test('100+ invoice lines: same size add-ons as the supplier, embroidery named, owner price wins', () => {
  const H = { india: { auto: true } };
  const li = P.lineItems(H, 'g18500', { M: 80, L: 18, XXL: 2 }, ['front'], { deco: 'emb', shipping: 100 });
  assert.equal(li.items[0].description.startsWith('Embroidery'), true);
  const price = li.quote.price;               // (17 + 1 + 1.5) × 1.25 × 1.15 = 28.03 → 28.50
  assert.equal(price, 28.5);
  assert.equal(each(li, 'XXL'), 31);
  assert.equal(li.cost, 100 * 18 + 2 * 2.5, 'supplier cost + shipping, plus the 2XL fee he charges');
  const mine = P.lineItems(H, 'g18500', { M: 100 }, ['front'], { deco: 'emb', price: 30 });
  assert.equal(mine.ownerSet, true); assert.equal(mine.items[0].unit_price, 30);
});
test('Dec 11 upgrade: old starting supplier prices are replaced, numbers you changed are kept', () => {
  const s = P.normalize({ garments: [{ id: 'g5000', name: 'Gildan 5000', cost: 3.05, india: 8 }, { id: 'g18500', name: 'Hoodie', cost: 12.45, india: 14 }, { id: 'mine', name: 'My own', cost: 2, india: 8 }], india: { minQty: 24, shippingEach: 0 } });
  const g = (id) => s.garments.find((x) => x.id === id);
  assert.equal(g('g5000').india, 7);
  assert.equal(g('g18500').india, 14, 'owner-changed price kept');
  assert.equal(g('g18500').indiaEmb, 17);
  assert.equal(g('mine').india, 8, 'garments not in the catalog are left alone');
  assert.equal(s.india.minQty, 24); assert.equal(s.india.shippingEach, 1); assert.equal(s.bulkVersion, 2);
  const again = P.normalize({ ...s, garments: s.garments.map((x) => (x.id === 'g5000' ? { ...x, india: 8 } : x)) });
  assert.equal(again.garments.find((x) => x.id === 'g5000').india, 8, 'after the upgrade, an 8 typed in stays 8');
});

test('smooth price scale: each quantity step is at most 20% cheaper than the one before, and prices are only raised', () => {
  const on = P.normalize({ profitMode: 'percent', india: { auto: true } }), off = P.normalize({ profitMode: 'percent', maxStepDrop: 0, india: { auto: true } });
  assert.equal(on.maxStepDrop, 20);
  const qtys = [1, 6, 12, 24, 48, 50, 100, 250, 500, 1000];
  for (const g of on.garments) for (const ids of [['front-full'], ['front-full', 'back'], ['front']]) {
    const a = P.sheet(on, g.id, ids, qtys), b = P.sheet(off, g.id, ids, qtys);
    for (let i = 0; i < a.length; i++) {
      if (a[i].missing) continue;
      assert.ok(a[i].price >= b[i].price, `${g.id} ${ids} q${a[i].qty}: never lowered`);
      if (i && !a[i - 1].missing) {
        assert.ok(a[i].price <= a[i - 1].price, `${g.id} ${ids} q${a[i].qty}: never goes up`);
        // allowed drop: 20%, then rounded up to the next 50¢
        assert.ok(a[i].price >= Math.ceil(a[i - 1].price * 0.8 / 0.5 - 1e-9) * 0.5 - 1e-9, `${g.id} ${ids} q${a[i].qty}: ${a[i - 1].price} → ${a[i].price} drops more than 20%`);
      }
    }
  }
  // Tee front + back: no cliff at 100 any more.
  assert.deepEqual(P.sheet(on, 'g5000', ['front-full', 'back'], [48, 50, 100, 250, 500, 1000]).map((r) => r.price), [17, 16.5, 13.5, 11.5, 11, 11]);
  // A single quote agrees with the price sheet, and says when it was raised.
  const q = P.quote(on, 'g5000', 100, ['front-full', 'back']);
  assert.equal(q.price, 13.5); assert.equal(q.smoothed, true); assert.equal(q.bulk.formulaPrice, 12); assert.equal(q.bulk.youEach, 5.5);
  assert.equal(P.quote(on, 'g5000', 73, ['front-full', 'back']).price, 16.5);
});

test('Dec 11 market prices: old starting profit numbers are upgraded, numbers the owner changed are kept', () => {
  const OLD = [[1, 55], [6, 50], [12, 50], [24, 50], [48, 50], [50, 40], [100, 35], [250, 32], [500, 30]].map(([min, margin]) => ({ min, margin }));
  const s = P.normalize({ tiers: OLD, smallOrderQty: 50, smallOrderMargin: 50, minProfit: 6, india: { minQty: 24 } });
  assert.deepEqual(s.tiers, P.DEFAULTS.tiers); assert.equal(s.smallOrderQty, 1); assert.equal(s.smallOrderMargin, 0);
  assert.equal(s.minProfit, 4); assert.equal(s.fleeceExtra, 15); assert.equal(s.pricingVersion, 4); assert.equal(s.profitMode, 'dollars');
  const kept = P.normalize({ tiers: [{ min: 1, margin: 60 }], smallOrderQty: 30, smallOrderMargin: 45, minProfit: 5 });
  assert.equal(kept.tiers[0].margin, 60); assert.equal(kept.smallOrderQty, 30); assert.equal(kept.minProfit, 5);
  const again = P.normalize({ ...s, minProfit: 6, smallOrderQty: 50, smallOrderMargin: 50 });
  assert.equal(again.minProfit, 6, 'after the upgrade, a 6 typed in stays 6'); assert.equal(again.smallOrderQty, 50);
});

test('market check: everyday prices sit inside what local shops charge', () => {
  const at = (id, ids, q) => P.quote(S, id, q, ids).price;
  // Gildan tee, full front: 1 ≈ $15–25, 12 ≈ $12–15.50, 24 ≈ $10–13, 48 ≈ $9.50–12.
  assert.deepEqual([1, 12, 24, 48].map((q) => at('g5000', ['front-full'], q)), [16, 14.5, 12.5, 11.5]);
  // Basic tee ($4 blank, owner Dec 11): small orders stay near the owner's usual $19.
  assert.deepEqual([1, 6, 12, 24].map((q) => at('tee', ['front-full'], q)), [17, 16.5, 15.5, 13.5]);
  // Gildan 18500 hoodie, full front: 12 ≈ $35–44, 24 ≈ $32–40, 48 ≈ $27–36.
  assert.deepEqual([12, 24, 48].map((q) => at('g18500', ['front-full'], q)), [32, 30, 29]);
  // Hoodies get $8 more profit, tees don't.
  const flat = P.normalize({ fleeceDollars: 0 });
  assert.equal(P.quote(flat, 'g18500', 24, ['front-full']).price, 22); assert.equal(P.quote(flat, 'g5000', 24, ['front-full']).price, 12.5);
});

test('Ninja-only pricing (the default): every price comes from the Ninja cost, 100+ too; Harsh orders get the owner\'s typed price', () => {
  assert.equal(S.india.auto, false);
  const q = P.quote(S, 'g18500', 120, ['front-full']);
  assert.equal(q.bulk, null); assert.equal(q.cost.source, 'inhouse');
  assert.equal(q.ownerPrice, true, 'the owner can still type a price'); assert.equal(q.needsPrice, false); assert.equal(q.suggested, true);
  // The price scale keeps going down past 100, all from the Ninja cost.
  const row = P.sheet(S, 'g5000', ['front-full'], [48, 100, 250, 500]);
  assert.deepEqual(row.map((r) => r.price), [11.5, 11, 10.5, 10]);
  assert.ok(row.every((r) => !r.bulk && r.profitEach >= P.profitFor(S, r.qty) - 0.001));
  // Harsh order: owner types the price; embroidery is still named on the invoice.
  const li = P.lineItems(S, 'g18500', { M: 98, XXL: 2 }, ['front'], { deco: 'emb', price: 30 });
  assert.equal(li.ownerSet, true); assert.equal(li.items[0].unit_price, 30); assert.equal(each(li, 'XXL'), 32.5);
  assert.match(li.items[0].description, /^Embroidery/);
  // Picking "bulk supplier" shows Harsh's cost for the profit, but the price stays the Ninja one.
  const h = P.quote(S, 'g5000', 200, ['front-full'], 'india');
  assert.equal(h.cost.source, 'india'); assert.equal(h.price, P.quote(S, 'g5000', 200, ['front-full']).price);
});

test('dollar profit (default): cost + a set profit per shirt by order size, + $8 on hoodies; keeps dropping past 100', () => {
  assert.equal(S.profitMode, 'dollars');
  assert.deepEqual([1, 6, 12, 24, 48, 100, 250, 500, 1000].map((q) => P.profitFor(S, q)), [6.5, 6, 5.5, 4.5, 4, 3.5, 3, 2.75, 2.5]);
  const tee = P.quote(S, 'tee', 12, ['front']), hood = P.quote(S, 'g18500', 12, ['front']);
  assert.equal(tee.price, P.roundUp(tee.costEach + 5.5, 0.5)); assert.equal(hood.price, P.roundUp(hood.costEach + 5.5 + 8, 0.5));
  // A left chest isn't priced too cheap and front + back isn't priced too high: same $ profit on both.
  const lc = P.quote(S, 'tee', 24, ['front']), fb = P.quote(S, 'tee', 24, ['front-full', 'back']);
  assert.ok(Math.abs((lc.price - lc.costEach) - (fb.price - fb.costEach)) < 0.5);
  const row = P.sheet(S, 'tee', ['front-full'], [100, 250, 500, 1000]).map((r) => r.price);
  assert.ok(row[3] < row[0], 'bigger orders keep getting cheaper ' + row);
});

test('your own cost (Harsh, embroidery): fair price = your cost + handling + profit for the order size', () => {
  const q = P.quote(S, 'g18500', 24, ['front'], 'best', undefined, { ownCost: 17 });
  assert.equal(q.own.each, 17); assert.equal(q.own.handling, 1.5);
  assert.equal(q.price, 17 + 1.5 + 4.5 + 8);                      // + hoodie $8
  assert.equal(P.quote(S, 'tee', 12, ['front'], 'best', undefined, { ownCost: 9 }).price, 16); // 9 + 1.5 + 5.5
  const li = P.lineItems(S, 'g18500', { M: 98, XXL: 2 }, ['front'], { deco: 'emb', ownCost: 18 });
  assert.match(li.items[0].description, /^Embroidery/); assert.equal(each(li, 'XXL') - each(li, 'M'), 2.5);
  assert.equal(li.cost, 98 * 18 + 2 * (18 + 2.5));
  const mine = P.lineItems(S, 'g18500', { M: 10 }, ['front'], { ownCost: 18, price: 40 });
  assert.equal(mine.items[0].unit_price, 40, 'a typed price to charge still wins');
});

test('Ninja 30 ft and 40 ft sheets are added to saved lists that stop at 20 ft; typed sheet prices are kept', () => {
  const old = [{ ft: 2, rate: 0.034 }, { ft: 5, rate: 0.03 }, { ft: 20, rate: 0.022 }];
  const s = P.normalize({ ninja: { sheets: old } });
  assert.deepEqual(s.ninja.sheets.map((x) => [x.ft, x.rate]), [[2, 0.034], [5, 0.03], [20, 0.022], [30, 0.0227], [40, 0.02]]);
  const again = P.normalize({ ...s, ninja: { ...s.ninja, sheets: old } });
  assert.equal(again.ninja.sheets.length, 3, 'after the upgrade, removing the big sheets sticks');
  const big = P.quote(S, 'tee', 500, ['front-full']);
  assert.ok(big.cost.sheets.sheets.includes(40), 'big orders use 40 ft sheets');
});
test('size fees: never discounted, and a percent off with fees is saved as dollars', () => {
  const items = [{ name: 'Hoodie', quantity: 10, unit_price: 28 }, { name: '2XL size fee', quantity: 2, unit_price: 2.5, fee: true }];
  const d = P.docDiscount(items, 'Percent', 10);
  assert.equal(d.subtotal, 285); assert.equal(d.fees, 5); assert.equal(d.discountable, 280); assert.equal(d.discount, 28);
  assert.deepEqual(d.save, { discount_type: 'Fixed', discount_value: 28, discount_amount: 28 });
  assert.deepEqual(P.docDiscount([{ name: 'Tee', quantity: 4, unit_price: 10 }], 'Percent', 10).save, { discount_type: 'Percent', discount_value: 10, discount_amount: 4 });
  const big = P.docDiscount(items, 'Fixed', 500);
  assert.equal(big.discount, 280); assert.equal(big.over, true, 'a dollar discount never eats into the size fees');
  assert.equal(P.isFeeLine({ name: 'XL Fee' }), true); assert.equal(P.isFeeLine({ name: '3XL size fee' }), true); assert.equal(P.isFeeLine({ name: 'Hoodie' }), false);
});
test('quote discount leaves the size-fee lines alone', () => {
  const li = P.lineItems(S, 'g18500', { M: 9, XXL: 1 }, ['front']);
  const L = li.items.map((x) => ({ ...x, qty: x.quantity, unit: x.unit_price }));
  const dq = P.discountQuote(L, { type: 'Percent', value: 10 });
  const sub = L.reduce((n, x) => n + x.qty * x.unit, 0), fee = L.filter((x) => x.fee).reduce((n, x) => n + x.qty * x.unit, 0);
  assert.ok(fee > 0); assert.equal(dq.feeTotal, fee);
  assert.equal(dq.invoice.discount_type, 'Fixed');
  assert.equal(dq.extraAmount, Math.round((sub - fee) * 10) / 100);
  const ip = P.discountQuote(L, { inPerson: true });
  assert.equal(ip.lines.find((x) => x.fee).unit, L.find((x) => x.fee).unit, 'no in-person markup on a size fee');
  assert.equal(ip.total, sub);
});
test('special customer prices: a set price wins, otherwise a percent off, and size fees stay', () => {
  const s = P.normalize({ customerDeals: { abc_1: { name: 'Liam', pct: 10, prices: { g18500: 25 } }, 'bad id!': { pct: 50 }, zz: { pct: 500 } } });
  assert.deepEqual(Object.keys(s.customerDeals).sort(), ['abc_1', 'zz']); assert.equal(s.customerDeals.zz.pct, 90);
  const deal = P.dealFor(s, 'abc_1');
  assert.deepEqual(P.dealPrice(deal, 'g18500', 40), { price: 25, special: true, how: 'set' });
  assert.equal(P.dealPrice(deal, 'g5000', 20).price, 18);
  assert.equal(P.dealPrice(null, 'g5000', 20).special, false);
  const li = P.lineItems(s, 'g18500', { L: 3, XXL: 1 }, ['front'], { deal });
  assert.equal(li.items[0].unit_price, 25); assert.equal(each(li, 'XXL'), 25 + s.up2x); assert.ok(li.special);
});
