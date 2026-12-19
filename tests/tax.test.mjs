// Taxes page (tax.js): sales tax per NY quarter, income tax set-aside, Friday split, left-out sales.
// Pure functions only, no live services. Run: node --test tests/tax.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(repoRoot + '/tax.js', 'utf8'), sandbox);
const T = sandbox.window.PersenTax;
const plain = (x) => JSON.parse(JSON.stringify(x));
const S = T.normalize(null);

test('NY quarters and due dates', () => {
  assert.deepEqual(plain(T.quarterOf('2026-11-21')), { key: '2026-09-01', from: '2026-09-01', to: '2026-11-30', due: '2026-12-21', label: 'Sep – Nov 2026' });
  const dec = T.quarterOf('2026-12-09'), feb = T.quarterOf('2027-02-14');
  assert.equal(dec.key, '2026-12-01'); assert.equal(feb.key, '2026-12-01');
  assert.equal(dec.to, '2027-02-28'); assert.equal(dec.due, '2027-03-22'); assert.equal(dec.label, 'Dec 2026 – Feb 2027');
  assert.equal(T.quarterOf('2027-04-02').due, '2027-06-21');
  assert.equal(T.quarterOf('2027-07-02').due, '2027-09-20');
  // Past the known calendars: the 20th, moved off a weekend (Mar 20, 2028 is a Monday; Sep 20, 2031 a Saturday).
  assert.equal(T.quarterOf('2028-01-10').due, '2028-03-20');
  assert.equal(T.quarterOf('2031-07-01').due, '2031-09-22');
});

test('rates: clothing under $110 at 4.75%, $110+ and non-clothing at 8.75%, non-taxable at 0', () => {
  assert.equal(T.lineRate({ name: 'Christmas Hoodie', unit: 40 }, S), 4.75);
  assert.equal(T.lineRate({ name: 'Jacket', unit: 110 }, S), 8.75);
  assert.equal(T.lineRate({ name: 'Sticker pack', unit: 5 }, S), 8.75);
  assert.equal(T.lineRate({ name: 'Custom sale', unit: 20, taxable: false }, S), 0);
  assert.equal(T.saleRate([{ name: 'Hoodie', qty: 1, unit: 40 }, { name: 'Mug', qty: 1, unit: 40 }], S), 6.75);
  assert.equal(T.saleRate([], S), 4.75);
});

test('sales tax: recorded tax is used; none recorded is estimated on top or inside the price', () => {
  const e = { key: 'register:a', source: 'register', day: '2026-11-21', received: 100, recordedTax: 0, lines: [{ name: 'Hoodie', qty: 2, unit: 50 }] };
  const top = T.withTax(e, S); assert.equal(top.tax, 4.75); assert.equal(top.net, 95.25); assert.equal(top.estimated, true);
  const inside = T.withTax(e, T.normalize({ noTaxMethod: 'included' })); assert.equal(inside.tax, 4.53); assert.equal(inside.net, 95.47);
  const rec = T.withTax({ ...e, recordedTax: 4.53 }, S); assert.equal(rec.tax, 4.53); assert.equal(rec.estimated, false);
});

test('sale entries from every source, with refunds and unpaid orders handled', () => {
  const list = T.saleEntries({
    christmas: [
      { id: 'c1', created_at: '2026-12-09T15:00:00Z', paid: 4500, refunded: 0, total: 4500, items: [{ name: 'Hoodie', qty: 1, unit_price: 4500, returned: 0 }] },
      { id: 'c2', created_at: '2026-12-13T15:00:00Z', paid: 0, refunded: 0, total: 9895, items: [] }, // reserved, unpaid
    ],
    register: [
      { id: 'p1', created_at: '2026-11-21T17:00:00Z', total_cents: 8000, tax_cents: 0, refund_cents: 0, items: [{ name: 'Hoodie', qty: 2, unit_cents: 4000, taxable: true }] },
      { id: 'p2', created_at: '2026-11-22T17:00:00Z', total_cents: 4000, tax_cents: 0, refund_cents: 4000, items: [] }, // fully refunded
    ],
    invoices: [{ id: 'i1', invoice_number: 'PA-1', customer_name: 'Liam', total: 107, tax_amount: 7, line_items: [{ name: 'Hoodie', quantity: 2, unit_price: 50 }, { name: '2XL fee', fee: true, quantity: 1, unit_price: 0 }] }],
    invoicePayments: [{ id: 'ip1', invoice_id: 'i1', amount: 53.5, received_on: '2026-12-01' }],
  });
  assert.deepEqual(plain(list.map((e) => e.key)), ['christmas:c1', 'invoice:ip1', 'register:p1']);
  const inv = list.find((e) => e.source === 'invoice'); assert.equal(inv.recordedTax, 3.5); assert.equal(inv.lines.length, 1);
  assert.equal(list.find((e) => e.key === 'register:p1').received, 80);
});

