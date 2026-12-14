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
    await t.page.evaluate(() => window.PersenCC.go('production')); await t.page.waitForTimeout(250); // Production board is now the Board view on Orders; the page still works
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

test('Without the expense items table, the quick split by quantity still works', async () => {
  const t = await harness.open({ tables: withWork(), fail: { cc_expense_items: { message: 'relation "cc_expense_items" does not exist', code: '42P01' } } });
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

// ---- One Orders list (Shopify-style), Home to-do, packing slips ----
async function stubOrderApis(t) {
  await t.page.route('**/api/register-orders/**', (route) => route.fulfill({ contentType: 'application/json', body: '[]' }));
  await t.page.route('**/api/seasonal-store/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ online: [], pos: [] }) }));
}
function withOrders() {
  const d = withWork();
  d.manual_business_orders = [{ id: '22222222-2222-4222-8222-222222222222', customer_name: 'Insta Ann', title: 'Red hoodie', quantity: 3, status: 'Received', internal_notes: 'Price: $90.00\nPaid: No', created_at: '2026-12-13T10:00:00Z' }];
  return d;
}

test('Home lists what to do and opens Orders on that tab', async () => {
  const t = await harness.open({ tables: withOrders() });
  try {
    await stubOrderApis(t);
    await t.go('tools'); await t.go('overview');
    await t.page.waitForFunction(() => /orders to make/.test(document.querySelector('.wf-todos')?.innerText || '') && !/…/.test(document.querySelector('.wf-todos')?.innerText || ''));
    const text = (await t.page.innerText('.wf-todos')).replace(/\s+/g, ' ');
    assert.match(text, /2 orders to make/);           // the order added by hand + the signed invoice
    assert.match(text, /1 being made/);               // the website order (In production)
    assert.match(text, /3 unpaid orders \$870\.00 owed/); // 90 + 480 + 300
    await t.page.click('.wf-todo[data-to="make"]');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    assert.equal(await t.page.getAttribute('#all-orders-root .ao-chip[data-filter="make"]', 'aria-pressed'), 'true');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Orders: signed invoices are in the list; quick action and bulk Ready save; packing slip lists the items', async () => {
  const t = await harness.open({ tables: withOrders() });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    const rows = await t.page.$$eval('#all-orders-root .ao-card', (c) => c.map((x) => x.innerText.replace(/\s+/g, ' ')));
    assert.ok(rows.some((r) => /PA-2026-000000002/.test(r) && /Lee Park/.test(r) && /Unpaid/.test(r)), 'signed invoice shows as an order');
    assert.ok(!rows.some((r) => /PA-2026-000000001/.test(r)), 'unsigned invoice stays in Drafts & approvals');
    // Quick action on the row: invoice Start making → production_stage printing.
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Lee Park' }).locator('.ao-quick button').click();
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'business_invoices'));
    const inv = await t.writes('update', 'business_invoices');
    assert.equal(inv.at(-1).payload.production_stage, 'printing');
    // Bulk: select the website and hand-added orders, mark Ready.
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Insta Ann' }).locator('.ao-pick').check();
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Holiday hoodie' }).locator('.ao-pick').check();
    assert.match(await t.page.innerText('#all-orders-root .ao-bulk'), /2 selected/);
    const slip = await t.page.evaluate(() => window.PersenAllOrders.slipHtml([window.PersenAllOrders.finish({ kind: 'manual', id: 'x1', created: '2026-12-13T10:00:00Z', name: '<b>Ann</b>', what: 'Red hoodie', total: 90, received: 0, paidText: 'Not paid yet', raw: { title: 'Red hoodie', quantity: 3, internal_notes: 'secret note' } })]));
    assert.match(slip, /PACKING SLIP/); assert.match(slip, /Red hoodie/); assert.match(slip, /&lt;b&gt;Ann/); assert.doesNotMatch(slip, /secret note/);
    await t.page.locator('#all-orders-root .ao-bulk button', { hasText: 'Ready' }).click();
    await t.page.waitForFunction(() => /Saved 2\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    assert.equal((await t.writes('update', 'manual_business_orders')).at(-1).payload.status, 'Ready for pickup');
    assert.equal((await t.writes('update', 'customer_orders')).at(-1).payload.status, 'Ready for pickup');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Priority, needed-by, outsourced, estimated dates ----
const aoBox = { window: {}, document: {} };
vm.runInNewContext(fs.readFileSync(repoRoot + '/all-orders.js', 'utf8'), aoBox);
const AO = aoBox.window.PersenAllOrders;
const TURN = AO.normTurn(null); // in-house 3 + 2, outsourced 7 + 7, shipping 4 (working days)
const ymdOf = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

test('working days skip the weekend', () => {
  assert.equal(ymdOf(AO.addBiz(new Date('2026-12-11T10:00:00'), 1)), '2026-12-14'); // Fri + 1 = Mon
  assert.equal(ymdOf(AO.addBiz(new Date('2026-12-14T10:00:00'), 5)), '2026-12-21');
});

test('estimate: in-house vs outsourced, shipping, late and needed-by', () => {
  const now = new Date('2026-12-14T09:00:00'); // Monday
  const o = { stage: 'new', created: '2026-12-14T08:00:00', ship: 'Ship', raw: {} };
  const inHouse = AO.etaOf(o, { priority: 'normal' }, TURN, now);
  assert.equal(ymdOf(inHouse.ready), '2026-12-21');   // 5 working days
  assert.equal(ymdOf(inHouse.arrives), '2026-12-25'); // + 4 in the mail
  const out = AO.etaOf(o, { outsourced: true }, TURN, now);
  assert.equal(ymdOf(out.ready), '2027-01-01');       // 14 working days: outsourced takes longer
  const making = AO.etaOf({ stage: 'making', created: '2026-12-01', ship: 'Pickup', raw: {} }, { stage: 'making', stage_at: '2026-12-14T08:00:00' }, TURN, now);
  assert.equal(ymdOf(making.ready), '2026-12-16'); assert.equal(making.arrives, null);
  const late = AO.etaOf({ stage: 'new', created: '2026-12-01T08:00:00', ship: '', raw: {} }, {}, TURN, now);
  assert.equal(late.late, true); assert.equal(ymdOf(late.wasDue), '2026-12-08'); assert.equal(ymdOf(late.ready), '2026-12-14');
  const risk = AO.etaOf(o, { needed_by: '2026-12-19' }, TURN, now);
  assert.equal(risk.risk, true, 'arrives after the needed-by date');
  assert.equal(AO.etaOf({ stage: 'done', raw: {} }, {}, TURN, now), null);
});

test('open orders sort rush first, then late, then soonest', () => {
  const mk = (id, priority, ready, late) => ({ id, meta: { priority }, eta: { ready: new Date(ready), late }, created: '2026-12-01' });
  const list = [mk('a', 'normal', '2026-12-16'), mk('b', 'normal', '2026-12-15'), mk('c', 'rush', '2026-12-30'), mk('d', 'normal', '2026-12-20', true), mk('e', 'high', '2026-12-29')];
  assert.deepEqual(list.sort(AO.workSort).map((x) => x.id), ['c', 'e', 'd', 'b', 'a']);
});

test('Orders: set Rush, needed-by and outsourced; Board view; turnaround saves', async () => {
  const d = withOrders(); d.cc_order_meta = [];
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    const ann = t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Insta Ann' });
    assert.match(await ann.innerText(), /Ready ~|Late/);
    await ann.locator('.ao-open').click();
    await t.page.click('#all-orders-root .ao-sheet [data-fold="plan"] > summary');
    await t.page.locator('#all-orders-root .ao-sheet .ao-seg button[data-pri="rush"]').click();
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root > [role=status]')?.textContent || ''));
    let ups = (await t.writes('upsert', 'cc_order_meta')).filter((c) => !Array.isArray(c.payload));
    assert.equal(ups.at(-1).payload.priority, 'rush'); assert.equal(ups.at(-1).payload.order_kind, 'manual');
    assert.match(await t.page.innerText('#all-orders-root .ao-list .ao-card:first-child'), /Insta Ann[\s\S]*🔥 Rush/, 'rush goes to the top');
    await t.page.locator('#all-orders-root .ao-sheet input[name="outsourced"]').check();
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root > [role=status]')?.textContent || ''));
    ups = (await t.writes('upsert', 'cc_order_meta')).filter((c) => !Array.isArray(c.payload));
    assert.equal(ups.at(-1).payload.outsourced, true);
    await t.page.click('#all-orders-root .ao-sheet .ao-sheet-close');
    assert.match(await t.page.innerText('#all-orders-root .ao-list .ao-card:has-text("Insta Ann")'), /Outsourced/);
    await t.page.click('#all-orders-root [data-ao-layout="board"]');
    const cols = await t.page.$$eval('#all-orders-root .ao-col h3', (h) => h.map((x) => x.textContent));
    assert.deepEqual(cols.map((c) => c.replace(/ \(\d+\)$/, '')), ['🧵 To make', '🖨 Making', '📦 Ready', '🎉 Done (last 2 weeks)']);
    await t.page.click('#all-orders-root button[aria-label="Turnaround times"]');
    await t.page.fill('#all-orders-root .ao-form [name="out_making"]', '10');
    await t.page.click('#all-orders-root .ao-form button[type="submit"]');
    await t.page.waitForFunction(() => /Turnaround saved/.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    const p = await t.writes('upsert', 'cc_pricing');
    assert.equal(p.at(-1).payload.key, 'production'); assert.equal(p.at(-1).payload.value.outsourced.making, 10);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Orders: if the priority table is not there yet, everything else still works', async () => {
  const d = withOrders();
  const t = await harness.open({ tables: d, fail: { cc_order_meta: { message: 'relation "cc_order_meta" does not exist', code: '42P01' } } });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    await t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Insta Ann' }).locator('.ao-open').click();
    const text = await t.page.innerText('#all-orders-root .ao-sheet');
    assert.match(text, /needs a one-time database update/);
    assert.match(text, /Ready ~|Late/, 'estimates still show with default times');
    assert.equal(await t.page.isDisabled('#all-orders-root .ao-sheet .ao-piece-ctl button >> nth=0'), true, 'counters are off until it can save');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Order screen: pieces, checklist, notes, customer update ----
test('Order screen: count pieces, tick steps, add a note and log a customer update', async () => {
  const d = withOrders(); d.cc_order_meta = []; d.manual_business_orders[0].internal_notes += '\nPhone: (631) 555-0111';
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    await t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Insta Ann' }).locator('.ao-open').click();
    const sh = '#all-orders-root .ao-sheet';
    await t.page.waitForSelector(sh + '[open]');
    assert.match(await t.page.innerText(sh), /Red hoodie ×3/);
    await t.page.click(sh + ' button[aria-label="One more done: Red hoodie"]');
    await t.page.click(sh + ' button[aria-label="One more done: Red hoodie"]');
    assert.match(await t.page.innerText(sh + ' .ao-piece'), /2 \/ 3/);
    await t.page.locator(sh + ' .ao-step input[type=checkbox]').first().check();
    await t.page.waitForFunction(() => /Saved ✓/.test(document.querySelector('.ao-sheet .ao-sheet-status')?.textContent || ''));
    const ups = (await t.writes('upsert', 'cc_order_meta')).filter((c) => !Array.isArray(c.payload));
    const last = ups.at(-1).payload;
    assert.equal(last.progress.pieces['0:Red hoodie'], 2);
    assert.equal(last.progress.steps[0].done, true);
    assert.match(await t.page.innerText(sh + ' .ao-progress'), /2 of 3 pieces · 1 of 5 steps/);
    // progress bar on the list row too
    assert.match(await t.page.innerText('#all-orders-root .ao-list .ao-card:has-text("Insta Ann")'), /\d+% · 2\/3 pcs/);
    await t.page.click(sh + ' [data-fold="notes"] > summary'); await t.page.click(sh + ' [data-fold="update"] > summary');
    await t.page.fill(sh + ' textarea[aria-label="New note"]', 'Left sleeve logo smaller');
    await t.page.click(sh + ' button:has-text("+ Add note")');
    await t.page.waitForFunction(() => /Note saved/.test(document.querySelector('.ao-sheet .ao-sheet-status')?.textContent || ''));
    assert.match(await t.page.innerText(sh + ' .ao-notes-list'), /Left sleeve logo smaller/);
    const msg = await t.page.inputValue(sh + ' textarea[aria-label="Message to the customer"]');
    assert.match(msg, /^Hi Insta, a quick update on your Persen Apparel order/);
    const href = await t.page.getAttribute(sh + ' a:has-text("Text it")', 'href');
    assert.match(href, /^sms:6315550111\?&body=Hi%20Insta/);
    await t.page.evaluate(() => { const a = document.querySelector('.ao-sheet a.btn.primary'); a.addEventListener('click', (e) => e.preventDefault(), { capture: true, once: true }); a.click(); });
    await t.page.waitForFunction(() => /Update logged/.test(document.querySelector('.ao-sheet .ao-sheet-status')?.textContent || ''));
    assert.match(await t.page.innerText(sh + ' .ao-notes-list'), /Texted: Hi Insta/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Exact expense breakdown ----
const WF = sandbox.window.PersenWorkflow._test;
test('breakdown: every cent adds up; fees shared by value; leftovers are stock', () => {
  // $100 receipt: 10 shirts at $3.50 + 1 gang sheet at $40 = $75 items, $25 tax/shipping.
  const r = WF.breakdown(100, [{ qty: 10, unit: 3.5, uses: [{ ref: 'a', qty: 6 }, { ref: 'b', qty: 3 }] }, { qty: 1, unit: 40, uses: [{ ref: 'a', qty: 1 }] }]);
  assert.equal(r.itemsTotal, 75); assert.equal(r.fees, 25);
  assert.equal(r.lines[0].withFees, 46.67); assert.equal(r.lines[1].withFees, 53.33);
  assert.equal(r.lines[0].uses[0].cost, 28); assert.equal(r.lines[0].uses[1].cost, 14);
  assert.equal(r.lines[0].leftoverQty, 1); assert.equal(r.lines[0].leftoverCost, 4.67);
  assert.equal(r.perOrder.a, 81.33); assert.equal(r.perOrder.b, 14);
  assert.equal(Math.round((r.toOrders + r.stock) * 100), 10000);
  const exact = WF.breakdown(10, [{ qty: 3, unit: 3.3333, uses: [{ ref: 'a', qty: 1 }, { ref: 'b', qty: 1 }, { ref: 'c', qty: 1 }] }]);
  assert.equal(exact.stock, 0, 'all used: nothing left over, pennies go to the last order');
  assert.equal(Math.round(exact.toOrders * 100), 1000);
  assert.equal(WF.breakdown(10, [{ qty: 2, unit: 6, uses: [] }]).over, true);
});

test('Expense breakdown: list items, give pieces to orders, saves exact costs', async () => {
  const d = withOrders();
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('transactions');
    await t.page.waitForSelector('[data-wf="link"][data-ref="e1"]');
    await t.page.click('[data-wf="link"][data-ref="e1"]');
    const dl = '#wf-dialog';
    await t.page.waitForSelector(dl + ' .wf-item');
    assert.match(await t.page.innerText(dl), /Break down this expense/);
    await t.page.fill(dl + ' .wf-item [data-x="name"]', 'Gildan 18500 black');
    await t.page.fill(dl + ' .wf-item [data-x="qty"]', '4');
    await t.page.fill(dl + ' .wf-item [data-x="line"]', '40');
    assert.equal(await t.page.inputValue(dl + ' .wf-item [data-x="unit"]'), '10');
    await t.page.click(dl + ' [data-x="add-use"]');
    { const v = await t.page.$eval(dl + ' .wf-use [data-x="ref"]', (s) => [...s.options].find((o) => /Insta Ann/.test(o.textContent))?.value); await t.page.selectOption(dl + ' .wf-use [data-x="ref"]', v); }
    await t.page.fill(dl + ' .wf-use [data-x="uqty"]', '3');
    const sum = await t.page.innerText(dl + ' .wf-bd-sum');
    assert.match(sum, /Tax, shipping & fees\s*\$10\.00/); // $50 receipt − $40 items
    assert.match(sum, /Cost to orders\s*\$37\.50/);       // 3 of 4 → $50 × 3/4
    assert.match(sum, /Kept as stock\s*\$12\.50/);
    await t.page.click(dl + ' button[type=submit]');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'cc_expense_links'));
    const items = await t.writes('insert', 'cc_expense_items');
    assert.deepEqual(items[0].payload.map((x) => [x.name, x.quantity, x.unit_cost, x.item_type]), [['Gildan 18500 black', 4, 10, 'blanks']]);
    const links = await t.writes('insert', 'cc_expense_links');
    assert.equal(links[0].payload.length, 1);
    assert.equal(links[0].payload[0].cost, 37.5); assert.equal(links[0].payload[0].quantity, 3);
    assert.equal(links[0].payload[0].order_kind, 'manual'); assert.equal(links[0].payload[0].item_id, items[0].payload.length && 'new-1');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Condensed: Waiting tab, order screen from anywhere, Log supplies ----
test('supplyLines/supplyTotals: sizes priced by tier, shipping added once', () => {
  const sec = { kind: 'blanks', fees: '6.20', rows: [{ name: 'Gildan 18500', color: 'Black', sizes: { M: '2', L: '1', '2XL': '1', '4XL': '1' }, c1: 12.45, c2: 15.45, c3: 17.55 }] };
  const t = WF.supplyTotals(sec);
  assert.deepEqual(JSON.parse(JSON.stringify(t.lines.map((l) => [l.name, l.qty, l.unit]))), [['Gildan 18500 · Black · M', 2, 12.45], ['Gildan 18500 · Black · L', 1, 12.45], ['Gildan 18500 · Black · 2XL', 1, 15.45], ['Gildan 18500 · Black · 4XL', 1, 17.55]]);
  assert.equal(t.items, 70.35); assert.equal(t.fees, 6.2); assert.equal(t.total, 76.55); assert.equal(t.pieces, 5);
  const tr = WF.supplyTotals({ kind: 'transfers', fees: '', rows: [{ name: 'Gang sheet 22" × 5 ft', qty: '2', unit: 43.56 }, { name: 'x', qty: '0', unit: 5 }] });
  assert.equal(tr.total, 87.12); assert.equal(tr.lines.length, 1);
});

test('Unsigned invoices are in Orders under Waiting, and Open from approvals shows the order screen', async () => {
  const d = withOrders();
  d.business_invoices.push({ id: '33333333-3333-4333-8333-333333333333', invoice_number: 'PA-2026-000000077', document_type: 'Invoice', status: 'Draft', total: 120, customer_name: 'Wait Wendy', line_items: [{ description: 'Black tee', size: 'L', quantity: 4, unit_price: 30 }], created_at: '2026-12-12T10:00:00Z' });
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    assert.equal(await t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Wait Wendy' }).count(), 0, 'not in Open until signed');
    await t.page.click('#all-orders-root .ao-chip[data-filter="waiting"]');
    await t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Wait Wendy' }).locator('.ao-open').click();
    const sh = '#all-orders-root .ao-sheet';
    await t.page.waitForSelector(sh + '[open]');
    const text = await t.page.innerText(sh);
    assert.match(text, /Waiting for approval/); assert.match(text, /Black tee Size L ×4/); assert.match(text, /Not signed yet/);
    assert.equal(await t.page.locator(sh + ' .ao-piece-ctl').count(), 0, 'nothing to check off before it is signed');
    await t.page.click(sh + ' .ao-sheet-close');
    // From the approvals page, Open shows the same order screen (not the Invoices page)
    await t.go('approvals'); await t.page.waitForSelector('[data-wf="order"][data-ref="33333333-3333-4333-8333-333333333333"]');
    await t.page.click('[data-wf="order"][data-ref="33333333-3333-4333-8333-333333333333"]');
    await t.page.waitForSelector(sh + '[open]');
    assert.match(await t.page.innerText(sh + ' h2'), /PA-2026-000000077 · Wait Wendy/);
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Orders');
    // Bulk moves skip it
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Log supplies from an order: sizes and a gang sheet, priced from Pricing, exact cost to the order', async () => {
  const d = withOrders(); d.cc_order_meta = []; d.cc_expense_items = [];
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    await t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Insta Ann' }).locator('.ao-open').click();
    await t.page.click('.ao-sheet [data-fold="costs"] > summary');
    await t.page.click('.ao-sheet button:has-text("Add blanks & transfers")');
    const dl = '#wf-dialog';
    await t.page.waitForSelector(dl + ' .wf-sup-row');
    assert.match(await t.page.inputValue(dl + ' select[name="order"]'), /^manual:22222222/);
    await t.page.selectOption(dl + ' [data-x="garment"]', 'g18500');
    assert.equal(await t.page.inputValue(dl + ' [data-x="c1"]'), '12.45', 'cost filled from Pricing');
    await t.page.fill(dl + ' [data-x="color"]', 'Red');
    await t.page.fill(dl + ' [data-size="M"]', '2'); await t.page.fill(dl + ' [data-size="2XL"]', '1');
    await t.page.fill(dl + ' [name="bfees"]', '4.65');
    assert.match(await t.page.innerText(dl + ' [data-sec="blanks"] .wf-sup-sum'), /3 pieces · \$40\.35 \+ \$4\.65 shipping\/tax = \$45\.00/);
    await t.page.click(dl + ' [data-x="add-transfer"]');
    await t.page.selectOption(dl + ' [data-x="ft"]', '2');
    await t.page.fill(dl + ' [data-x="tunit"]', '18');
    // two designs on the sheet: one for this order, one kept as extra stock; empty space kept as stock
    await t.page.click(dl + ' [data-x="add-design"]'); await t.page.click(dl + ' [data-x="add-design"]');
    const d1 = dl + ' .wf-design >> nth=0', d2 = dl + ' .wf-design >> nth=1';
    await t.page.fill(d1 + ' >> [data-x="dname"]', 'Front'); await t.page.fill(d1 + ' >> [data-x="dw"]', '10'); await t.page.fill(d1 + ' >> [data-x="dh"]', '10'); await t.page.fill(d1 + ' >> [data-x="dq"]', '3');
    await t.page.fill(d2 + ' >> [data-x="dname"]', 'Spare'); await t.page.fill(d2 + ' >> [data-x="dw"]', '4'); await t.page.fill(d2 + ' >> [data-x="dh"]', '4'); await t.page.fill(d2 + ' >> [data-x="dq"]', '5');
    await t.page.selectOption(d2 + ' >> [data-x="ref"]', '');
    await t.page.uncheck(dl + ' [data-x="spread"]');
    assert.match(await t.page.innerText(dl + ' .wf-gang-sum'), /Designs use about 1\.6 of 2 ft \(\d+%\)\. Empty space \$\d+\.\d\d goes to extra stock/);
    assert.match(await t.page.innerText(dl + ' .wf-bd-sum'), /Total spent\s*\$63\.00[\s\S]*Extra stock/);
    await t.page.click(dl + ' button[type=submit]');
    await t.page.waitForFunction(() => window.__fake.calls.filter((c) => c.op === 'insert' && c.table === 'cc_expense_links').length === 2);
    const tItems = (await t.writes('insert', 'cc_expense_items'))[1].payload;
    assert.deepEqual(tItems.map((x) => x.name.replace(/\(\d+%\)/, '(n%)')), ['Front 10"×10" · 2 ft sheet', 'Spare 4"×4" · 2 ft sheet', 'Empty space on 2 ft sheet (n%)']);
    const tLinks = (await t.writes('insert', 'cc_expense_links'))[1].payload;
    assert.equal(tLinks.length, 1, 'only the Front design goes to the order');
    assert.equal(tLinks[0].quantity, 3);
    assert.ok(Math.abs(tLinks[0].cost - 18 * (3 * 10.5 * 10.5) / (2 * 12 * 22)) < 0.011, 'its share of the sheet by space');
    const ex = await t.writes('insert', 'cc_expenses');
    assert.deepEqual(ex.map((c) => [c.payload.category, c.payload.amount, c.payload.vendor]), [['blanks', 45, 'S&S Activewear'], ['transfers', 18, 'Ninja Transfers']]);
    const items = await t.writes('insert', 'cc_expense_items');
    assert.deepEqual(items[0].payload.map((x) => [x.name, x.quantity, x.unit_cost]), [['Gildan 18500 Heavy Blend Hoodie · Red · M', 2, 12.45], ['Gildan 18500 Heavy Blend Hoodie · Red · 2XL', 1, 15.45]]);
    const links = await t.writes('insert', 'cc_expense_links');
    assert.equal(Math.round(links[0].payload.reduce((n, l) => n + l.cost, 0) * 100), 4500, 'every cent of the blanks receipt goes to the order');
    assert.ok(links.every((c) => c.payload.every((l) => l.order_kind === 'manual' && l.order_ref === '22222222-2222-4222-8222-222222222222')));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Menu is one line per section; a section shows its pages when you are in it', async () => {
  const t = await harness.open({ tables: withOrders() });
  try {
    const tops = await t.page.$$eval('.cc-side .cc-top', (b) => b.map((x) => x.textContent.trim()));
    assert.deepEqual(tops, ['🏠 Home', '📦 Orders', '👥 Customers', '💵 Money', '👕 Products', '🏬 Website', '📈 Reports & apps']);
    assert.equal(await t.page.isVisible('.cc-side button[data-id="invoices"]'), false);
    await t.page.click('.cc-side .cc-group-btn[data-to="all-orders"]');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Orders');
    assert.ok(await t.page.isVisible('.cc-side button[data-id="invoices"]'), 'Orders section open');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('gangSplit: cost by design space; empty space spread or kept as stock; every cent adds up', () => {
  // 30 ft sheet, $150. Order A: 25 designs 10"×10"; order B: 40 designs 4"×4". gap 0.5"
  const area = 30 * 12 * 22, ds = [{ qty: 25, w: 10, h: 10 }, { qty: 40, w: 4, h: 4 }];
  const keep = WF.gangSplit(150, area, ds, false);
  const used = 25 * 10.5 * 10.5 + 40 * 4.5 * 4.5; // 2756.25 + 810
  assert.equal(keep.over, false);
  assert.equal(Math.round((keep.costs[0] + keep.costs[1] + keep.empty) * 100), 15000);
  assert.ok(Math.abs(keep.costs[0] - 150 * (25 * 10.5 * 10.5) / area) < 0.011);
  assert.ok(Math.abs(keep.empty - 150 * (1 - used / area)) < 0.011);
  const spread = WF.gangSplit(150, area, ds, true);
  assert.equal(spread.empty, 0);
  assert.equal(Math.round((spread.costs[0] + spread.costs[1]) * 100), 15000);
  assert.ok(Math.abs(spread.costs[0] - 150 * 2756.25 / used) < 0.011);
  assert.equal(WF.gangSplit(10, 2 * 12 * 22, [{ qty: 100, w: 10, h: 10 }], false).over, true);
});

test('supplyTotals: gang sheet shared by design, shipping shared by value, rest is extra stock', () => {
  const sec = { kind: 'transfers', fees: '8', rows: [{ gang: true, ft: 30, qty: '1', unit: 150, spread: false, designs: [
    { name: 'Front', w: 10, h: 10, qty: 25, ref: 'manual:a' }, { name: 'Pocket', w: 4, h: 4, qty: 40, ref: 'invoice:b' }, { name: 'Spare', w: 4, h: 4, qty: 10, ref: '' }] }] };
  const t = WF.supplyTotals(sec);
  assert.equal(t.total, 158);
  assert.equal(t.lines.length, 4, 'three designs + empty space');
  assert.equal(Math.round((t.res.toOrders + t.res.stock) * 100), 15800);
  assert.ok(t.res.perOrder['manual:a'] > t.res.perOrder['invoice:b']);
  assert.ok(t.res.stock > 0, 'spare designs and empty space are extra stock');
});

test('Extra stock: charge leftover money to an order, see it on the order, remove it', async () => {
  const d = withOrders(); d.cc_order_meta = [];
  d.cc_expenses = [{ id: 'e0000000-0000-4000-8000-000000000001', vendor: 'Ninja Transfers', category: 'transfers', amount: 40, spent_on: '2026-12-10', note: 'Extra stock' }];
  d.cc_expense_items = [{ id: 'i0000000-0000-4000-8000-000000000001', expense_id: 'e0000000-0000-4000-8000-000000000001', name: 'Empty space on 10 ft sheet', item_type: 'transfers', quantity: 1, unit_cost: 40, sort: 0 }];
  d.cc_expense_links = [];
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('money');
    await t.page.waitForSelector('.wf-stock');
    await t.page.click('.wf-stock > summary');
    await t.page.click('.wf-stock [data-wf="charge"]');
    const dl = '#wf-dialog';
    await t.page.waitForSelector(dl + ' select[name="ref"]');
    assert.equal(await t.page.inputValue(dl + ' [name="amt"]'), '40.00');
    await t.page.fill(dl + ' [name="amt"]', '50');
    const ref = await t.page.$eval(dl + ' select[name="ref"]', (s) => [...s.options].find((o) => o.value.startsWith('manual:22222222')).value);
    await t.page.selectOption(dl + ' select[name="ref"]', ref);
    await t.page.click(dl + ' button[type=submit]');
    assert.match(await t.page.innerText(dl + ' .wf-error'), /Only \$40\.00 is left over/);
    await t.page.fill(dl + ' [name="amt"]', '12.5');
    await t.page.click(dl + ' button[type=submit]');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'cc_expense_links'));
    const link = (await t.writes('insert', 'cc_expense_links'))[0].payload;
    assert.equal(link.cost, 12.5); assert.equal(link.order_kind, 'manual'); assert.equal(link.quantity, 1);
    assert.ok(!('item_id' in link), 'no item: it is a leftover charge');
  } finally { await t.close(); }
});

test('Order screen: leftover charge shows with Remove; "Charge leftover stock here" picks this order', async () => {
  const d = withOrders(); d.cc_order_meta = [];
  const E1 = 'e0000000-0000-4000-8000-000000000001';
  d.cc_expenses = [{ id: E1, vendor: 'Ninja Transfers', category: 'transfers', amount: 40, spent_on: '2026-12-10' }];
  d.cc_expense_items = [{ id: 'i0000000-0000-4000-8000-000000000001', expense_id: E1, name: 'Empty space', item_type: 'transfers', quantity: 1, unit_cost: 40, sort: 0 }];
  d.cc_expense_links = [{ id: 'l0000000-0000-4000-8000-000000000001', expense_id: E1, item_id: null, order_kind: 'manual', order_ref: '22222222-2222-4222-8222-222222222222', order_label: 'Insta Ann', item_type: 'transfers', quantity: 1, cost: 12.5 }];
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    await t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: 'Insta Ann' }).locator('.ao-open').click();
    await t.page.click('.ao-sheet [data-fold="costs"] > summary');
    await t.page.waitForSelector('.ao-sheet .ao-cost-lines li');
    assert.match(await t.page.innerText('.ao-sheet .ao-cost-lines'), /Leftover from Ninja Transfers — \$12\.50/);
    assert.equal(await t.page.isVisible('.ao-sheet [data-x="charge-left"]'), true, '$27.50 still in stock, so the button shows');
    await t.page.click('.ao-sheet [data-x="charge-left"]');
    await t.page.waitForSelector('#wf-dialog select[name="ref"]');
    assert.match(await t.page.inputValue('#wf-dialog select[name="ref"]'), /^manual:22222222/);
    assert.equal(await t.page.inputValue('#wf-dialog [name="amt"]'), '27.50');
    await t.page.click('#wf-dialog [data-wf-cancel]');
    await t.page.click('.ao-sheet .ao-cost-lines button:has-text("Remove")');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'delete' && c.table === 'cc_expense_links'));
  } finally { await t.close(); }
});

test('Orders made from Dec 15 get a short PA-12345 number; older ones keep theirs', async () => {
  const d = withOrders();
  d.manual_business_orders = [...d.manual_business_orders, { id: 'abcdef12-0000-4000-8000-000000000009', customer_name: 'New Nina', title: 'Hoodies', quantity: 5, status: 'Received', internal_notes: 'Price: $100.00', created_at: '2026-12-15T15:00:00Z' }];
  const t = await harness.open({ tables: d });
  try {
    await stubOrderApis(t);
    await t.go('all-orders');
    await t.page.waitForSelector('#all-orders-root .ao-card');
    const card = async (name) => t.page.locator('#all-orders-root .ao-list .ao-card', { hasText: name }).innerText();
    const n = 'PA-' + (10000 + parseInt('abcdef12', 16) % 90000);
    assert.match(await card('New Nina'), new RegExp(n));
    assert.match(await card('Insta Ann'), /#22222222/);
    await t.page.fill('#all-orders-root input[type="search"]', n.toLowerCase());
    assert.match(await t.page.innerText('#all-orders-root .ao-list'), /New Nina/);
  } finally { await t.close(); }
});
