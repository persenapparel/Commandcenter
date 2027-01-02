// Quick expense logging (Jan 2): the 📸 button on every page, tax and "paid with", the same photo caught
// before it is read again, duplicate checks from any page, a store's usual type, a cancelled snap's photo
// removed, the "Snap another" note, the phone shortcut (?snap=1), and saving before the database change.
// Fake Supabase only: no live services, no AI. Run: NODE_PATH=<playwright> node --test tests/quick-expense.test.mjs
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { repoRoot, startHarness, sampleData } from './helpers/command-center-harness.mjs';

const sandbox = { window: {}, crypto: globalThis.crypto };
vm.runInNewContext(fs.readFileSync(repoRoot + '/receipt-snap.js', 'utf8'), sandbox);
const R = sandbox.window.PersenReceipts;

test('guessCategory: the type used last time at the same store', () => {
  const list = [
    { vendor: 'Ninja Transfers', category: 'transfers', spent_on: '2026-12-10' },
    { vendor: 'Uline', category: 'supplies', spent_on: '2026-12-01' },
    { vendor: 'Uline', category: 'shipping', spent_on: '2026-12-20' },
  ];
  assert.equal(R.guessCategory(list, 'ninja transfers'), 'transfers');
  assert.equal(R.guessCategory(list, 'Ninja Trans'), 'transfers');
  assert.equal(R.guessCategory(list, 'ULINE'), 'shipping');
  assert.equal(R.guessCategory(list, 'Ul'), '');
  assert.equal(R.guessCategory(list, 'Home Depot'), '');
  assert.deepEqual([...R.pastVendors(list)], ['Uline', 'Ninja Transfers']);
});

test('fromReading: tax and paid with; the store\'s usual type when the reading isn\'t sure', () => {
  const past = [{ vendor: 'Ninja Transfers', category: 'transfers', spent_on: '2026-12-10' }];
  const v = R.fromReading({ vendor: 'Ninja Transfers', date: '2026-12-30', total: 64.2, tax: 4.2, shipping: 0, category: 'other', paid_with: 'paypal', unsure: ['category'], lines: [] }, '2027-01-02', { expenses: past, paid: 'card' });
  assert.equal(v.category, 'transfers'); assert.equal(v.learned, true); assert.equal(v.unsure.has('category'), false);
  assert.equal(v.tax, 4.2); assert.equal(v.paid_with, 'paypal');
  const w = R.fromReading({ vendor: 'X', total: 10, tax: 0, category: 'supplies', unsure: [], lines: [] }, '2027-01-02', { paid: 'venmo' });
  assert.equal(w.paid_with, 'venmo'); assert.equal(w.tax, ''); assert.equal(w.learned, false);
  assert.equal(R.fromReading({ total: 5, tax: 9, category: 'other', unsure: [] }, '2027-01-02').tax, '', 'tax over the total is not trusted');
  assert.equal(R.extras({ tax: 2.35, paid_with: 'card' }), 'tax $2.35 · paid by Card');
  assert.equal(R.extras({}), '');
});

// ---- Browser ----
let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const HASH = crypto.createHash('sha256').update(PNG).digest('hex');
const PHONE = { width: 390, height: 844 };
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
function tables(extra = []) {
  const t = sampleData();
  t.cc_expenses = [{ id: 'e1', spent_on: daysAgo(20), amount: 40, category: 'blanks', vendor: 'S&S Activewear', note: '', checked: true }, ...extra];
  t.cc_pricing = [];
  return t;
}
const reading = (over = {}) => ({ data: { ok: true, configured: true, reading: { is_receipt: true, vendor: 'Uline', date: today, total: 31.75, tax: 2.35, shipping: 0, category: 'supplies', paid_with: 'card', lines: [{ description: 'Poly mailers 10x13', quantity: 100, unit_price: 0.29, line_total: 29.4 }], unsure: [], ...over } }, error: null });
const off = { data: { ok: true, configured: false }, error: null };
async function quiet(page) {
  await page.route('**/api/seasonal-store/dashboard', (r) => r.fulfill({ contentType: 'application/json', body: '{"online":[],"pos":[]}' }));
}
async function pick(t, selector, wait = '[data-rs-form]') {
  const [chooser] = await Promise.all([t.page.waitForEvent('filechooser'), t.page.click(selector)]);
  await chooser.setFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG });
  if (wait) await t.page.waitForSelector(wait);
}

