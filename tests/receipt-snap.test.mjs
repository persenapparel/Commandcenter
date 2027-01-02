// Snap a receipt and the bookkeeper screen (receipt-snap.js, bookkeeper.js, money.js, admin.js).
// Fake Supabase only: no live services, no AI. Run: node --test tests/receipt-snap.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { repoRoot, startHarness, sampleData } from './helpers/command-center-harness.mjs';

const sandbox = { window: {}, crypto: globalThis.crypto };
vm.runInNewContext(fs.readFileSync(repoRoot + '/receipt-snap.js', 'utf8'), sandbox);
const R = sandbox.window.PersenReceipts;

test('findDuplicate: same amount within a week at the same store (or no store)', () => {
  const list = [{ id: 'a', amount: 64.2, spent_on: '2026-12-15', vendor: 'Ninja Transfers' }, { id: 'b', amount: 10, spent_on: '2026-12-01', vendor: '' }];
  assert.equal(R.findDuplicate(list, { amount: 64.2, spent_on: '2026-12-18', vendor: 'ninja transfers' })?.id, 'a');
  assert.equal(R.findDuplicate(list, { amount: 64.2, spent_on: '2026-12-18', vendor: '' })?.id, 'a');
  assert.equal(R.findDuplicate(list, { amount: 64.2, spent_on: '2026-12-18', vendor: 'S&S Activewear' }), null);
  assert.equal(R.findDuplicate(list, { amount: 64.2, spent_on: '2026-12-30', vendor: 'Ninja Transfers' }), null);
  assert.equal(R.findDuplicate(list, { amount: 64.21, spent_on: '2026-12-18', vendor: 'Ninja Transfers' }), null);
  assert.equal(R.findDuplicate(list, { id: 'a', amount: 64.2, spent_on: '2026-12-15', vendor: 'Ninja Transfers' }), null);
});

test('fromReading: fills the card, keeps what to check, and starts empty without a reading', () => {
  const v = R.fromReading({ vendor: 'S&S Activewear', date: '2026-12-17', total: 98.4, tax: 7.1, shipping: 0, category: 'blanks', unsure: ['date'],
    lines: [{ description: 'Gildan 5000 Black M', quantity: 12, unit_price: 3.2, line_total: 38.4 }, { description: 'Gildan 18500 Navy L', quantity: 4, unit_price: 13.2, line_total: 52.9 }] }, '2026-12-20');
  assert.equal(v.amount, 98.4); assert.equal(v.spent_on, '2026-12-17'); assert.equal(v.category, 'blanks');
  assert.equal(v.note, '12 × Gildan 5000 Black M, 4 × Gildan 18500 Navy L');
  assert.equal(v.summary, '2 lines'); // tax has its own field now
  assert.equal(v.tax, 7.1);
  assert.deepEqual([...v.unsure], ['date']);
  const empty = R.fromReading(null, '2026-12-20');
  assert.equal(empty.amount, ''); assert.equal(empty.spent_on, '2026-12-20'); assert.equal(empty.unsure.size, 0);
});

// ---- Browser ----
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const today = new Date().toISOString().slice(0, 10);
function tables(extra = []) {
  const t = sampleData();
  t.cc_expenses = [{ id: 'e1', spent_on: today, amount: 40, category: 'blanks', vendor: 'S&S', note: '', checked: true }, ...extra];
  t.cc_pricing = [];
  return t;
}
const reading = (over = {}) => ({ data: { ok: true, configured: true, reading: { is_receipt: true, vendor: 'Uline', date: today, total: 31.75, tax: 2.35, shipping: 0, category: 'supplies', lines: [{ description: 'Poly mailers 10x13', quantity: 100, unit_price: 0.29, line_total: 29.4 }], unsure: [], ...over } }, error: null });
async function quietChristmas(page) {
  await page.route('**/api/seasonal-store/dashboard', (r) => r.fulfill({ contentType: 'application/json', body: '{"online":[],"pos":[]}' }));
}
async function snap(t, selector) {
  const [chooser] = await Promise.all([t.page.waitForEvent('filechooser'), t.page.click(selector)]);
  await chooser.setFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG });
  await t.page.waitForSelector('[data-rs-form]');
}

