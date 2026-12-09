// Browser tests for the Command Center dashboard (index.html + admin.js).
// Run: node --test tests/command-center-browser.test.mjs   (needs Playwright + Chromium)
// Uses a FAKE Supabase client (tests/helpers/command-center-harness.mjs). Nothing here talks to
// Supabase, Cloudflare or any other live service, and no real data is read or written.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, sampleData } from './helpers/command-center-harness.mjs';

const VIEWS = ['overview', 'all-orders', 'quotes', 'estimates', 'invoices', 'receipts', 'orders', 'seasonal-tracker', 'contacts', 'messages', 'tasks', 'accounts', 'products', 'stock', 'content', 'studio', 'seasonal', 'marketing', 'analytics', 'intelligence'];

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
      const nav = await t.page.$$eval('.owner-nav button[data-id]', (b) => b.map((x) => x.dataset.id));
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

test('Phone layout: bottom bar and More menu reach every section', async () => {
  const t = await harness.open({ viewport: { width: 390, height: 844 } });
  try {
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'menu starts closed on a phone');
    for (const id of ['overview', 'all-orders', 'contacts', 'products']) assert.ok(await t.page.isVisible(`.cc-bottom button[data-id="${id}"]`), id + ' in bottom bar');
    await t.page.click('.cc-bottom button[data-id="all-orders"]');
    await t.page.waitForSelector('#all-orders-root');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'All Orders');
    await t.page.click('.cc-more');
    assert.equal(await t.page.getAttribute('.cc-more', 'aria-expanded'), 'true');
    assert.ok(await t.page.isVisible('#cc-menu button[data-id="seasonal-tracker"]'));
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'Escape closes the menu');
    await t.page.click('.cc-more'); await t.page.click('#cc-menu .cc-close');
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'X closes the menu');
    await t.page.click('.cc-more'); await t.page.click('#cc-menu button[data-id="seasonal-tracker"]');
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'choosing a screen closes the menu');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Christmas Store');
    const bar = await t.page.$eval('.cc-bottom', (b) => b.getBoundingClientRect().bottom);
    assert.ok(Math.abs(bar - 844) <= 1, 'bottom bar sits at the bottom of the screen');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Today shows tappable tiles that open each section', async () => {
  const t = await harness.open();
  try {
    const tiles = await t.page.$$eval('.cc-todo-tile', (x) => x.map((n) => n.dataset.id + ':' + n.innerText.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(tiles, ['all-orders:🧾 All Orders Christmas, website, in person Open', 'messages:✉️ Unread messages In your inbox 1', 'quotes:📝 New quote requests Waiting for a reply 1', 'tasks:✅ Open follow-ups Calls and to-dos 1', 'stock:📦 Low stock Items to reorder 1', 'invoices:💵 Draft invoices Not sent yet 0', 'contacts:👥 Customer records Saved contacts 1']);
    await t.page.click('.cc-todo-tile[data-id="tasks"]');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Follow-Ups');
    assert.equal(await t.page.getAttribute('#cc-menu button[data-id="tasks"]', 'aria-current'), 'page');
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

test('Orders and Overview point to the All Orders screen', async () => {
  for (const view of ['orders', 'overview']) {
    const t = await harness.open();
    try {
      await t.go(view);
      const btn = t.page.locator('.owner-main [data-click="view"][data-id="all-orders"]', { hasText: view === 'overview' ? 'All Orders' : 'Open All Orders' });
      assert.equal(await btn.count(), 1, view + ' has the button');
      await btn.click();
      await t.page.waitForSelector('#all-orders-root');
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

// ---------- All Orders ----------
const XMAS_ID = 'd6bc2d0a-0000-4000-8000-000000000002';
function xmasDashboard() {
  const order = (id, status, created_at, paid, extra = {}) => ({ id, status, created_at, paid, total: 4500, refunded: 0, method: 'venmo', fulfillment: 'pickup', contact_name: 'Jessica M', email: 'jess@example.com', phone: '(631) 555-0199', items: [{ name: 'Snow Hoodie', color: 'Red', size: 'M', qty: 1, unit_price: 4500 }], ...extra });
  return {
    metrics: { revenue: 0, units: 0, remaining: 10, outstanding: 4500, profit: null, unallocated: 0 }, stock: [], discounts: [],
    online: [order(XMAS_ID, 'reserved', '2026-12-09T16:00:47Z', 0), order('aaaaaaaa-0000-4000-8000-000000000001', 'expired', '2026-12-01T05:13:20Z', 0, { contact_name: 'Lee', phone: '(516) 555-0100', email: 'lee@example.com' })],
    pos: [{ id: 'bbbbbbbb-0000-4000-8000-000000000003', created_at: '2026-12-08T15:43:22Z', total: 4500, net: 4500, refund: 0, method: 'cash', returned: false }],
  };
}
async function openAllOrders(t, { dashboard = xmasDashboard(), dashStatus = 200, manual = [] } = {}) {
  const manage = [];
  await t.page.route('**/api/seasonal-store/**', (route) => {
    const req = route.request();
    if (req.url().endsWith('/manage')) { manage.push(JSON.parse(req.postData())); return route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); }
    return route.fulfill({ status: dashStatus, contentType: 'application/json', body: JSON.stringify(dashStatus === 200 ? dashboard : { error: 'Store service unavailable.' }) });
  });
  if (manual.length) await t.page.evaluate((m) => { window.__fake.tables.manual_business_orders = m; }, manual);
  await t.go('all-orders');
  await t.page.waitForSelector('#all-orders-root .ao-list');
  await t.page.waitForFunction(() => /order\(s\) to do/.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
  return manage;
}
const cardTexts = (t) => t.page.$$eval('#all-orders-root .ao-card', (cs) => cs.map((c) => c.innerText));

test('All Orders shows Christmas, website, added-by-you and in-person orders in one list, newest first', async () => {
  const t = await harness.open();
  try {
    await openAllOrders(t, { manual: [{ id: 'm1', customer_name: 'Insta Ann', title: '2 red hoodies', quantity: 2, status: 'Received', due_date: '2026-12-20', internal_notes: 'Phone: 631-555-0111\nPrice: $90.00\nPaid: No\nwants gift wrap', created_at: '2026-12-09T18:00:00Z', contact_id: null }] });
    assert.match(await t.page.textContent('#all-orders-root h2'), /All Orders \(5\)/);
    let cards = await cardTexts(t);           // "To do" view: active ones only
    assert.equal(cards.length, 3);
    assert.match(cards[0], /Insta Ann — \$90\.00/); assert.match(cards[0], /Added by you/); assert.match(cards[0], /wants gift wrap/);
    assert.match(cards[1], /Jessica M — \$45\.00/); assert.match(cards[1], /Christmas shop/); assert.match(cards[1], /Snow Hoodie Red M ×1/); assert.match(cards[1], /Not paid yet · Venmo/);
    assert.match(cards[2], /Holiday hoodie/); assert.match(cards[2], /Website/);
    await t.page.click('#all-orders-root [data-filter="all"]');
    cards = await cardTexts(t);
    assert.equal(cards.length, 5);
    assert.ok(cards.some((c) => /Walk-in customer — \$45\.00/.test(c) && /In person/.test(c)));
    assert.ok(cards.some((c) => /Lee/.test(c) && /Expired/.test(c)));
    await t.page.fill('#all-orders-root .ao-search', '5550199');
    cards = await cardTexts(t);
    assert.equal(cards.length, 1); assert.match(cards[0], /Jessica M/);
    const call = await t.page.getAttribute('#all-orders-root .ao-card a[href^="tel:"]', 'href');
    const text = await t.page.getAttribute('#all-orders-root .ao-card a[href^="sms:"]', 'href');
    assert.equal(call, 'tel:6315550199'); assert.equal(text, 'sms:6315550199');
    assert.match(await t.page.getAttribute('#all-orders-root .ao-card a[href^="mailto:"]', 'href'), /^mailto:jess@example\.com\?subject=/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: Mark paid on a Christmas order sends the same action Store Tracker uses', async () => {
  const t = await harness.open();
  try {
    const manage = await openAllOrders(t);
    const btn = t.page.locator('#all-orders-root .ao-card', { hasText: 'Jessica M' }).locator('button', { hasText: 'Mark paid (Venmo $45.00)' });
    t.page.dialogAnswer = false; await btn.click(); await t.page.waitForTimeout(200);
    assert.equal(manage.length, 0, 'Cancel in the question sends nothing');
    t.page.dialogAnswer = true; await btn.click();
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    assert.equal(manage.length, 1);
    assert.deepEqual(manage[0].change, { action: 'paid', order: XMAS_ID, method: 'venmo', cents: 4500 });
    assert.match(manage[0].request, /^[0-9a-f-]{36}$/);
    assert.ok(t.dialogs.some((d) => /Did you receive \$45\.00 by Venmo from Jessica M\?/.test(d)));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: status buttons update website and added-by-you orders', async () => {
  const t = await harness.open();
  try {
    await openAllOrders(t);
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Holiday hoodie' }).locator('button', { hasText: 'Ready' }).click();
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    const w = await t.writes('update', 'customer_orders');
    assert.equal(w.length, 1); assert.deepEqual(w[0].payload, { status: 'Ready for pickup' }); assert.deepEqual(w[0].eq, [['id', 'o1']]);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: Add an order saves phone, price and paid, and shows call/text buttons', async () => {
  const t = await harness.open();
  try {
    await openAllOrders(t);
    await t.page.click('#all-orders-root button:has-text("+ Add an order")');
    const f = '#all-orders-root .ao-form';
    await t.page.fill(f + ' [name=name]', 'Maria from Instagram');
    await t.page.fill(f + ' [name=phone]', '(631) 555-0123');
    await t.page.fill(f + ' [name=what]', 'Green crewneck size L');
    await t.page.fill(f + ' [name=qty]', '1');
    await t.page.fill(f + ' [name=price]', '40');
    await t.page.check(f + ' [name=paid]');
    await t.page.click(f + ' button[type=submit]');
    await t.page.waitForFunction(() => /Order added\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    const w = await t.writes('insert', 'manual_business_orders');
    assert.equal(w.length, 1);
    assert.equal(w[0].payload.customer_name, 'Maria from Instagram'); assert.equal(w[0].payload.title, 'Green crewneck size L');
    assert.equal(w[0].payload.status, 'Received'); assert.equal(w[0].payload.quantity, 1);
    assert.equal(w[0].payload.internal_notes, 'Phone: (631) 555-0123\nPrice: $40.00\nPaid: Yes');
    const card = t.page.locator('#all-orders-root .ao-card', { hasText: 'Maria from Instagram' });
    assert.match(await card.innerText(), /\$40\.00/); assert.match(await card.innerText(), /Paid/);
    assert.equal(await card.locator('a[href="tel:6315550123"]').count(), 1);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: if the Christmas shop cannot load, the other orders still show with a warning', async () => {
  const t = await harness.open();
  try {
    await openAllOrders(t, { dashStatus: 503 });
    assert.match(await t.page.textContent('#all-orders-root [role=status]'), /Some orders could not load: Christmas shop/);
    assert.match((await cardTexts(t)).join('\n'), /Holiday hoodie/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: customer text is shown as text, never run', async () => {
  const t = await harness.open();
  try {
    const d = xmasDashboard(); d.online[0].contact_name = '<img src=x onerror="window.__pwned=1">'; d.online[0].items[0].name = '<b>bold</b>';
    await openAllOrders(t, { dashboard: d });
    assert.equal(await t.page.evaluate(() => window.__pwned), undefined);
    assert.equal(await t.page.$$eval('#all-orders-root img, #all-orders-root b', (x) => x.length), 0);
    assert.match((await cardTexts(t)).join('\n'), /<img src=x/);
  } finally { await t.close(); }
});

test('All Orders fits a phone screen', async () => {
  const t = await harness.open();
  try {
    await t.page.setViewportSize({ width: 390, height: 844 });
    await openAllOrders(t);
    const over = await t.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(over <= 1, 'page scrolls sideways by ' + over + 'px');
    const small = await t.page.$$eval('#all-orders-root .ao-card .btn', (bs) => bs.filter((b) => b.getBoundingClientRect().height < 40).length);
    assert.equal(small, 0, 'every button is at least 40px tall');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: sales totals count only money received, by day placed', async () => {
  const t = await harness.open();
  try {
    await openAllOrders(t, { manual: [{ id: 'm1', customer_name: 'Ann', title: 'Hoodie', quantity: 1, status: 'Completed', internal_notes: 'Price: $90.00\nPaid: Yes', created_at: new Date().toISOString(), contact_id: null },
      { id: 'm2', customer_name: 'Bo', title: 'Tee', quantity: 1, status: 'Received', internal_notes: 'Price: $20.00\nPaid: No', created_at: new Date().toISOString(), contact_id: null }] });
    const tiles = await t.page.$$eval('#all-orders-root .ao-tile', (x) => x.map((n) => n.innerText.replace(/\s+/g, ' ')));
    assert.equal(tiles.length, 4);
    assert.match(tiles[0], /Today \$90\.00 1 paid order$/, 'only the paid added order is today');
    assert.match(tiles[3], /Christmas shop \(all\) \$45\.00 1 paid order$/, 'register sale counts; unpaid Christmas orders do not');
    const r = await t.page.evaluate(() => window.PersenAllOrders.salesTotals([
      { kind: 'register', created: '2026-12-09T10:00:00', received: 45 },
      { kind: 'christmas', created: '2026-12-05T10:00:00', received: 30.1 },
      { kind: 'website', created: '2026-11-30T10:00:00', received: 20 },
      { kind: 'manual', created: '2026-12-09T09:00:00', received: 0 },
      { kind: 'website', created: 'bad date', received: 5 },
    ], new Date('2026-12-09T20:00:00')));
    assert.deepEqual(r, { today: { amount: 45, count: 1 }, week: { amount: 75.1, count: 2 }, month: { amount: 75.1, count: 2 }, christmas: { amount: 75.1, count: 2 } });
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('All Orders: Edit details on a Christmas order sends only contact fields', async () => {
  const t = await harness.open();
  try {
    const d = xmasDashboard(); d.online[0].gift_message = 'Love, Mom'; d.online[0].address = '';
    d.online.push({ ...d.online[0], id: 'cccccccc-0000-4000-8000-000000000004', contact_name: 'Ship Sam', fulfillment: 'shipping', status: 'fulfilled', paid: 4500, address: '1 Main St, Huntington, NY 11743, US', shipped_at: '2026-12-08T10:00:00Z' });
    const manage = await openAllOrders(t, { dashboard: d });
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Jessica M' }).locator('button', { hasText: 'Edit details' }).click();
    const f = '#all-orders-root .ao-form';
    assert.equal(await t.page.inputValue(f + ' [name=gift]'), 'Love, Mom');
    assert.equal(await t.page.locator(f + ' [name=address]').count(), 0, 'pickup orders have no address box');
    await t.page.fill(f + ' [name=name]', 'Jessica Miller');
    await t.page.fill(f + ' [name=phone]', '(631) 555-0100');
    await t.page.fill(f + ' [name=email]', 'Jess.Miller@Example.com');
    t.page.dialogAnswer = true;
    await t.page.click(f + ' button[type=submit]');
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    assert.equal(manage.length, 1);
    assert.deepEqual(manage[0].change, { action: 'details', order: XMAS_ID, name: 'Jessica Miller', email: 'jess.miller@example.com', phone: '(631) 555-0100', gift: 'Love, Mom' });
    assert.equal(await t.page.locator(f).count(), 0, 'form closes after saving');
    await t.page.click('#all-orders-root [data-filter="all"]');
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Ship Sam' }).locator('button', { hasText: 'Edit details' }).click();
    assert.equal(await t.page.getAttribute(f + ' [name=address]', 'readonly'), '', 'shipped address is read-only');
    assert.equal(await t.page.locator('#all-orders-root .ao-card', { hasText: 'Lee' }).locator('button', { hasText: 'Edit details' }).count(), 0, 'expired orders cannot be edited');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Fix it: asks first, refuses to reload when offline, and reloads cleanly when online', async () => {
  for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
    const t = await harness.open({ viewport });
    try {
      const btn = t.page.locator('.owner-header [data-fix-it]');
      assert.ok(await btn.isVisible(), 'Fix it is in the top bar at ' + viewport.width);
      await t.page.evaluate(() => { window.__marker = 1; });
      t.page.dialogAnswer = false; await btn.click(); await t.page.waitForTimeout(300);
      assert.equal(await t.page.evaluate(() => window.__marker), 1, 'Cancel does nothing');
      // Offline: the page must stay as it is.
      await t.page.route('**/index.html?ping=*', (r) => r.abort());
      t.page.dialogAnswer = true; await btn.click();
      await t.page.waitForFunction(() => /No internet connection/.test(document.getElementById('owner-toast').textContent));
      assert.equal(await t.page.evaluate(() => window.__marker), 1, 'no reload while offline');
      assert.equal(await btn.isEnabled(), true);
      await t.page.unroute('**/index.html?ping=*');
      // Online: reloads with fresh files, then cleans the address bar and confirms.
      await Promise.all([t.page.waitForEvent('load'), btn.click()]);
      await t.page.locator('[data-click="view"][data-id="overview"]:visible').first().waitFor();
      assert.equal(await t.page.evaluate(() => window.__marker), undefined, 'page reloaded');
      assert.doesNotMatch(t.page.url(), /fixed=/);
      await t.page.waitForFunction(() => /Fixed/.test(document.getElementById('owner-toast').textContent), null, { timeout: 5000 });
      assert.ok(t.dialogs.some((d) => /orders, customers and payments are saved/.test(d)));
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  }
});

test('Christmas Store: Change price asks, then sends the price action with the price that was on screen', async () => {
  const t = await harness.open();
  try {
    const v = (id, name, color, size, price) => ({ id, name, color, size, sku: name.slice(0, 2) + '-' + color + '-' + size, available: 5, price, unit_cost: 1500 });
    const dashboard = {
      metrics: { revenue: 0, units: 0, remaining: 10, outstanding: 0, profit: null, unallocated: 0 },
      stock: [v('a0000000-0000-4000-8000-000000000001', 'Christmas Collection Hoodie', 'Red', 'S', 4500), v('a0000000-0000-4000-8000-000000000002', 'Christmas Collection Hoodie', 'Green', 'M', 4500), v('a0000000-0000-4000-8000-000000000003', 'Christmas Collection Crewneck', 'Red', 'S', 4000)],
      online: [], pos: [], discounts: [],
    };
    const manage = [];
    await t.page.route('**/api/seasonal-store/**', (route) => {
      if (route.request().url().endsWith('/manage')) { manage.push(JSON.parse(route.request().postData())); return route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); }
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(dashboard) });
    });
    await t.go('seasonal-tracker');
    const prices = t.page.locator('#seasonal-tracker-root section.owner-section', { has: t.page.locator('h2', { hasText: /^Prices$/ }) });
    await prices.waitFor();
    assert.equal(await prices.locator('button', { hasText: 'Change price' }).count(), 2, 'one row per product');
    const answers = ['39.00']; t.page.removeAllListeners('dialog');
    t.page.on('dialog', async (d) => { t.dialogs.push(d.message()); if (d.type() === 'prompt') await d.accept(answers.shift()); else await d.accept(); });
    await prices.locator('.owner-row', { hasText: 'Christmas Collection Hoodie' }).locator('button').click();
    await t.page.waitForFunction(() => true);
    await t.page.waitForTimeout(500);
    assert.equal(manage.length, 1);
    assert.deepEqual(manage[0].change, { action: 'price', variant: 'a0000000-0000-4000-8000-000000000001', cents: 3900, expected: 4500 });
    assert.ok(t.dialogs.some((d) => /Change Christmas Collection Hoodie from \$45\.00 to \$39\.00\?/.test(d)));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
