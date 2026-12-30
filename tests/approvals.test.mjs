import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const CO = require('../checkout-view.js');
const CL = require('../invoice-classic.js');

const inv = { invoice_number: 'PA-1', document_type: 'Invoice', status: 'Draft', customer_name: 'Sam <b>', customer_email: 'sam@x.com', line_items: [{ name: 'Tee', size: 'M', quantity: 10, unit_price: 20 }], subtotal: 200, shipping: 0, tax_amount: 0, discount_amount: 0, total: 200, public_notes: 'Deposit: 50% before production' };
const payTo = { venmo: 'persenapparel', appleCash: '(631) 644-0633' };

test('pay page: while the customer has not signed, it asks them to sign and hides paying and "I paid"', () => {
  const p = CO.page(inv, { mode: 'live', payTo, needsSignature: true, signUrl: 'https://persenapparel.com/#/account' });
  assert.match(p.body, /Sign your order agreement first/);
  assert.match(p.body, /href="https:\/\/persenapparel\.com\/#\/account"/);
  assert.doesNotMatch(p.body, /data-claim=/); assert.doesNotMatch(p.body, /venmo\.com/);
  const est = CO.page({ ...inv, document_type: 'Estimate' }, { mode: 'live', needsSignature: true, signUrl: 'x' });
  assert.match(est.body, /Sign to approve this estimate/);
});

test('pay page: once signed, paying and the classic PDF buttons show', () => {
  const p = CO.page(inv, { mode: 'live', payTo, paid: 50 });
  assert.match(p.body, /data-claim="venmo"/); assert.match(p.body, /venmo\.com/);
  assert.match(p.body, /data-classic="invoice"/); assert.match(p.body, /data-classic="receipt"/);
  assert.doesNotMatch(CO.page(inv, { mode: 'live', payTo }).body, /data-classic="receipt"/, 'no receipt before any payment');
});

test('classic invoice look: same layout as the original Print / PDF, escaped, PAID stamp and receipt mode', () => {
  const h = CL.html(inv, { paid: 0 });
  assert.match(h, /<h1>INVOICE <\/h1>/); assert.match(h, /Bill to:/); assert.match(h, /Sam &lt;b&gt;/); assert.match(h, /Total: \$200\.00/);
  assert.match(h, /border-bottom:4px solid #E4602A/, 'Soundside orange header rule'); assert.match(h, /<strong>SOUNDSIDE PRINT CO\.<\/strong>/, 'Soundside name in the header');
  const r = CL.html(inv, { paid: 200, balance: 0, receipt: true, payments: [{ amount: 200, method: 'venmo', received_on: '2026-12-10' }] });
  assert.match(r, /RECEIPT <span class="stamp">PAID<\/span>/); assert.match(r, /Venmo/); assert.match(r, /Paid in full/);
  assert.match(CL.html({ ...inv, document_type: 'Estimate' }), /ESTIMATE/);
});