test('Owner: snap a receipt on Money, the reading fills the card, Save logs it with the photo', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading() } });
  try {
    await quietChristmas(t.page);
    await t.go('money');
    await t.page.waitForSelector('[data-mn="snap"]');
    await snap(t, '[data-mn="snap"]');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="amount"]'), '31.75');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="vendor"]'), 'Uline');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="category"]'), 'supplies');
    assert.equal(await t.page.locator('.rs-unsure').count(), 0);
    const up = await t.writes('upload', 'expense-receipts');
    assert.equal(up.length, 1);
    assert.match(up[0].payload.path, /^11111111-1111-4111-8111-111111111111\/\d{8}-[a-z0-9]+\.jpg$/);
    assert.equal(up[0].payload.contentType, 'image/jpeg');
    assert.deepEqual((await t.writes('invoke', 'cc-receipt-read'))[0].payload, { path: up[0].payload.path });
    await t.page.click('[data-rs-form] [type="submit"]');
    await t.page.waitForSelector('.rs-overlay', { state: 'detached' });
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins.length, 1);
    assert.equal(ins[0].payload.amount, 31.75);
    assert.equal(ins[0].payload.receipt_path, up[0].payload.path);
    assert.equal(ins[0].payload.source, 'receipt');
    assert.equal(ins[0].payload.checked, true);
    assert.equal(ins[0].payload.ai_reading.lines.length, 1);
    await t.page.waitForFunction(() => /Uline/.test(document.querySelector('#money-root').innerText));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Owner: unsure fields are marked; with reading switched off the card opens empty to type', async () => {
  let t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading({ unsure: ['total', 'date'] }) } });
  try {
    await quietChristmas(t.page);
    await t.go('money'); await t.page.waitForSelector('[data-mn="snap"]');
    await snap(t, '[data-mn="snap"]');
    assert.equal(await t.page.locator('.rs-unsure').count(), 2);
    assert.match(await t.page.innerText('[data-rs-form]'), /Check this/);
  } finally { await t.close(); }

  t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': { data: { ok: true, configured: false }, error: null } } });
  try {
    await quietChristmas(t.page);
    await t.go('money'); await t.page.waitForSelector('[data-mn="snap"]');
    await snap(t, '[data-mn="snap"]');
    assert.match(await t.page.innerText('.rs-note'), /isn't switched on yet/);
    assert.equal(await t.page.inputValue('[data-rs-form] [name="amount"]'), '');
    await t.page.fill('[data-rs-form] [name="amount"]', '12.5');
    await t.page.selectOption('[data-rs-form] [name="category"]', 'other');
    await t.page.click('[data-rs-form] [type="submit"]');
    await t.page.waitForSelector('.rs-overlay', { state: 'detached' });
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins[0].payload.amount, 12.5);
    assert.equal(ins[0].payload.source, 'receipt'); // the photo is still kept
    assert.equal(ins[0].payload.ai_reading, null);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Owner: a likely duplicate asks first; "Looks right" checks a bookkeeper expense; receipts open', async () => {
  const waiting = { id: 'e2', spent_on: today, amount: 31.75, category: 'supplies', vendor: 'Uline', note: '', checked: false, receipt_path: '22222222-2222-4222-8222-222222222222/20261220-abc.jpg' };
  const t = await harness.open({ tables: tables([waiting]), functions: { 'cc-receipt-read': reading() } });
  try {
    await quietChristmas(t.page);
    await t.go('money'); await t.page.waitForSelector('[data-mn="ok"][data-id="e2"]');
    assert.match(await t.page.innerText('#money-root'), /Check me/);
    await snap(t, '[data-mn="snap"]');
    await t.page.click('[data-rs-form] [type="submit"]');
    await t.page.waitForFunction(() => /looks like the \$31\.75 Uline expense/.test(document.querySelector('.rs-status')?.textContent || ''));
    assert.equal(await t.page.innerText('[data-rs-form] .rs-save'), 'Save anyway');
    assert.equal((await t.writes('insert', 'cc_expenses')).length, 0);
    await t.page.click('[data-rs="close"] >> nth=0');
    await t.page.waitForSelector('.rs-overlay', { state: 'detached' });
    const removed = await t.writes('remove', 'expense-receipts');
    assert.equal(removed.length, 1, 'the photo of a cancelled snap is removed');

    await t.page.click('[data-mn="receipt"][data-id="e2"]');
    await t.page.waitForSelector('.rs-img');
    assert.equal((await t.writes('signed-url', 'expense-receipts'))[0].payload.path, waiting.receipt_path);
    await t.page.keyboard.press('Escape');

    await t.page.click('[data-mn="ok"][data-id="e2"]');
    await t.page.waitForFunction(() => /Marked as checked/.test(document.querySelector('.mn-status')?.textContent || ''));
    const upd = await t.writes('update', 'cc_expenses');
    assert.equal(upd.length, 1); assert.equal(upd[0].payload.checked, true); assert.deepEqual(upd[0].eq, [['id', 'e2']]);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Bookkeeper login: only the expense screen; what Ruth saves waits for the owner', async () => {
  const t = await harness.open({ tables: tables(), notAdmin: true, rpc: { cc_is_bookkeeper: { data: true, error: null } }, functions: { 'cc-receipt-read': reading() }, waitFor: '[data-bk="snap"]' });
  try {
    assert.equal(await t.page.locator('.owner-nav').count(), 0, 'no owner menu');
    assert.match(await t.page.innerText('.bk-wrap'), /Expenses/);
    await snap(t, '[data-bk="snap"]');
    assert.match(await t.page.innerText('[data-rs-form] h3'), /Log this receipt/);
    await t.page.click('[data-rs-form] [type="submit"]');
    await t.page.waitForFunction(() => /owner will check/.test(document.querySelector('.bk-status')?.textContent || ''));
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins.length, 1); assert.equal(ins[0].payload.checked, false);
    assert.match(await t.page.innerText('.bk-list'), /Waiting for check/);

    await t.page.click('[data-bk="type"]');
    await t.page.fill('[data-rs-form] [name="amount"]', '9.99');
    await t.page.selectOption('[data-rs-form] [name="category"]', 'shipping');
    await t.page.click('[data-rs-form] [type="submit"]');
    await t.page.waitForSelector('.rs-overlay', { state: 'detached' });
    const all = await t.writes('insert', 'cc_expenses');
    assert.equal(all.length, 2); assert.equal(all[1].payload.receipt_path, null); assert.equal(all[1].payload.source, 'manual'); assert.equal(all[1].payload.checked, false);

    await t.page.click('[data-bk="signout"]');
    await t.page.waitForSelector('#owner-login');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Not an owner and not a bookkeeper: still the sign-in screen', async () => {
  const t = await harness.open({ tables: tables(), notAdmin: true, waitFor: '#owner-login' });
  try {
    assert.match(await t.page.innerText('body'), /not on the approved owner\/employee list/);
    assert.equal(await t.page.locator('[data-bk="snap"]').count(), 0);
  } finally { await t.close(); }
});