test('build: left-out sales stay listed but stop counting; quarters, months and year add up', () => {
  const raw = { register: [
    { id: 'p1', created_at: '2026-11-21T17:00:00', total_cents: 10000, tax_cents: 0, refund_cents: 0, items: [{ name: 'Hoodie', qty: 2, unit_cents: 5000 }] },
    { id: 'p2', created_at: '2026-12-05T17:00:00', total_cents: 20000, tax_cents: 0, refund_cents: 0, items: [{ name: 'Hoodie', qty: 4, unit_cents: 5000 }] },
    { id: 'p3', created_at: '2026-12-06T17:00:00', total_cents: 4000, tax_cents: 0, refund_cents: 0, items: [{ name: 'Hoodie', qty: 1, unit_cents: 4000 }] },
  ] };
  const m = T.build({ raw, exclusions: [{ id: 'x1', sale_key: 'register:p3', reason: 'test' }], expenses: [{ spent_on: '2026-12-01', amount: 50.5, category: 'blanks' }, { spent_on: '2026-12-02', amount: 7.25, category: 'mileage', miles: 10 }], settings: null, today: '2026-12-19' });
  assert.equal(m.all.length, 3); assert.equal(m.sales.length, 2); assert.equal(m.leftOut.length, 1); assert.equal(m.leftOut[0].exclusion.reason, 'test');
  const sepNov = m.quarters.find((q) => q.key === '2026-09-01'), decFeb = m.quarters.find((q) => q.key === '2026-12-01');
  assert.equal(sepNov.tax, 4.75); assert.equal(sepNov.status, 'soon'); assert.equal(sepNov.daysLeft, 2);
  assert.equal(decFeb.tax, 9.5); assert.equal(decFeb.status, 'open');
  const dec = m.months.find((r) => r.month === '2026-12');
  assert.equal(dec.sales, 190.5); assert.equal(dec.expenses, 57.75); assert.equal(dec.profit, 132.75);
  assert.equal(m.year.sales, 285.75); assert.equal(m.year.profit, 228); assert.equal(m.year.setAside, 57);
  assert.equal(m.year.seApplies, false); assert.equal(m.year.miles, 10);
  assert.equal(m.year.toSEline, 205.14); // 400 / 0.9235 = 433.14 of profit needed
});

test('self-employment tax once 92.35% of profit reaches $400', () => {
  const y = T.yearSummary([{ day: '2026-06-01', net: 1000, tax: 0 }], [], S, '2026');
  assert.equal(y.seApplies, true); assert.equal(y.seEarnings, 923.5); assert.equal(y.seTax, 141.3); assert.equal(y.setAside, 250);
  assert.equal(T.yearSummary([{ day: '2026-06-01', net: 433, tax: 0 }], [], S, '2026').seApplies, false);
  assert.equal(T.yearSummary([{ day: '2026-06-01', net: 433.15, tax: 0 }], [], S, '2026').seApplies, true);
});

test('Friday money day: week runs Saturday to Friday, sales tax comes off first, split adds up to the cent', () => {
  assert.deepEqual(plain(T.weekEnding('2026-12-19')), { from: '2026-12-19', to: '2026-12-25' }); // Saturday
  assert.deepEqual(plain(T.weekEnding('2026-12-18')), { from: '2026-12-12', to: '2026-12-18' }); // Friday
  const sales = [{ day: '2026-12-12', received: 104.75, tax: 4.75, net: 100 }, { day: '2026-12-18', received: 0.01, tax: 0, net: 0.01 }, { day: '2026-12-19', received: 50, tax: 2.27, net: 47.73 }];
  const sat = T.moneyDay(sales, S, '2026-12-19');
  assert.equal(sat.isFriday, false); assert.equal(sat.move.from, '2026-12-12'); assert.equal(sat.move.base, 100.01);
  assert.deepEqual(plain(sat.move.buckets.map((b) => b.amount)), [40, 20, 20, 10, 10.01]);
  assert.equal(Math.round(sat.move.buckets.reduce((n, b) => n + b.amount, 0) * 100), 10001);
  assert.equal(sat.sofar.base, 47.73); assert.equal(sat.nextFriday, '2026-12-25');
  const fri = T.moneyDay(sales, S, '2026-12-18'); assert.equal(fri.isFriday, true); assert.equal(fri.move.base, 100.01);
  assert.deepEqual(plain(T.normalize(null).split.map((b) => b.pct)), [40, 20, 20, 10, 10]);
});

test('normalize keeps the five buckets and clamps bad numbers', () => {
  const s = T.normalize({ setAsidePct: 250, clothingRate: -1, noTaxMethod: 'bogus', split: [{ id: 'spend', name: 'Fun', pct: 15 }, { id: 'evil', pct: 99 }] });
  assert.equal(s.setAsidePct, 25); assert.equal(s.clothingRate, 4.75); assert.equal(s.noTaxMethod, 'on_top');
  assert.deepEqual(plain(s.split.map((b) => b.id)), ['supplies', 'reinvest', 'tax', 'save', 'spend']);
  assert.equal(s.split[4].name, 'Fun'); assert.equal(s.split[4].pct, 15);
});