test('Phone: 📸 in the bottom bar on any page; tax and paid with fill in; Save keeps them and the photo fingerprint', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading() }, viewport: PHONE });
  try {
    await quiet(t.page);
    await t.go('all-orders');
    assert.equal(await t.page.isVisible('.cc-bottom .cc-snap'), true);
    await pick(t, '.cc-bottom .cc-snap');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="tax"]'), '2.35');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="paid_with"]'), 'card');
    assert.equal(await t.page.innerText('[data-rs-form] .rs-save'), 'Save $31.75');
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForSelector('.rs-toast');
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins.length, 1);
    assert.equal(ins[0].payload.tax, 2.35);
    assert.equal(ins[0].payload.paid_with, 'card');
    assert.equal(ins[0].payload.receipt_hash, HASH);
    assert.equal(ins[0].payload.ai_reading.paid_with, 'card');
    assert.match(await t.page.innerText('.rs-toast'), /Saved \$31\.75 at Uline/);
    assert.equal(await t.page.locator('.rs-toast [data-rs-toast="link"]').count(), 0, 'supplies: no orders question');
    assert.equal(await t.page.evaluate(() => localStorage.getItem('pa_rs_paid_with')), 'card');
    // "Snap another" opens the camera again.
    await pick(t, '.rs-toast [data-rs-toast="again"]', '.rs-overlay');
    assert.equal((await t.writes('upload', 'expense-receipts')).length >= 1, true);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('The same photo snapped again is caught before it is uploaded or read; "Log it again anyway" goes on', async () => {
  const before1 = { id: 'e7', spent_on: daysAgo(40), amount: 31.75, category: 'supplies', vendor: 'Uline', checked: true, receipt_hash: HASH, receipt_path: '11111111-1111-4111-8111-111111111111/20261120-old.jpg' };
  const t = await harness.open({ tables: tables([before1]), functions: { 'cc-receipt-read': reading() }, viewport: PHONE });
  try {
    await quiet(t.page);
    await pick(t, '.cc-bottom .cc-snap', '[data-rs-again]');
    assert.match(await t.page.innerText('.rs-card'), /Already logged/);
    assert.match(await t.page.innerText('.rs-card'), /\$31\.75 at Uline/);
    assert.equal((await t.writes('upload', 'expense-receipts')).length, 0);
    assert.equal((await t.writes('invoke', 'cc-receipt-read')).length, 0);
    await t.page.click('[data-rs-again]');
    await t.page.waitForSelector('[data-rs-form]');
    assert.equal((await t.writes('invoke', 'cc-receipt-read')).length, 1);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Home: the snap there checks for duplicates too (it used to skip them)', async () => {
  const dup = { id: 'e3', spent_on: daysAgo(2), amount: 31.75, category: 'supplies', vendor: 'Uline', checked: true };
  const t = await harness.open({ tables: tables([dup]), functions: { 'cc-receipt-read': reading() } });
  try {
    await quiet(t.page);
    await t.page.waitForSelector('[data-wf="snap"]');
    await pick(t, '[data-wf="snap"]');
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForFunction(() => /looks like the \$31\.75 Uline expense/.test(document.querySelector('.rs-status')?.textContent || ''));
    assert.equal((await t.writes('insert', 'cc_expenses')).length, 0);
    await t.page.click('[data-rs-form] .rs-save'); // "Save anyway"
    await t.page.waitForSelector('.rs-toast');
    assert.equal((await t.writes('insert', 'cc_expenses')).length, 1);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Reading switched off: a clear note, last "paid with" remembered, a known store picks its usual type, "Which orders?" for transfers', async () => {
  const ninja = { id: 'e4', spent_on: daysAgo(30), amount: 88, category: 'transfers', vendor: 'Ninja Transfers', checked: true };
  const t = await harness.open({ tables: tables([ninja]), functions: { 'cc-receipt-read': off }, viewport: PHONE });
  try {
    await quiet(t.page);
    await t.page.evaluate(() => localStorage.setItem('pa_rs_paid_with', 'venmo'));
    await pick(t, '.cc-bottom .cc-snap');
    assert.match(await t.page.innerText('.rs-note'), /isn't switched on yet.*photo is still saved/s);
    assert.equal(await t.page.inputValue('[data-rs-form] [name="paid_with"]'), 'venmo');
    await t.page.fill('[data-rs-form] [name="amount"]', '64.2');
    await t.page.fill('[data-rs-form] [name="vendor"]', 'Ninja Transfers');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="category"]'), 'transfers');
    assert.equal(await t.page.isVisible('.rs-learned'), true);
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForSelector('.rs-toast [data-rs-toast="link"]');
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins[0].payload.category, 'transfers');
    assert.equal(ins[0].payload.paid_with, 'venmo');
    assert.equal(ins[0].payload.source, 'receipt');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Tax over the total is stopped; closing the card removes the photo it uploaded', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading() }, viewport: PHONE });
  try {
    await quiet(t.page);
    await pick(t, '.cc-bottom .cc-snap');
    await t.page.fill('[data-rs-form] [name="tax"]', '40');
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForFunction(() => /tax can't be more/.test(document.querySelector('.rs-status')?.textContent || ''));
    assert.equal((await t.writes('insert', 'cc_expenses')).length, 0);
    const up = await t.writes('upload', 'expense-receipts');
    await t.page.click('[data-rs-form] [data-rs="close"] >> nth=-1');
    await t.page.waitForSelector('.rs-overlay', { state: 'detached' });
    await t.page.waitForTimeout(100);
    assert.deepEqual((await t.writes('remove', 'expense-receipts'))[0]?.payload, [up[0].payload.path]);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Before the database change is applied, it still saves (tax and paid with go in the note)', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading() }, failColumns: ['tax', 'paid_with', 'receipt_hash'], viewport: PHONE });
  try {
    await quiet(t.page);
    await pick(t, '.cc-bottom .cc-snap');
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForSelector('.rs-toast');
    const ins = await t.writes('insert', 'cc_expenses');
    assert.equal(ins.length, 2);
    assert.equal('tax' in ins[1].payload || 'paid_with' in ins[1].payload || 'receipt_hash' in ins[1].payload, false);
    assert.match(ins[1].payload.note, /tax \$2\.35, paid by Card$/);
    assert.equal(ins[1].payload.receipt_path, (await t.writes('upload', 'expense-receipts'))[0].payload.path);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Desktop: "Snap a receipt" at the top of the menu; Money shows the new expense right away, once', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading() } });
  try {
    await quiet(t.page);
    await t.go('money');
    await t.page.waitForSelector('#money-root .mn-list');
    await pick(t, '.cc-side-snap');
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForFunction(() => /Uline/.test(document.querySelector('#money-root')?.innerText || ''));
    const text = await t.page.innerText('#money-root .mn-list');
    assert.equal(text.match(/Uline/g).length, 1);
    assert.match(text, /tax \$2\.35 · paid by Card/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Phone shortcut (?snap=1): one big button opens the camera; the address is cleaned up', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading() }, viewport: PHONE, query: '?snap=1' });
  try {
    await quiet(t.page);
    await t.page.waitForSelector('.rs-prompt');
    assert.equal(new URL(t.page.url()).searchParams.get('snap'), null);
    await pick(t, '[data-rs-go="snap"]');
    assert.equal(await t.page.inputValue('[data-rs-form] [name="amount"]'), '31.75');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Manifest: the home-screen shortcut points at ?snap=1', () => {
  const m = JSON.parse(fs.readFileSync(repoRoot + '/manifest.webmanifest', 'utf8'));
  assert.equal(m.shortcuts[0].url, './?snap=1');
  assert.match(m.shortcuts[0].name, /receipt/i);
});
