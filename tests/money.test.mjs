// Money page (money.js): the split math, where income comes from, and the page in a browser.
// Fake Supabase only: no live services. Run: node --test tests/money.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { repoRoot, startHarness, sampleData } from './helpers/command-center-harness.mjs';

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(repoRoot + '/money.js', 'utf8'), sandbox);
const M = sandbox.window.PersenMoney;

test('split: pressing pay first, then 50% personal / 40% business / 10% you', () => {
  const s = M.split({ income: 1000, expenses: 300, pieces: 100, settings: null });
  assert.equal(s.pressing, 150);            // 100 pieces × $1.50
  assert.equal(s.left, 550);                // 1000 − 300 − 150
  assert.deepEqual(Array.from(s.buckets, (b) => b.amount), [275, 220, 55]);
  assert.equal(s.youKeep, 150 + 275 + 55); // pressing + personal savings + you
  assert.equal(s.businessKeeps, 220);
  assert.equal(s.short, 0);
});

test('split: buckets always add up to what is left, to the cent', () => {
  const s = M.split({ income: 100.01, expenses: 0, pieces: 0, settings: { buckets: [{ id: 'personal', pct: 33 }, { id: 'business', pct: 33 }, { id: 'you', pct: 34 }] } });
  assert.equal(Math.round(s.buckets.reduce((n, b) => n + b.amount, 0) * 100), 10001);
});

test('split: when spending is more than money in, nothing is split and the shortfall shows', () => {
  const s = M.split({ income: 100, expenses: 80, pieces: 20, settings: null }); // pay owed $30, only $20 left
  assert.equal(s.pressing, 20); assert.equal(s.pressingOwed, 30);
  assert.equal(s.left, 0); assert.equal(s.short, 10);
  assert.ok(s.buckets.every((b) => b.amount === 0));
  const worse = M.split({ income: 50, expenses: 80, pieces: 0, settings: null });
  assert.equal(worse.short, 30); assert.equal(worse.youKeep, 0);
});

test('normalize: keeps the three buckets, clamps bad numbers, keeps your names', () => {
  const s = M.normalize({ perPiece: -5, buckets: [{ id: 'you', name: 'Fun money', pct: 150 }, { id: 'evil', pct: 99 }] });
  assert.equal(s.perPiece, 1.5);
  assert.deepEqual(Array.from(s.buckets, (b) => b.id), ['personal', 'business', 'you']);
  assert.equal(s.buckets[2].name, 'Fun money'); assert.equal(s.buckets[2].pct, 100);
});

test('incomeEntries: counts each payment once, with pieces from every source', () => {
  const e = M.incomeEntries({
    christmas: [{ created_at: '2026-12-02T10:00:00Z', total: 5000, paid: 5000, refunded: 0, items: [{ qty: 2 }], contact_name: 'Kim' }, { created_at: '2026-12-02T10:00:00Z', total: 3000, paid: 0, items: [{ qty: 1 }] }],
    register: [{ created_at: '2026-12-03T10:00:00Z', total: 2500, net: 2500, items: [{ qty: 1 }, { qty: 2 }] }],
    website: [{ id: 'w1', customer_name: 'Lee', item_quantity: 4, item_subtotal: 100 }],
    websitePayments: [{ order_id: 'w1', amount: 50, received_on: '2026-12-04' }],
    invoices: [{ id: 'i1', total: 200, line_items: [{ quantity: 10 }], invoice_number: '1001' }],
    invoicePayments: [{ invoice_id: 'i1', amount: 200, received_on: '2026-12-05' }],
    manual: [{ created_at: '2026-12-06T10:00:00Z', quantity: 6, status: 'Completed', internal_notes: 'Price: $90\nPaid: Yes' }, { created_at: '2026-12-06T10:00:00Z', quantity: 6, status: 'Completed', internal_notes: 'Price: $90\nPaid: No' }],
  });
  assert.deepEqual(Array.from(e, (x) => [x.source, x.amount, x.pieces]), [
    ['christmas', 50, 2], ['register', 25, 3], ['website', 50, 2], ['invoice', 200, 10], ['manual', 90, 6]]);
});

