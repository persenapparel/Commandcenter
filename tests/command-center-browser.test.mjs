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

// The New Customer form sits in a collapsed "Add a new customer" section when customers exist.
async function openAddCustomer(t) {
  await t.page.evaluate(() => { document.querySelector('[data-form="new-contact"]').closest('details').open = true; });
}

async function selectCustomer(t, id) {
  await t.page.click(`[data-click="select-contact"][data-id="${id}"]`);
  await t.page.waitForSelector('#crm-record');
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
    assert.match(await t.mainText(), /All customers \(1\)/, 'customers did not load when only accounts failed');
    assert.ok(await t.page.$('[data-click="select-contact"][data-id="c1"]'), 'customer not listed');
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
    await openAddCustomer(t);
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
    await openAddCustomer(t);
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
    await openAddCustomer(t);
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

// ---- Customers: find, select, edit, add information, delete ----

function moreCustomers() {
  const tables = sampleData();
  tables.customer_contacts.push(
    { id: 'c2', full_name: 'Alex Kim', email: 'alex@school.example', phone: '631-555-0199', organization: 'Northport High', tags: 'school, repeat', created_at: '2026-10-01T10:00:00Z', updated_at: '2026-10-01T10:00:00Z' },
    { id: 'c3', full_name: 'Pat Doyle', email: '', phone: '', organization: '', tags: 'holiday order', created_at: '2026-09-01T10:00:00Z', updated_at: '2026-09-01T10:00:00Z' },
  );
  return tables;
}

test('the customer list can be searched by name, team, tag or phone digits', async () => {
  const t = await harness.open({ tables: moreCustomers() });
  try {
    await t.go('contacts');
    const visible = () => t.page.$$eval('[data-contact-row]:not([hidden]) [data-click="select-contact"]', (b) => b.map((x) => x.dataset.id));
    assert.deepEqual(await visible(), ['c1', 'c2', 'c3']);
    await t.page.fill('#contact-search', 'northport');
    assert.deepEqual(await visible(), ['c2']);
    await t.page.fill('#contact-search', 'HOLIDAY');
    assert.deepEqual(await visible(), ['c3']);
    await t.page.fill('#contact-search', '555 0199');
    assert.deepEqual(await visible(), ['c2'], 'phone search should ignore spaces and dashes');
    await t.page.fill('#contact-search', 'nobody-like-this');
    assert.deepEqual(await visible(), []);
    assert.equal(await t.page.isVisible('#contact-no-matches'), true);
    assert.equal(await t.page.textContent('#contact-match-count'), '0');
    // The search is kept when a customer is opened and closed again.
    await t.page.fill('#contact-search', 'kim');
    await selectCustomer(t, 'c2');
    await t.page.click('[data-click="clear-contact"]');
    assert.equal(await t.page.inputValue('#contact-search'), 'kim');
    assert.deepEqual(await visible(), ['c2']);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('selecting a customer opens their record, and edits save to that customer', async () => {
  const t = await harness.open({ tables: moreCustomers() });
  try {
    await t.go('contacts');
    assert.match(await t.mainText(), /Select a customer from the list/);
    assert.equal(await t.page.$('[data-form="contact"]'), null, 'no record should be open before selecting');
    await selectCustomer(t, 'c2');
    assert.match(await t.page.textContent('#crm-record h2'), /Alex Kim/);
    assert.equal(await t.page.getAttribute('[data-click="select-contact"][data-id="c2"]', 'aria-current'), 'true');
    assert.equal(await t.page.inputValue('#crm-record [data-form="contact"] [name="organization"]'), 'Northport High');
    assert.ok(await t.page.$('#crm-record a[href="tel:6315550199"]'), 'Call link missing');
    assert.ok(await t.page.$('#crm-record a[href="mailto:alex%40school.example"]'), 'Email link missing');

    await t.page.fill('#crm-record [data-form="contact"] [name="phone"]', '631-555-0123');
    await t.page.fill('#crm-record [data-form="contact"] [name="internal_notes"]', 'Prefers text messages');
    await t.page.click('#crm-record [data-form="contact"] button');
    await waitForToast(t, /Customer record saved/);
    const updates = await t.writes('update', 'customer_contacts');
    assert.equal(updates.length, 1);
    assert.deepEqual(updates[0].eq, [['id', 'c2']], 'saved to the wrong customer');
    assert.equal(updates[0].payload.phone, '631-555-0123');
    assert.equal(updates[0].payload.internal_notes, 'Prefers text messages');
    assert.ok(await t.page.$('#crm-record'), 'record should stay open after saving');
    assert.match(await t.page.textContent('#crm-record h2'), /Alex Kim/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('from a customer record you can log a conversation and add a follow-up', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    await selectCustomer(t, 'c1');
    assert.match(await t.page.textContent('#crm-record'), /Discussed order/, 'existing conversation not shown');
    assert.match(await t.page.textContent('#crm-record'), /Website quote requests \(1\)/);
    assert.match(await t.page.textContent('#crm-record'), /Estimates and invoices \(1\)/);

    await t.page.fill('#crm-record [data-form="new-activity"] [name="summary"]', 'Sent mockups by text');
    await t.page.click('#crm-record [data-form="new-activity"] button');
    await waitForToast(t, /timeline updated/);
    const acts = await t.writes('insert', 'customer_activities');
    assert.equal(acts.length, 1);
    assert.equal(acts[0].payload.contact_id, 'c1');
    assert.match(await t.page.textContent('#crm-record'), /Sent mockups by text/, 'new conversation not shown after saving');

    await t.page.fill('#crm-record [data-form="new-task"] [name="title"]', 'Confirm jersey sizes');
    await t.page.fill('#crm-record [data-form="new-task"] [name="due_date"]', '2026-12-20');
    await t.page.click('#crm-record [data-form="new-task"] button');
    await waitForToast(t, /Follow-up added/);
    const tasks = await t.writes('insert', 'business_tasks');
    assert.equal(tasks.length, 1);
    assert.equal(tasks[0].payload.customer_name, 'Sam Rivera');
    assert.equal(tasks[0].payload.due_date, '2026-12-20');
    assert.match(await t.page.textContent('#crm-record'), /Confirm jersey sizes/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('adding a new customer opens their record', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    await openAddCustomer(t);
    await t.page.fill('[data-form="new-contact"] [name="full_name"]', 'Jordan Lee');
    await t.page.fill('[data-form="new-contact"] [name="email"]', 'jordan@example.com');
    await t.page.click('[data-form="new-contact"] button');
    await waitForToast(t, /Customer added/);
    await t.page.waitForSelector('#crm-record');
    assert.match(await t.page.textContent('#crm-record h2'), /Jordan Lee/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('deleting a customer asks first, and Cancel keeps them', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    await selectCustomer(t, 'c1');
    t.page.dialogAnswer = false;
    await t.page.click('[data-click="delete-contact"]');
    await t.page.waitForTimeout(300);
    assert.equal(t.dialogs.length, 1);
    assert.match(t.dialogs[0], /Delete customer "Sam Rivera"\?/);
    assert.match(t.dialogs[0], /cannot be undone/);
    assert.match(t.dialogs[0], /1 logged conversation/);
    assert.equal((await t.writes('delete', 'customer_contacts')).length, 0);
    assert.ok(await t.page.$('#crm-record'));

    t.page.dialogAnswer = true;
    await t.page.click('[data-click="delete-contact"]');
    await waitForToast(t, /deleted/);
    const deletes = await t.writes('delete', 'customer_contacts');
    assert.equal(deletes.length, 1);
    assert.deepEqual(deletes[0].eq, [['id', 'c1']]);
    assert.equal(await t.page.$('#crm-record'), null, 'record should close after delete');
    assert.equal(await t.page.$('[data-click="select-contact"][data-id="c1"]'), null, 'deleted customer still listed');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('a customer with linked invoices or manual orders cannot be deleted', async () => {
  const tables = sampleData();
  tables.business_invoices[0].contact_id = 'c1';
  tables.manual_business_orders = [{ id: 'mo1', contact_id: 'c1', customer_name: 'Sam Rivera', title: 'Team banners', quantity: 3, status: 'Open' }];
  const t = await harness.open({ tables });
  try {
    await t.go('contacts');
    await selectCustomer(t, 'c1');
    await t.page.click('[data-click="delete-contact"]');
    const toast = await waitForToast(t, /Not deleted/);
    assert.match(toast, /1 linked estimate\/invoice record\(s\) and 1 manual order\(s\)/);
    assert.equal(t.dialogs.length, 0, 'should not even ask');
    assert.equal((await t.writes('delete', 'customer_contacts')).length, 0);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('if the database refuses a delete, the dashboard says so and keeps the customer', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    await selectCustomer(t, 'c1');
    // Row-level security that doesn't allow deletes returns no rows and no error.
    await t.page.evaluate(() => { window.__fake.emptyWrites.customer_contacts = true; });
    await t.page.click('[data-click="delete-contact"]');
    assert.match(await waitForToast(t, /Not deleted/), /did not allow this delete/);
    assert.ok(await t.page.$('#crm-record'), 'record should stay open');
    assert.equal(await t.page.isDisabled('[data-click="delete-contact"]'), false, 'delete button should re-enable');

    // A foreign-key block (linked records in the database) is explained too.
    await t.page.evaluate(() => { delete window.__fake.emptyWrites.customer_contacts; window.__fake.fail.customer_contacts = { message: 'violates foreign key constraint', code: '23503' }; });
    await t.page.click('[data-click="delete-contact"]');
    assert.match(await waitForToast(t, /records linked/), /nothing was removed/);
    assert.ok(await t.page.$('[data-click="select-contact"][data-id="c1"]'));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('"New estimate / invoice" starts an invoice with the customer filled in', async () => {
  const t = await harness.open();
  try {
    await t.go('contacts');
    await selectCustomer(t, 'c1');
    await t.page.click('[data-click="contact-new-invoice"]');
    await t.page.waitForSelector('[data-form="new-invoice"]');
    assert.equal(await t.page.inputValue('[data-form="new-invoice"] [data-v4-contact-select]'), 'c1');
    assert.equal(await t.page.inputValue('[data-form="new-invoice"] [name="customer_name"]'), 'Sam Rivera');
    assert.equal(await t.page.inputValue('[data-form="new-invoice"] [name="customer_email"]'), 'Sam@Example.com');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Customer Accounts "open customer" goes straight to that customer record', async () => {
  const t = await harness.open();
  try {
    await t.go('accounts');
    await t.page.click('[data-click="open-account-contact"][data-id="c1"]');
    await t.page.waitForSelector('#crm-record');
    assert.match(await t.page.textContent('#crm-record h2'), /Sam Rivera/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('the customer screen fits a phone screen with a record open', async () => {
  const t = await harness.open({ tables: moreCustomers(), viewport: { width: 390, height: 844 } });
  try {
    await t.go('contacts');
    await selectCustomer(t, 'c2');
    const overflow = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `page is ${overflow}px wider than the screen`);
    // On a phone the open record is shown above the list.
    const recordFirst = await t.page.evaluate(() => document.querySelector('#crm-record').getBoundingClientRect().top < document.querySelector('.crm-list-panel').getBoundingClientRect().top);
    assert.ok(recordFirst, 'record should appear above the list on a phone');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('an opened customer record is not hidden under the sticky header', async () => {
  for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
    const t = await harness.open({ tables: moreCustomers(), viewport });
    try {
      await t.go('contacts');
      await selectCustomer(t, 'c3');
      await t.page.waitForTimeout(700); // smooth scroll
      const pos = await t.page.evaluate(() => ({ header: document.querySelector('.owner-header').getBoundingClientRect().bottom, name: document.querySelector('#crm-record h2').getBoundingClientRect().top }));
      assert.ok(pos.name >= pos.header, `${viewport.width}px: customer name (top ${pos.name}) is under the header (bottom ${pos.header})`);
    } finally { await t.close(); }
  }
});

test('customer text is shown as text, never run as code', async () => {
  const tables = sampleData();
  const evil = '<img src=x onerror="window.__xss=1">"\'&';
  Object.assign(tables.customer_contacts[0], { full_name: evil, organization: evil, tags: evil, internal_notes: evil, phone: evil });
  tables.customer_activities[0].summary = evil;
  const t = await harness.open({ tables });
  try {
    await t.go('contacts');
    await t.page.fill('#contact-search', 'onerror');
    await selectCustomer(t, 'c1');
    await t.page.waitForTimeout(300);
    assert.equal(await t.page.evaluate(() => window.__xss), undefined, 'customer text ran as code');
    assert.equal(await t.page.$('#crm-record img, .crm-list img'), null);
    assert.equal(await t.page.inputValue('#crm-record [name="full_name"]'), evil);
    assert.match(await t.page.textContent('#crm-record h2'), /<img src=x/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// 80 mm "Print receipt" on Orders, Quotes, Invoices and Customers (owner request, Dec 9).
// window.open is replaced in the page so the receipt HTML can be read; nothing prints.
test('Print receipt builds an 80 mm receipt for orders, quotes, invoices and customers', async () => {
  const tables = sampleData();
  tables.manual_business_orders = [{ id: 'mo1', title: 'Instagram hoodie order', customer_name: 'Ana Lopez', quantity: 3, status: 'Received', due_date: '2026-12-20', internal_notes: 'Navy, size L' }];
  const t = await harness.open({ tables });
  try {
    await t.page.evaluate(() => {
      window.__receipts = [];
      window.open = () => { let html = ''; return { document: { open() {}, write(x) { html += x; }, close() { window.__receipts.push(html); } }, focus() {}, print() {} }; };
    });
    const cases = [
      ['orders', 'order', 'o1', /Holiday hoodie/],
      ['orders', 'manual-order', 'mo1', /Instagram hoodie order[\s\S]*Ana Lopez|Ana Lopez[\s\S]*Instagram hoodie order/],
      ['quotes', 'quote', 'q1', /Team jerseys[\s\S]*Sam Rivera|Sam Rivera[\s\S]*Team jerseys/],
      ['invoices', 'invoice', 'i1', /PA-2026-000000001[\s\S]*\$480\.00/],
    ];
    for (const [view, kind, id, pattern] of cases) {
      await t.go(view);
      await t.page.click(`[data-click="receipt"][data-kind="${kind}"][data-id="${id}"]`);
      const html = await t.page.evaluate(() => window.__receipts.at(-1));
      assert.match(html, /@page\{size:80mm auto;margin:0\}/, kind);
      assert.match(html, pattern, kind);
    }
    await t.go('contacts');
    await selectCustomer(t, 'c1');
    await t.page.click('[data-click="receipt"][data-kind="customer"][data-id="c1"]');
    const customer = await t.page.evaluate(() => window.__receipts.at(-1));
    assert.match(customer, /CUSTOMER[\s\S]*Sam Rivera[\s\S]*\(555\) 555-0100/);
    assert.match(customer, /PA-2026-000000001/, 'customer receipt lists their invoices');
    // Text from the database is escaped, never run as HTML.
    assert.doesNotMatch(customer, /<script>/);
    // Private notes never appear on a printed receipt.
    const all = await t.page.evaluate(() => window.__receipts.join('\n'));
    assert.doesNotMatch(all, /Navy, size L|Internal notes/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Orders and Overview point to Christmas shop orders in Store Tracker', async () => {
  for (const view of ['orders', 'overview']) {
    const t = await harness.open();
    try {
      await t.go(view);
      const btn = t.page.locator('[data-click="view"][data-id="seasonal-tracker"]', { hasText: 'Open Christmas orders' });
      assert.equal(await btn.count(), 1, view + ' has the button');
      await btn.click();
      await t.page.waitForSelector('#seasonal-tracker-root');
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  }
});

test('Store Tracker shows Christmas online orders first, newest first, with the date placed', async () => {
  const t = await harness.open();
  try {
    const order = (id, status, created_at, paid) => ({ id, status, created_at, paid, total: 4500, refunded: 0, method: 'venmo', fulfillment: 'pickup', contact_name: 'Pat', email: 'p@example.com', phone: '555', items: [] });
    const dashboard = {
      metrics: { revenue: 4500, units: 1, remaining: 10, outstanding: 0, profit: null, unallocated: 0 },
      stock: [{ name: 'Snow Hoodie', color: 'Red', size: 'M', sku: 'SH-R-M', available: 10, price: 4500, unit_cost: 1500, stock_id: '11111111-1111-4111-8111-111111111111' }],
      online: [order('aaaaaaaa-0000-4000-8000-000000000001', 'expired', '2026-12-01T05:13:20Z', 0), order('d6bc2d0a-0000-4000-8000-000000000002', 'confirmed', '2026-12-09T16:00:47Z', 4500)],
      pos: [], discounts: [],
    };
    await t.page.route('**/api/seasonal-store/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(dashboard) }));
    await t.go('seasonal-tracker');
    await t.page.waitForSelector('#christmas-online-orders h3');
    const firstSection = await t.page.$eval('#seasonal-tracker-root section.owner-section h2', (h) => h.textContent);
    assert.equal(firstSection, 'Online orders (2)');
    const titles = await t.page.$$eval('#christmas-online-orders h3', (hs) => hs.map((h) => h.textContent));
    assert.match(titles[0], /^Order D6BC2D0A · confirmed · placed Dec 9/);
    assert.match(titles[1], /^Order AAAAAAAA · expired/);
    assert.match(await t.page.textContent('#christmas-online-orders'), /1 active order\(s\) to handle/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
