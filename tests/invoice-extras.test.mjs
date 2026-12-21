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

// ---------- Settle a past order (cc_settle_past_order) ----------
const yalanis = (o = {}) => inv({ n: 7, total: 219.72, ...o });

test('settle: offered on an old unsigned invoice that still has something owed', () => {
  const a = yalanis();
  const w = load({ invoices: [a], agreements: [{ invoice_id: a.id, status: 'Awaiting Customer Signature' }], payments: [], pickups: [] });
  assert.match(w.PersenExtras.buttons(a), /data-px="settle"/);
  assert.equal(w.PersenExtras._test.canSettle(a), true);
});

test('settle: not offered when signed, paid, void, an estimate or already settled', () => {
  const signedInv = yalanis({ n: 1 }), paidInv = yalanis({ n: 2, status: 'Paid' }), voidInv = yalanis({ n: 3, status: 'Void' });
  const est = yalanis({ n: 4, document_type: 'Estimate' }), done = yalanis({ n: 5, status: 'Paid', written_off: 39.72, settlement: { reason: 'Paid at the party' } });
  const full = yalanis({ n: 6 });
  const w = load({ invoices: [signedInv, paidInv, voidInv, est, done, full], agreements: [{ invoice_id: signedInv.id, status: 'Fully Signed' }],
    payments: [{ invoice_id: done.id, amount: 180 }, { invoice_id: full.id, amount: 219.72 }], pickups: [] });
  for (const x of [signedInv, paidInv, voidInv, est, done, full]) assert.doesNotMatch(w.PersenExtras.buttons(x), /data-px="settle"/, x.invoice_number);
});

test('settle: a settled invoice owes nothing and says what was forgiven', () => {
  const done = yalanis({ status: 'Paid', written_off: 39.72, settlement: { reason: 'Paid <b>$180</b> at the party' } });
  const w = load({ invoices: [done], agreements: [], payments: [{ invoice_id: done.id, amount: 180 }], pickups: [] });
  assert.equal(w.PersenExtras._test.balance(done), 0);
  const html = w.PersenExtras.buttons(done);
  assert.match(html, /Settled · \$39\.72 forgiven/);
  assert.doesNotMatch(html, /data-px="deposit"/, 'no deposit on top of a settlement');
  assert.match(html, /Paid &lt;b&gt;\$180&lt;\/b&gt;/, 'the reason is escaped');
});

test('settle: summary and checks match what the database allows', () => {
  const a = yalanis();
  const w = load({ invoices: [a], agreements: [], payments: [], pickups: [] });
  const { settleSummary, checkSettle } = w.PersenExtras._test;
  assert.equal(settleSummary(a, '180'), '$180.00 paid, $39.72 forgiven. This closes the invoice.');
  assert.equal(settleSummary(a, '219.72'), '', 'paying in full is not a settlement');
  const ok = { amount: '180', received_on: '2026-11-28', reason: 'Paid at the party, rest forgiven', pin: '2468' };
  assert.equal(checkSettle(a, ok), '');
  assert.match(checkSettle(a, { ...ok, amount: '219.72' }), /pays it in full/);
  assert.match(checkSettle(a, { ...ok, amount: '300' }), /more than the \$219\.72/);
  assert.match(checkSettle(a, { ...ok, amount: '0' }), /paid nothing/);
  assert.match(checkSettle(a, { ...ok, amount: '180.005' }), /dollars and cents/);
  assert.match(checkSettle(a, { ...ok, received_on: '2999-01-01' }), /future/);
  assert.match(checkSettle(a, { ...ok, reason: 'ok' }), /why the rest is forgiven/);
  assert.match(checkSettle(a, { ...ok, pin: 'abcd' }), /PIN/);
  // An earlier deposit counts: $0 more is fine when they already paid something.
  const b = yalanis({ n: 8 });
  const w2 = load({ invoices: [b], agreements: [], payments: [{ invoice_id: b.id, amount: 50 }], pickups: [] });
  assert.equal(w2.PersenExtras._test.checkSettle(b, { ...ok, amount: '0' }), '');
  assert.equal(w2.PersenExtras._test.settleSummary(b, '0'), '$50.00 paid, $169.72 forgiven. This closes the invoice.');
});

test('tips: extra over the balance is offered as a tip, and the checks match the database rules', () => {
  const a = inv({ n: 7, total: 153.5, line_items: [{ name: 'Hoodie order', quantity: 1, unit_price: 153.5 }] });
  const w = load({ invoices: [a], agreements: [], payments: [], pickups: [], tips: [] });
  const X = w.PersenExtras._test;
  const over = X.depositSummary(a, '154', '');
  assert.equal(over.extra, 0.5);
  assert.match(over.html, /\$0\.50 more than the \$153\.50 still owed/);
  assert.match(over.html, /data-px="tip-extra"/);
  assert.match(X.depositSummary(a, '153.50', '0.50').html, /They gave you \$154\.00: \$153\.50 toward the invoice and a \$0\.50 tip/);
  assert.equal(X.depositSummary(a, '153.50', '').html, 'This pays it in full.');
  const ok = { amount: '153.50', tip: '0.50', received_on: '2026-12-20' };
  assert.equal(X.checkDeposit(a, ok), '');
  assert.equal(X.checkDeposit(a, { ...ok, tip: '' }), '');
  assert.match(X.checkDeposit(a, { ...ok, amount: '154' }), /Count the extra as a tip/);
  assert.match(X.checkDeposit(a, { ...ok, tip: '0.505' }), /dollars and cents only for the tip/);
  assert.match(X.checkDeposit(a, { ...ok, amount: '10', tip: '20' }), /more than the payment itself/);
  assert.match(X.checkDeposit(a, { ...ok, tip: '-1' }), /dollar amount/);
  assert.match(X.checkDeposit(a, { ...ok, received_on: '' }), /Pick the day/);
});

test('tips: a recorded tip shows as a chip and never changes the balance', () => {
  const a = inv({ n: 8, total: 153.5, status: 'Paid' });
  const w = load({ invoices: [a], agreements: [], payments: [{ id: 'p8', invoice_id: a.id, amount: 153.5 }], pickups: [], tips: [{ invoice_id: a.id, payment_id: 'p8', amount: 0.5 }] });
  assert.match(w.PersenExtras.buttons(a), /💝 \$0\.50 tip/);
  assert.equal(w.PersenExtras._test.tipped(a), 0.5);
  assert.equal(w.PersenExtras._test.balance(a), 0);
  const none = load({ invoices: [a], agreements: [], payments: [], pickups: [] }); // before the database update: no tips loaded
  assert.doesNotMatch(none.PersenExtras.buttons(a), /tip/);
});
