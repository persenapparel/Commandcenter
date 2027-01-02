// Preview pictures of the customer book (Jan 2), made with the FAKE Supabase client. Made-up people only.
// Run: NODE_PATH=<playwright> SHOT_DIR=/tmp/shots node --test tests/customer-book-screenshots.mjs
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { startHarness } from './helpers/command-center-harness.mjs';
import { bookTables, routeOrders } from './helpers/customer-book-sample.mjs';

const out = process.env.SHOT_DIR || '/tmp/customer-book-shots';
fs.mkdirSync(out, { recursive: true });
const shot = (name) => path.join(out, name);
const PHONE = { width: 390, height: 844 };
let harness;
test.before(async () => { harness = await startHarness(); });
test.after(async () => { await harness?.close(); });

async function ready(t) {
  await routeOrders(t.page);
  await t.go('contacts');
  await t.page.evaluate(() => window.PersenCustomerBook.reload());
  await t.page.waitForFunction(() => /Rob Klein/.test(document.getElementById('cust-book-root')?.innerText || ''));
  await t.page.evaluate(() => document.fonts?.ready); await t.page.waitForTimeout(400);
}
const tab = async (t, id) => { await t.page.click(`[data-cb="tab"][data-id="${id}"]`); await t.page.waitForTimeout(200); };
// Element pictures: hide the fixed top and bottom bars so they don't cover the panel.
const HIDE = '.cc-bottom,.owner-header{visibility:hidden!important}';
const el = async (t, sel, name) => { const tag = await t.page.addStyleTag({ content: HIDE }); await t.page.locator(sel).screenshot({ path: shot(name) }); await tag.evaluate((n) => n.remove()); };
const book = (t, name) => el(t, '#cust-book-root', name);

for (const [label, viewport] of [['desktop', { width: 1366, height: 900 }], ['phone', PHONE]]) {
  test(label + ': book tabs and a customer page', async () => {
    const t = await harness.open({ tables: bookTables(), viewport, realFonts: true });
    try {
      await ready(t);
      await book(t, label + '-01-everyone.png');
      await t.page.click('#cust-book-root [data-cb="open"]');
      await t.page.waitForTimeout(200);
      await book(t, label + '-02-not-saved-person-opened.png');
      await tab(t, 'reach'); await book(t, label + '-03-reach-out.png');
      await tab(t, 'quiet'); await book(t, label + '-04-quiet-quotes.png');
      await tab(t, 'dups'); await book(t, label + '-05-possible-duplicates.png');
      await tab(t, 'everyone');
      await t.page.click('[data-click="select-contact"][data-id="c1"]');
      await t.page.waitForSelector('#cust-book-summary .cb-tiles');
      await t.page.waitForTimeout(300);
      await t.page.evaluate(() => window.scrollTo(0, 0));
      await t.page.screenshot({ path: shot(label + '-06-customer-page.png'), fullPage: false });
      await el(t, '#cust-book-summary', label + '-07-customer-summary.png');
    } finally { await t.close(); }
  });
}