test('summarize: only counts money and expenses inside the chosen period', () => {
  const now = new Date(2026, 11, 10);
  const entries = [{ day: '2026-12-05', amount: 100, pieces: 10, source: 'register' }, { day: '2026-11-20', amount: 400, pieces: 0, source: 'invoice' }];
  const expenses = [{ spent_on: '2026-12-01', amount: 20, category: 'blanks' }, { spent_on: '2026-11-02', amount: 50, category: 'transfers' }];
  const m = M.summarize({ entries, expenses, settings: null, period: 'month', now });
  assert.equal(m.income, 100); assert.equal(m.expenses, 20); assert.equal(m.pressing, 15); assert.equal(m.left, 65);
  const last = M.summarize({ entries, expenses, settings: null, period: 'last', now });
  assert.equal(last.income, 400); assert.equal(last.expenses, 50);
  assert.equal(M.summarize({ entries, expenses, settings: null, period: 'all', now }).income, 500);
});

// ---- Browser ----
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

const today = new Date(); const iso = (d) => d.toISOString().slice(0, 10);
function tables() {
  const t = sampleData();
  t.cc_expenses = [{ id: 'e1', spent_on: iso(today), amount: 40, category: 'blanks', vendor: 'S&S', note: '' }];
  t.cc_pricing = [];
  t.business_invoices = [...(t.business_invoices || []), { id: 'inv-m', invoice_number: '2001', customer_name: 'Team Co', total: 200, line_items: [{ quantity: 20 }] }];
  t.invoice_payments = [{ id: 'p-m', invoice_id: 'inv-m', amount: 200, received_on: iso(today) }];
  return t;
}
async function withChristmas(page) {
  await page.route('**/api/seasonal-store/dashboard', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ online: [], pos: [{ id: 'r1', created_at: today.toISOString(), total: 3000, net: 3000, items: [{ qty: 2 }] }] }) }));
}

