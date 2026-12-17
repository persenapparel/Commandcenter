// Invoice extras (invoice-extras.js) and the Production line rules in workflow.js:
// deposit button, Send to production, pickup signature buttons. No browser, no live services.
// Run: node --test tests/invoice-extras.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const listeners = {};
function load(state) {
  const window = { PersenCC: { data: () => state, toast() {}, refresh: async () => {} } };
  const sandbox = { window, document: { addEventListener(t, f) { listeners[t] = f; }, getElementById: () => null }, console };
  vm.runInNewContext(fs.readFileSync(root + '/tools.js', 'utf8'), { ...sandbox, module: undefined });
  window.PersenTools = sandbox.window.PersenTools;
  vm.runInNewContext(fs.readFileSync(root + '/invoice-extras.js', 'utf8'), sandbox);
  vm.runInNewContext(fs.readFileSync(root + '/workflow.js', 'utf8'), sandbox);
  return window;
}
const inv = (o) => ({ id: 'aaaaaaaa-0000-4000-8000-00000000000' + (o.n || 1), invoice_number: 'PA-INV-' + (o.n || 1), document_type: 'Invoice', status: 'Draft', customer_name: 'Josh', total: 200, line_items: [{ name: 'Hoodie', size: 'L', quantity: 10, unit_price: 20 }], public_notes: '', production_stage: null, ...o });

test('unsigned draft: can be sent to production and take a deposit', () => {
  const a = inv({ n: 1, public_notes: 'Deposit: 50% ($100.00) due before production starts.' });
  const w = load({ invoices: [a], agreements: [], payments: [], pickups: [] });
  const html = w.PersenExtras.buttons(a);
  assert.match(html, /data-px="push"/);
  assert.match(html, /data-px="deposit"/);
  assert.doesNotMatch(html, /data-px="pickup"/);
  const d = w.PersenExtras._test.deposit(a);
  assert.equal(d.due, 100);
});

test('signed invoice: no Send to production button (it is already on the line)', () => {
  const a = inv({ n: 2 });
  const w = load({ invoices: [a], agreements: [{ invoice_id: a.id, status: 'Fully Signed' }], payments: [], pickups: [] });
  assert.doesNotMatch(w.PersenExtras.buttons(a), /data-px="push"/);
});

test('in production and not picked up: pickup signature button and stage chip', () => {
  const a = inv({ n: 3, production_stage: 'ready' });
  const w = load({ invoices: [a], agreements: [], payments: [{ invoice_id: a.id, amount: 200 }], pickups: [] });
  const html = w.PersenExtras.buttons(a);
  assert.match(html, /data-px="pickup"/);
  assert.match(html, /Ready/);
  assert.doesNotMatch(html, /data-px="deposit"/, 'paid in full: no deposit button');
});

test('picked up with a signature: see-signature button, no new signature button', () => {
  const a = inv({ n: 4, production_stage: 'picked_up' });
  const w = load({ invoices: [a], agreements: [], payments: [], pickups: [{ id: 'p1', invoice_id: a.id, signer_name: 'Josh <b>', signed_at: '2026-12-17T20:00:00Z' }] });
  const html = w.PersenExtras.buttons(a);
  assert.match(html, /data-px="view-pickup"/);
  assert.doesNotMatch(html, /data-px="pickup"/);
  assert.match(w.PersenExtras.cardNote(a), /Signed by Josh &lt;b&gt;/, 'names are escaped');
});

test('estimates and void documents', () => {
  const e = inv({ n: 5, document_type: 'Estimate' });
  const v = inv({ n: 6, status: 'Void' });
  const w = load({ invoices: [e, v], agreements: [], payments: [], pickups: null });
  assert.doesNotMatch(w.PersenExtras.buttons(e), /data-px="deposit"/);
  assert.equal(w.PersenExtras.buttons(v), '');
});

test('Production line: signed or sent by the owner, never unsigned drafts that were not sent', () => {
  const signedInv = inv({ n: 1 }), pushed = inv({ n: 2, production_stage: 'approved' }), waiting = inv({ n: 3 });
  const w = load({ invoices: [signedInv, pushed, waiting], agreements: [{ invoice_id: signedInv.id, status: 'Fully Signed' }], payments: [], orders: [], manualOrders: [], pickups: [] });
  const refs = [...w.PersenWorkflow._test.production().map((p) => p.ref)].sort();
  assert.deepEqual(refs, [signedInv.id, pushed.id].sort());
  assert.match(w.PersenWorkflow._test.approvalsView(), /In production/, 'pushed but unsigned still shows as waiting, marked in production');
});
