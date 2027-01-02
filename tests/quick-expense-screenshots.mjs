// Preview pictures of quick expense logging (Jan 2), made with the FAKE Supabase client. Sample data only.
// Run: NODE_PATH=<playwright> SHOT_DIR=/tmp/shots node --test tests/quick-expense-screenshots.mjs
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { startHarness, sampleData } from './helpers/command-center-harness.mjs';

const out = process.env.SHOT_DIR || '/tmp/quick-expense-shots';
fs.mkdirSync(out, { recursive: true });
const shot = (name) => path.join(out, name);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const HASH = crypto.createHash('sha256').update(PNG).digest('hex');
const PHONE = { width: 390, height: 844 };
const today = new Date().toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
function tables(extra = []) {
  const t = sampleData();
  t.cc_expenses = [
    { id: 'e1', spent_on: daysAgo(3), amount: 64.2, category: 'transfers', vendor: 'Ninja Transfers', note: 'Gang sheet 22x60', checked: true, tax: null, paid_with: 'card', receipt_path: '11111111-1111-4111-8111-111111111111/a.jpg' },
    { id: 'e2', spent_on: daysAgo(6), amount: 212.4, category: 'blanks', vendor: 'S&S Activewear', note: '50 black tees', checked: true, tax: 0, paid_with: 'card' },
    ...extra,
  ];
  t.cc_pricing = [];
  return t;
}
const reading = { data: { ok: true, configured: true, reading: { is_receipt: true, vendor: 'Uline', date: today, total: 31.75, tax: 2.35, shipping: 0, category: 'supplies', paid_with: 'card', lines: [{ description: 'Poly mailers 10x13', quantity: 100, unit_price: 0.29, line_total: 29.4 }], unsure: ['date'] } }, error: null };
const off = { data: { ok: true, configured: false }, error: null };

let harness;
test.before(async () => { harness = await startHarness(); });
test.after(async () => { await harness?.close(); });
async function quiet(page) { await page.route('**/api/seasonal-store/dashboard', (r) => r.fulfill({ contentType: 'application/json', body: '{"online":[],"pos":[]}' })); }
async function settle(page) { await page.evaluate(() => document.fonts?.ready); await page.waitForTimeout(400); }
async function pick(t, selector, wait = '[data-rs-form]') {
  const [chooser] = await Promise.all([t.page.waitForEvent('filechooser'), t.page.click(selector)]);
  await chooser.setFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: PNG });
  if (wait) await t.page.waitForSelector(wait);
}

test('phone: bottom bar, filled card, saved note', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading }, viewport: PHONE, realFonts: true });
  try {
    await quiet(t.page); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-01-home-bottom-bar.png') });
    await pick(t, '.cc-bottom .cc-snap'); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-02-card-filled-in.png') });
    await t.page.click('[data-rs-form] .rs-save'); await t.page.waitForSelector('.rs-toast'); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-03-saved-snap-another.png') });
  } finally { await t.close(); }
});

test('phone: duplicate warning, same photo again, reading off, shortcut', async () => {
  let t = await harness.open({ tables: tables([{ id: 'e3', spent_on: daysAgo(1), amount: 31.75, category: 'supplies', vendor: 'Uline', checked: true }]), functions: { 'cc-receipt-read': reading }, viewport: PHONE, realFonts: true });
  try {
    await quiet(t.page);
    await pick(t, '.cc-bottom .cc-snap');
    await t.page.click('[data-rs-form] .rs-save'); await t.page.waitForSelector('.rs-warn'); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-04-looks-like-a-duplicate.png') });
  } finally { await t.close(); }
  t = await harness.open({ tables: tables([{ id: 'e4', spent_on: daysAgo(9), amount: 31.75, category: 'supplies', vendor: 'Uline', checked: true, receipt_hash: HASH }]), functions: { 'cc-receipt-read': reading }, viewport: PHONE, realFonts: true });
  try {
    await quiet(t.page);
    await pick(t, '.cc-bottom .cc-snap', '[data-rs-again]'); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-05-same-photo-already-logged.png') });
  } finally { await t.close(); }
  t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': off }, viewport: PHONE, realFonts: true });
  try {
    await quiet(t.page);
    await pick(t, '.cc-bottom .cc-snap');
    await t.page.fill('[data-rs-form] [name="amount"]', '88.00');
    await t.page.fill('[data-rs-form] [name="vendor"]', 'Ninja Transfers'); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-06-no-ai-key-type-it-store-remembered.png') });
  } finally { await t.close(); }
  t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading }, viewport: PHONE, realFonts: true, query: '?snap=1' });
  try {
    await quiet(t.page); await t.page.waitForSelector('.rs-prompt'); await settle(t.page);
    await t.page.screenshot({ path: shot('phone-07-home-screen-shortcut.png') });
  } finally { await t.close(); }
});

test('desktop: menu button, card, Money list', async () => {
  const t = await harness.open({ tables: tables(), functions: { 'cc-receipt-read': reading }, realFonts: true });
  try {
    await quiet(t.page);
    await t.go('money'); await t.page.waitForSelector('#money-root .mn-list'); await settle(t.page);
    await t.page.screenshot({ path: shot('desktop-01-menu-snap-button.png') });
    await pick(t, '.cc-side-snap'); await settle(t.page);
    await t.page.screenshot({ path: shot('desktop-02-card.png') });
    await t.page.click('[data-rs-form] .rs-save');
    await t.page.waitForFunction(() => /Uline/.test(document.querySelector('#money-root')?.innerText || ''));
    await t.page.locator('#money-root .mn-list').scrollIntoViewIfNeeded(); await settle(t.page);
    await t.page.screenshot({ path: shot('desktop-03-money-list-tax-paid-with.png') });
  } finally { await t.close(); }
});