test('Money page: shows money in, spending, pressing pay, and what you keep', async () => {
  const t = await harness.open({ tables: tables() });
  try {
    await withChristmas(t.page);
    await t.go('money');
    await t.page.waitForSelector('#money-root .mn-flow');
    await t.page.waitForFunction(() => /\$230\.00/.test(document.querySelector('#money-root')?.innerText || ''));
    const text = await t.page.innerText('#money-root');
    // $200 invoice + $30 in person = $230 in; 22 pieces × 1.50 = $33; 230 − 40 − 33 = $157 to split
    assert.match(text, /\$230\.00/); assert.match(text, /\$40\.00/); assert.match(text, /\$33\.00/); assert.match(text, /\$157\.00/);
    assert.match(text, /\$78\.50/);  // 50% personal savings
    assert.match(text, /\$62\.80/);  // 40% business
    assert.match(text, /\$15\.70/);  // 10% you
    assert.match(text, /\$127\.20/); // you keep: 33 + 78.50 + 15.70
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('tipTotals: counts tips in the period only, apart from money in', () => {
  const now = new Date(2026, 11, 21);
  const tips = [{ amount: 0.5, received_on: '2026-12-20' }, { amount: 5, received_on: '2026-11-03' }, { amount: 0, received_on: '2026-12-20' }];
  const m = M.summarize({ entries: [{ day: '2026-12-20', amount: 153.5, pieces: 1, source: 'invoice' }], expenses: [], settings: null, period: 'month', now, tips });
  assert.equal(m.tips, 0.5); assert.equal(m.tipCount, 1);
  assert.equal(m.income, 153.5, 'tips are not money in');
  assert.equal(M.summarize({ entries: [], expenses: [], settings: null, period: 'all', now, tips }).tips, 5.5);
  assert.equal(M.summarize({ entries: [], expenses: [], settings: null, period: 'all', now }).tips, 0, 'no tips table yet');
});

test('Money page: tips show on their own line and do not change money in', async () => {
  const tb = tables();
  tb.cc_invoice_tips = [{ amount: 0.5, received_on: iso(today) }];
  const t = await harness.open({ tables: tb });
  try {
    await withChristmas(t.page);
    await t.go('money');
    await t.page.waitForFunction(() => /Tips: \$0\.50/.test(document.querySelector('#money-root')?.innerText || ''));
    const text = await t.page.innerText('#money-root');
    assert.match(text, /Tips: \$0\.50 from 1 payment\. Kept out of money in, sales and your split\./);
    assert.match(text, /\$230\.00/); assert.match(text, /\$157\.00/); // same as without the tip
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Money page: add, edit and delete an expense, and save the split', async () => {
  const t = await harness.open({ tables: tables() });
  try {
    await withChristmas(t.page);
    await t.go('money');
    await t.page.waitForSelector('[data-mn="add"]');
    await t.page.click('[data-mn="add"]');
    await t.page.fill('[data-mn-form="expense"] [name="amount"]', '25.5');
    await t.page.selectOption('[data-mn-form="expense"] [name="category"]', 'transfers');
    await t.page.fill('[data-mn-form="expense"] [name="vendor"]', 'Ninja Transfers');
    await t.page.click('[data-mn-form="expense"] [type="submit"]');
    await t.page.waitForFunction(() => /Ninja Transfers/.test(document.querySelector('#money-root').innerText));
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins.length, 1); assert.equal(ins[0].payload.amount, 25.5); assert.equal(ins[0].payload.category, 'transfers');
    // A new transfers expense opens "What was this expense used for?" so it can be linked to orders.
    await t.page.waitForSelector('#wf-dialog[open]');
    assert.match(await t.page.textContent("#wf-dialog"), /Break down this expense/);
    await t.page.click('#wf-dialog [data-wf-cancel]');
    await t.page.waitForSelector('#wf-dialog[open]', { state: 'detached' }).catch(() => {});

    await t.page.click('[data-mn="edit"][data-id="e1"]');
    await t.page.fill('[data-mn-form="expense"] [name="amount"]', '45');
    await t.page.click('[data-mn-form="expense"] [type="submit"]');
    const up = await t.writes('update', 'cc_expenses');
    assert.equal(up.length, 1); assert.equal(up[0].payload.amount, 45); assert.deepEqual(up[0].eq, [['id', 'e1']]);

    await t.page.click('[data-mn="delete"][data-id="e1"]');
    assert.match(t.dialogs.at(-1), /Delete the \$45\.00 expense/);
    assert.equal((await t.writes('delete', 'cc_expenses')).length, 1);

    await t.page.click('.mn-settings summary');
    await t.page.fill('[name="pct_you"]', '20');
    await t.page.click('[data-mn-form="settings"] [type="submit"]');
    assert.match(await t.page.innerText('.mn-status'), /must add up to 100%/);
    assert.equal((await t.writes('upsert', 'cc_pricing')).length, 0);
    await t.page.fill('[name="pct_business"]', '30');
    await t.page.fill('[name="perPiece"]', '2');
    await t.page.click('[data-mn-form="settings"] [type="submit"]');
    const saved = await t.writes('upsert', 'cc_pricing');
    assert.equal(saved.length, 1); assert.equal(saved[0].payload.key, 'finance');
    assert.equal(saved[0].payload.value.perPiece, 2);
    assert.deepEqual(saved[0].payload.value.buckets.map((b) => b.pct), [50, 30, 20]);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Money page works on a phone and says so when the expense log is not set up', async () => {
  const t = await harness.open({ tables: tables(), fail: { cc_expenses: { message: 'relation "public.cc_expenses" does not exist', code: '42P01' } }, viewport: { width: 390, height: 844 } });
  try {
    await withChristmas(t.page);
    await t.go('money');
    await t.page.waitForSelector('#money-root .mn-flow');
    await t.page.waitForFunction(() => /not set up yet/.test(document.querySelector('#money-root').innerText));
    const over = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, 'no sideways scrolling on a phone (' + over + 'px)');
    assert.equal(await t.page.$('[data-mn="add"]'), null);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
