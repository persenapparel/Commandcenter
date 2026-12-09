// Receipt-printer layouts (thermal.js). Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../thermal.js');
const inv = { invoice_number: 'PA-2026-0102', customer_name: 'Dana <Lee>', customer_organization: 'Rocky Point FC', total: 480, due_date: '2026-12-15', line_items: [{ name: 'Team hoodie', description: 'Forest green', design: 'Front crest', size: 'M', quantity: 8, unit_price: 40 }, { name: 'Team hoodie', description: 'Forest green', design: 'Front crest', size: 'L', quantity: 4, unit_price: 40 }] };

test('80 mm by default, 58 mm when chosen', () => {
  assert.match(P.orderTicket(inv), /@page\{size:80mm auto;margin:0\}/);
  assert.match(P.orderTicket(inv, { paper: 58 }), /@page\{size:58mm auto/);
});
test('order ticket: number, escaped name, items, paid/balance stamp, deposit', () => {
  const html = P.orderTicket(inv, { paid: 100, deposit: { pct: 50, due: 140, met: false } });
  assert.match(html, /PA-2026-0102/);
  assert.match(html, /Dana &lt;Lee&gt;/);
  assert.match(html, /8 ×<\/b> Team hoodie · <b>M<\/b>/);
  assert.match(html, /BALANCE DUE \$380\.00/);
  assert.match(html, /Deposit 50%<\/span><b>\$140\.00 due/);
  assert.match(P.orderTicket(inv, { paid: 480 }), /PAID IN FULL/);
});
test('production ticket groups sizes into a grid and warns about an unpaid deposit', () => {
  const html = P.productionTicket(inv, { deposit: { pct: 50, met: false } });
  assert.match(html, /<th>M<\/th><th>L<\/th><th>Total<\/th><\/tr><tr><td><b>8<\/b><\/td><td><b>4<\/b><\/td><td><b>12<\/b>/);
  assert.match(html, /Design: Front crest/);
  assert.match(html, /WAIT: DEPOSIT NOT PAID/);
  assert.match(html, /DUE 2026-12-15/);
});
test('daily slip lists follow-ups, orders due, deposits and money in', () => {
  const html = P.dailySlip({ date: new Date(2026, 11, 10), followups: [{ title: 'Call Sam' }], ordersDue: [{ title: 'Senior tees', due_date: '2026-12-12' }], deposits: [{ number: 'PA-1', name: 'Dana', due: 140 }], payments: [{ amount: 100 }, { amount: 60 }] });
  assert.match(html, /Thursday, Dec 10/);
  assert.match(html, /Call Sam/); assert.match(html, /Senior tees/); assert.match(html, /PA-1 · Dana · \$140\.00/);
  assert.match(html, /2 payments<\/span><b>\$160\.00/);
});
