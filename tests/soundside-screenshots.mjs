// Soundside Print Co. preview pictures of the Command Center, made with the FAKE Supabase client
// (tests/helpers/command-center-harness.mjs). Sample data only; nothing contacts Supabase.
// Web fonts load from Google Fonts so the pictures show the real Archivo / Space Mono / Inter faces.
// Run: NODE_PATH=<playwright> SHOT_DIR=/tmp/shots node --test tests/soundside-screenshots.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startHarness, sampleData } from './helpers/command-center-harness.mjs';

const out = process.env.SHOT_DIR || '/tmp/soundside-shots';
fs.mkdirSync(out, { recursive: true });
const shot = (name) => path.join(out, name);

const invoice = {
  id: 'i9', invoice_number: 'PA-INV-48271', document_type: 'Invoice', status: 'Sent', created_at: '2026-12-28T15:00:00Z', due_date: '2027-01-08',
  customer_name: 'Rocky Point Fishing Club', customer_organization: 'Rocky Point Fishing Club', customer_email: 'club@example.com',
  line_items: [
    { name: 'Club hoodie', description: 'Navy, front crest', size: 'L', design: 'Crest front, name back', quantity: 12, unit_price: 42 },
    { name: 'Club tee', description: 'Sand, one-color print', size: 'M', quantity: 24, unit_price: 18 },
  ],
  subtotal: 936, shipping: 0, tax_amount: 0, discount_amount: 0, total: 936, public_notes: 'Deposit: 50% before production',
};

let harness;
test.before(async () => { harness = await startHarness(); });
test.after(async () => { await harness?.close(); });

async function settle(page) {
  await page.evaluate(() => document.fonts?.ready);
  await page.waitForTimeout(400);
}

test('dashboard, menu and header (desktop)', async () => {
  const tables = sampleData();
  tables.business_invoices = [...tables.business_invoices, invoice];
  const t = await harness.open({ tables, realFonts: true });
  await settle(t.page);
  await t.page.screenshot({ path: shot('01-dashboard-desktop.png') });
  await t.go('invoices'); await settle(t.page);
  await t.page.screenshot({ path: shot('02-invoices-list.png') });
  assert.match(await t.page.locator('.owner-logo').innerText(), /Soundside Print Co\./i);
  assert.deepEqual(t.errors, []);
  await t.close();
});

test('invoice, receipt and Epson ticket print pages', async () => {
  const t = await harness.open({ realFonts: true });
  const logo = harness.base + '/assets/brand/soundside-mark.svg';
  const pages = await t.page.evaluate(([inv, logo]) => ({
    invoice: window.PersenClassic.html(inv, { logo, paid: 468 }),
    receipt: window.PersenClassic.html(inv, { logo, paid: 936, balance: 0, receipt: true, payments: [{ amount: 468, method: 'venmo', received_on: '2026-12-28' }, { amount: 468, method: 'cash_check', received_on: '2027-01-05' }] }),
    ticket: window.PersenThermal.orderTicket(inv, { paid: 468, paper: 80 }),
    checkout: window.PersenCheckout ? window.PersenCheckout.documentHtml(inv, { paid: 0, balance: 936, payTo: { venmo: 'example', appleCash: '', checksPayableTo: '' }, mode: 'preview', logo }) : '',
  }), [invoice, logo]);
  for (const [name, html, w] of [['03-invoice.png', pages.invoice, 1000], ['04-receipt.png', pages.receipt, 1000], ['05-epson-ticket.png', pages.ticket, 420], ['06-customer-pay-page.png', pages.checkout, 1100]]) {
    if (!html) continue;
    const p = await t.page.context().newPage();
    await p.setViewportSize({ width: w, height: 900 });
    await p.setContent(html, { waitUntil: 'load' });
    await settle(p);
    await p.screenshot({ path: shot(name), fullPage: true });
    await p.close();
  }
  assert.match(pages.invoice, /SOUNDSIDE PRINT CO\./);
  assert.match(pages.ticket, /SOUNDSIDE PRINT CO\./);
  await t.close();
});

test('invoice number letters: preview only, nothing saved', async () => {
  const t = await harness.open({ realFonts: true });
  await t.page.evaluate(() => window.PersenCC.go('tools'));
  await t.page.waitForTimeout(300);
  const settingsTab = t.page.locator('[data-tl="tab"][data-id="settings"]').first();
  if (await settingsTab.count()) await settingsTab.click();
  await t.page.waitForTimeout(300);
  const input = t.page.locator('#dp-form input[name="letters"]');
  await input.waitFor({ timeout: 5000 });
  assert.match(await t.page.locator('.dp-now').innerText(), /PA-INV-48271/);
  await input.fill('spc');
  await t.page.waitForTimeout(100);
  assert.match(await t.page.locator('#dp-preview').innerText(), /SPC-INV-48271/);
  await t.page.locator('#dp-card').scrollIntoViewIfNeeded();
  await settle(t.page);
  await t.page.locator('#dp-card').screenshot({ path: shot('07-invoice-number-letters.png') });
  assert.deepEqual(await t.writes('upsert', 'site_content'), [], 'typing never saves');
  await t.close();
});

test('phone view and sign-in screen', async () => {
  const t = await harness.open({ viewport: { width: 390, height: 844 }, realFonts: true });
  await settle(t.page);
  await t.page.screenshot({ path: shot('08-dashboard-phone.png') });
  await t.page.click('.cc-more'); await t.page.waitForTimeout(250);
  await t.page.screenshot({ path: shot('09-menu-phone.png') });
  await t.close();
  const s = await harness.open({ notAdmin: true, realFonts: true, waitFor: '.owner-login' });
  await s.page.evaluate(() => document.querySelector('.owner-login .owner-flag')?.remove());
  await settle(s.page);
  await s.page.screenshot({ path: shot('10-sign-in.png') });
  await s.close();
});

test('phone measurements (header height, small buttons) written for review', async () => {
  const t = await harness.open({ viewport: { width: 390, height: 844 } });
  const m = {};
  m.header = await t.page.evaluate(() => { const h = document.querySelector('.owner-header'); const r = h.getBoundingClientRect(); return { h: r.height, kids: [...h.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().height > 30).map((e) => [e.tagName, e.className, Math.round(e.getBoundingClientRect().height), getComputedStyle(e).fontFamily]) }; });
  await t.go('all-orders'); await t.page.waitForTimeout(800);
  m.small = await t.page.$$eval('#all-orders-root .ao-card .btn', (bs) => bs.filter((b) => b.getBoundingClientRect().height < 40).map((b) => [b.textContent, b.className, b.parentElement.className, Math.round(b.getBoundingClientRect().height), getComputedStyle(b).fontFamily, getComputedStyle(b).minHeight, getComputedStyle(b).lineHeight]));
  fs.writeFileSync(shot('measure.json'), JSON.stringify(m, null, 1));
  await t.close();
});
