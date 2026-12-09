// Checkout-style invoice page renderer (checkout-view.js). Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../checkout-view.js');
const inv = { invoice_number: 'PA-2026-0102', document_type: 'Invoice', status: 'Sent', customer_name: 'Dana <b>Lee</b>', line_items: [{ name: 'Team hoodie', description: 'Forest green', size: 'M', quantity: 4, unit_price: 40 }], subtotal: 160, shipping: 0, tax_amount: 0, total: 160, due_date: '2026-12-15', created_at: '2026-12-09T12:00:00Z' };
const payTo = { venmo: '@persenapparel', appleCash: '(631) 644-0633', checksPayableTo: 'Persen Apparel' };

test('shows items, totals, balance and every way to pay, escaped', () => {
  const { body } = C.page(inv, { paid: 60, payTo, mode: 'live' });
  assert.match(body, /Order PA-2026-0102/);
  assert.match(body, /Dana &lt;b&gt;Lee&lt;\/b&gt;/);
  assert.match(body, /Team hoodie/);
  assert.match(body, /Balance due<\/span><span>\$100\.00/);
  assert.match(body, /venmo\.com\/u\/persenapparel/);
  assert.match(body, /Apple Cash/);
  assert.match(body, /Checks payable to Persen Apparel/);
  assert.match(body, /data-claim="venmo"/, 'live page lets the customer say they paid');
  assert.doesNotMatch(body, /card number<|<input/i, 'no card fields');
});

test('paid, estimate and preview states', () => {
  assert.match(C.page(inv, { paid: 160, payTo }).body, /Paid in full/);
  assert.match(C.page({ ...inv, document_type: 'Estimate' }, { payTo }).body, /Estimate PA-2026-0102[\s\S]*approve it/);
  const prev = C.page(inv, { paid: 0, payTo, mode: 'preview' }).body;
  assert.doesNotMatch(prev, /data-claim=/, 'owner preview has no customer buttons');
  assert.match(prev, /Print \/ save PDF/);
  assert.match(C.page(inv, { paid: 0, payTo, mode: 'live', claimed: { method: 'venmo', at: '2026-12-10' } }).body, /You told us you paid with Venmo/);
});
