// Browser tests for the Command Center dashboard (index.html + admin.js).
// Run: node --test tests/command-center-browser.test.mjs   (needs Playwright + Chromium)
// Uses a FAKE Supabase client (tests/helpers/command-center-harness.mjs). Nothing here talks to
// Supabase, Cloudflare or any other live service, and no real data is read or written.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, sampleData } from './helpers/command-center-harness.mjs';

const VIEWS = ['overview', 'intelligence', 'messages', 'contacts', 'accounts', 'quotes', 'estimates', 'orders', 'invoices', 'receipts', 'stock', 'seasonal-tracker', 'tasks', 'products', 'content', 'studio', 'seasonal', 'marketing', 'analytics'];

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function submitTwice(page, selector) {
  await page.evaluate((sel) => {
    const form = document.querySelector(sel);
    form.requestSubmit();
    form.requestSubmit();
  }, selector);
}

async function waitForToast(t, pattern) {
  await t.page.waitForFunction((src) => new RegExp(src).test(document.getElementById('owner-toast')?.textContent || ''), pattern.source, { timeout: 5000 });
  return t.toast();
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  test(`every dashboard section renders without errors at ${viewport.width}px`, async () => {
    const t = await harness.open({ viewport });
    try {
      const nav = await t.page.$$eval('.owner-nav button', (b) => b.map((x) => x.dataset.id));
      assert.deepEqual(nav, VIEWS, 'navigation sections changed; update VIEWS in this test');
      for (const view of VIEWS) {
        await t.go(view);
        const overflow = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(overflow <= 1, `${view}: page is ${overflow}px wider than the screen`);
      }
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });
}

test('one failed source shows a warning but the rest of the dashboard still loads', async () => {
  const t = await harness.open({ fail: { customer_account_directory: 'permission denied for table customer_account_directory' } });
  try {
    await t.go('accounts');
    const banner = await t.page.textContent('.owner-load-issue');
    assert.match(banner, /Customer accounts/i);
    assert.ok(await t.page.$('.owner-load-issue button[data-click="refresh"]'), 'Try again button missing');
    await t.go('contacts');
    // Customer details are shown in editable fields, so check the record count and field value.
    assert.match(await t.mainText(), /Contacts \(1\)/, 'customers did not load when only accounts failed');
    assert.ok(await t.page.$('input[value="Sam Rivera"]'), 'customer record not shown');
    assert.equal(await t.page.$('.owner-load-issue'), null, 'customers view should not warn about accounts');
    await t.go('orders');
    assert.ok(await t.page.$('[data-form="order-payment"][data-id="o1"]'), 'orders did not load when only accounts failed');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('a failed source shows "—" on the Overview instead of a misleading 0', async () => {
  const t = await harness.open({ fail: { customer_contacts: 'permission denied for table customer_contacts' } });
  try {
    await t.go('overview');
    const text = await t.mainText();
    assert.doesNotMatch(text, /\b0 customer records\b/);
    assert.ok(await t.page.$('.owner-unavailable'), 'unavailable marker missing');
    assert.match(await t.page.textContent('.owner-load-issue'), /Customer records/i);
    // Try again reloads; once the source works the warning disappears.
    await t.page.evaluate(() => { delete window.__fake.fail.customer_contacts; });
    await t.page.click('.owner-load-issue button[data-click="refresh"]');
    await t.page.waitForFunction(() => !document.querySelector('.owner-load-issue'), null, { timeout: 5000 });
    assert.equal(await t.page.$('.owner-unavailable'), null);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('saving the New Customer form twice quickly creates one record', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    await t.page.fill('[data-form="new-contact"] [name="full_name"]', 'Jordan Lee');
    await t.page.fill('[data-form="new-contact"] [name="email"]', 'jordan@example.com');
    await submitTwice(t.page, '[data-form="new-contact"]');
    await t.page.waitForTimeout(800);
    assert.equal((await t.writes('insert', 'customer_contacts')).length, 1);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('a duplicate customer email asks before creating another record', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    t.page.dialogAnswer = false;
    await t.page.fill('[data-form="new-contact"] [name="full_name"]', 'Samuel Rivera');
    await t.page.fill('[data-form="new-contact"] [name="email"]', 'SAM@example.com');
    await t.page.evaluate(() => document.querySelector('[data-form="new-contact"]').requestSubmit());
    assert.match(await waitForToast(t, /Not created/), /Not created/);
    assert.equal(t.dialogs.length, 1);
    assert.match(t.dialogs[0], /email address already exists: Sam Rivera/);
    assert.equal((await t.writes('insert', 'customer_contacts')).length, 0, 'cancelled duplicate was still saved');

    t.page.dialogAnswer = true;
    await t.page.evaluate(() => document.querySelector('[data-form="new-contact"]').requestSubmit());
    await t.page.waitForTimeout(800);
    assert.equal((await t.writes('insert', 'customer_contacts')).length, 1, 'confirmed duplicate was not saved');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('a duplicate phone number (different formatting) also asks first', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    t.page.dialogAnswer = false;
    await t.page.fill('[data-form="new-contact"] [name="full_name"]', 'S. Rivera');
    await t.page.fill('[data-form="new-contact"] [name="phone"]', '555.555.0100');
    await t.page.evaluate(() => document.querySelector('[data-form="new-contact"]').requestSubmit());
    await waitForToast(t, /Not created/);
    assert.match(t.dialogs[0] || '', /phone number already exists/);
    assert.equal((await t.writes('insert', 'customer_contacts')).length, 0);
  } finally { await t.close(); }
});

test('an order payment is refused if another payment was recorded after the page loaded', async () => {
  const t = await harness.open();
  try {
    await t.go('orders');
    const form = '[data-form="order-payment"][data-id="o1"]';
    await t.page.waitForSelector(form);
    // Someone else records $450 on another device after this page loaded ($480 order).
    await t.page.evaluate(() => { window.__fake.tables.customer_order_payments = [{ order_id: 'o1', amount: 450 }]; });
    await t.page.fill(`${form} [name="amount"]`, '100');
    await t.page.evaluate((sel) => document.querySelector(sel).requestSubmit(), form);
    assert.match(await waitForToast(t, /current outstanding balance/), /\$30\.00/);
    assert.equal((await t.writes('insert', 'customer_order_payments')).length, 0, 'overpayment was recorded');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('an order payment within the current balance is recorded once even if saved twice', async () => {
  const t = await harness.open();
  try {
    await t.go('orders');
    const form = '[data-form="order-payment"][data-id="o1"]';
    await t.page.waitForSelector(form);
    await t.page.fill(`${form} [name="amount"]`, '100');
    await submitTwice(t.page, form);
    await waitForToast(t, /Payment recorded/);
    assert.equal((await t.writes('insert', 'customer_order_payments')).length, 1);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('an invoice payment is refused if the invoice balance changed after the page loaded', async () => {
  const tables = sampleData();
  tables.invoice_agreements = [{ id: 'ag1', invoice_id: 'i1', status: 'Fully Signed', owner_signed_at: '2026-11-11T10:00:00Z', customer_signed_at: '2026-11-12T10:00:00Z', snapshot: {}, created_at: '2026-11-11T10:00:00Z', invoice_agreement_events: [] }];
  const t = await harness.open({ tables });
  try {
    await t.go('invoices');
    const form = '[data-form="new-payment"][data-id="i1"]';
    await t.page.waitForSelector(form);
    // $480 invoice, $100 paid when the page loaded; $300 more recorded elsewhere since.
    await t.page.evaluate(() => { window.__fake.tables.invoice_payments = [{ invoice_id: 'i1', amount: 100 }, { invoice_id: 'i1', amount: 300 }]; });
    await t.page.fill(`${form} [name="amount"]`, '100');
    await t.page.evaluate((sel) => document.querySelector(sel).requestSubmit(), form);
    assert.match(await waitForToast(t, /current outstanding balance/), /\$80\.00/);
    assert.equal((await t.writes('insert', 'invoice_payments')).length, 0, 'overpayment was recorded');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
