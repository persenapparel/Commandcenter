// Work pages (workflow.js): cost split math, order stages, and the pages in a browser.
// Fake Supabase only: no live services. Run: node --test tests/workflow.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { repoRoot, startHarness, sampleData } from './helpers/command-center-harness.mjs';

const sandbox = { window: {}, document: { addEventListener() {} } };
vm.runInNewContext(fs.readFileSync(repoRoot + '/workflow.js', 'utf8'), sandbox);
const W = sandbox.window.PersenWorkflow._test;

test('splitCosts: splits by quantity and adds up to the cent', () => {
  const rows = W.splitCosts(100, [{ qty: 1 }, { qty: 2 }, { qty: 0 }]);
  assert.deepEqual(rows.map((r) => r.cost), [33.33, 66.67, 0]);
});

test('splitCosts: a $ typed by hand is kept, the rest splits', () => {
  const rows = W.splitCosts(100, [{ qty: 5, cost: 40, manual: true }, { qty: 10 }, { qty: 10 }]);
  assert.deepEqual(rows.map((r) => r.cost), [40, 30, 30]);
});

test('splitCosts: no quantities splits evenly', () => {
  assert.deepEqual(W.splitCosts(10, [{}, {}, {}]).map((r) => r.cost), [3.33, 3.33, 3.34]);
});

test('orderStage maps order status to a production column', () => {
  assert.equal(W.orderStage('Received'), 'approved');
  assert.equal(W.orderStage('In production'), 'printing');
  assert.equal(W.orderStage('Ready for pickup'), 'ready');
  assert.equal(W.orderStage('Shipped'), 'done');
  assert.equal(W.orderStage('Completed'), 'done');
});

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

function withWork() {
  const d = sampleData();
  d.business_invoices.push({ id: '11111111-2222-4333-8444-555555555555', invoice_number: 'PA-2026-000000002', document_type: 'Invoice', status: 'Sent', total: 300, customer_name: 'Lee Park', line_items: [{ description: 'Hoodie', quantity: 10, unit_price: 30 }], created_at: '2026-12-10T10:00:00Z', production_stage: 'approved' });
  d.invoice_agreements = [{ id: 'g2', invoice_id: '11111111-2222-4333-8444-555555555555', status: 'Fully Signed', created_at: '2026-12-10T10:00:00Z' }];
  d.cc_expenses = [{ id: 'e1', amount: 50, category: 'blanks', vendor: 'S&S', spent_on: '2026-12-11', created_at: '2026-12-11T10:00:00Z' }];
  d.cc_expense_links = [];
  d.cc_recycle_bin = [{ id: 7, kind: 'quote_request', record_id: 'q9', label: 'Quote request from Ann', amount: null, deleted_at: '2026-12-12T10:00:00Z', restored_at: null }];
  return d;
}

test('Production line, approvals, transactions and recycle bin render; delete and restore ask for the PIN', async () => {
  const t = await harness.open({ tables: withWork() });
  try {
    await t.go('production');
    await t.page.waitForSelector('.wf-board');
    const board = await t.page.textContent('.wf-board');
    assert.match(board, /PA-2026-000000002/);
    assert.match(board, /Holiday hoodie/);
    await t.page.click('[data-wf="move"][data-ref="11111111-2222-4333-8444-555555555555"][data-to="printing"]');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'business_invoices'));
    const u = await t.writes('update', 'business_invoices');
    assert.equal(u.at(-1).payload.production_stage, 'printing');

    await t.go('approvals');
    assert.match(await t.page.textContent('.owner-main'), /Sam Rivera/);

    await t.go('transactions');
    await t.page.waitForSelector('[data-wf="trash"][data-kind="invoice_payment"]');
    await t.page.click('[data-wf="trash"][data-kind="invoice_payment"]');
    await t.page.fill('#wf-dialog [name="pin"]', '1234');
    await t.page.evaluate(() => { window.__fake.rpc.cc_trash = { data: { ok: true }, error: null }; });
    await t.page.click('#wf-dialog button[type="submit"]');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'rpc' && c.table === 'cc_trash'));
    const call = await t.page.evaluate(() => window.__fake.calls.find((c) => c.table === 'cc_trash').payload);
    assert.deepEqual(call, { p_kind: 'invoice_payment', p_id: 'pay1', p_pin: '1234' });

    await t.page.click('[data-wf="filter"][data-to="bin"]');
    await t.page.waitForSelector('[data-wf="restore"]');
    assert.match(await t.page.textContent('.owner-main'), /Quote request from Ann/);

    await t.go('overview');
    await t.page.waitForSelector('#wf-summary .wf-tile');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Expense link dialog splits the cost by quantity and saves links', async () => {
  const t = await harness.open({ tables: withWork() });
  try {
    await t.go('transactions');
    await t.page.waitForSelector('[data-wf="link"][data-ref="e1"]');
    await t.page.click('[data-wf="link"][data-ref="e1"]');
    await t.page.waitForSelector('#wf-dialog .wf-link-row');
    const rows = await t.page.$$('#wf-dialog .wf-link-row');
    assert.ok(rows.length >= 2);
    for (const [i, q] of [[0, '1'], [1, '4']]) {
      await rows[i].$eval('[data-l="on"]', (x) => { x.checked = true; x.dispatchEvent(new Event('change', { bubbles: true })); });
      await (await rows[i].$('[data-l="qty"]')).fill(q);
    }
    await t.page.waitForTimeout(200);
    const costs = await t.page.$$eval('#wf-dialog .wf-link-row [data-l="cost"]', (x) => x.slice(0, 2).map((i) => i.value));
    assert.deepEqual(costs.map(Number), [10, 40]);
    await t.page.click('#wf-dialog button[type="submit"]');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'cc_expense_links'));
    const ins = await t.writes('insert', 'cc_expense_links');
    assert.equal(ins[0].payload.length, 2);
    assert.equal(ins[0].payload.reduce((n, r) => n + r.cost, 0), 50);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
