// Browser tests for the Command Center dashboard (index.html + admin.js).
// Run: node --test tests/command-center-browser.test.mjs   (needs Playwright + Chromium)
// Uses a FAKE Supabase client (tests/helpers/command-center-harness.mjs). Nothing here talks to
// Supabase, Cloudflare or any other live service, and no real data is read or written.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, sampleData } from './helpers/command-center-harness.mjs';

const VIEWS = ['overview', 'all-orders', 'quotes', 'invoices', 'estimates', 'production', 'contacts', 'messages', 'tasks', 'accounts', 'money', 'transactions', 'receipts', 'pricing', 'products', 'stock', 'site-hub', 'shop-prices', 'spirit', 'rewards', 'social', 'gallery', 'customer-messages', 'content', 'studio', 'seasonal', 'seasonal-tracker', 'marketing', 'client-payments', 'reports', 'analytics', 'intelligence', 'tools'];
const LINKED_VIEWS = ['approvals', 'orders']; // still open from links, no longer in the menu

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

async function openMore(t) { await t.page.click('.wf-more > summary'); } // older Home numbers and alerts sit under "More numbers and alerts"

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
      for (const view of [...VIEWS, ...LINKED_VIEWS]) {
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
    // Accounts now live inside Customers: the warning names them, and customers still load.
    await t.go('contacts');
    const banner = await t.page.textContent('.owner-load-issue');
    assert.match(banner, /Customer accounts/i);
    assert.ok(await t.page.$('.owner-load-issue button[data-click="refresh"]'), 'Try again button missing');
    assert.match(await t.mainText(), /All customers \(1\)/, 'customers did not load when only accounts failed');
    assert.ok(await t.page.$('[data-click="select-contact"][data-id="c1"]'), 'customer not listed');
    await t.go('orders');
    assert.ok(await t.page.$('[data-form="order-payment"][data-id="o1"]'), 'orders did not load when only accounts failed');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Phone layout: bottom bar and More menu reach every section', async () => {
  const t = await harness.open({ viewport: { width: 390, height: 844 } });
  try {
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'menu starts closed on a phone');
    for (const id of ['overview', 'all-orders', 'contacts', 'money']) assert.ok(await t.page.isVisible(`.cc-bottom button[data-id="${id}"]`), id + ' in bottom bar');
    await t.page.click('.cc-bottom button[data-id="all-orders"]');
    await t.page.waitForSelector('#all-orders-root .ao-list');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Orders');
    await t.page.click('.cc-more');
    assert.equal(await t.page.getAttribute('.cc-more', 'aria-expanded'), 'true');
    assert.equal(await t.page.isVisible('#cc-menu button[data-id="seasonal-tracker"]'), false, 'pages inside a section stay folded');
    await t.page.click('#cc-menu .cc-group-btn[data-to="site-hub"]');
    assert.ok(await t.page.isVisible('#cc-menu button[data-id="seasonal-tracker"]'), 'tapping a section shows its pages');
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'Escape closes the menu');
    await t.page.click('.cc-more'); await t.page.click('#cc-menu .cc-close');
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'X closes the menu');
    await t.page.click('.cc-more');
    if (!(await t.page.isVisible('#cc-menu button[data-id="seasonal-tracker"]'))) await t.page.click('#cc-menu .cc-group-btn[data-to="site-hub"]');
    await t.page.click('#cc-menu button[data-id="seasonal-tracker"]');
    assert.equal(await t.page.isVisible('#cc-menu'), false, 'choosing a screen closes the menu');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Christmas store');
    const bar = await t.page.$eval('.cc-bottom', (b) => b.getBoundingClientRect().bottom);
    assert.ok(Math.abs(bar - 844) <= 1, 'bottom bar sits at the bottom of the screen');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Today shows tappable tiles that open each section', async () => {
  const t = await harness.open();
  try {
    await openMore(t);
    const tiles = await t.page.$$eval('.cc-todo-tile', (x) => x.map((n) => n.dataset.id + ':' + n.innerText.replace(/\s+/g, ' ').trim()));
    assert.deepEqual(tiles, ['all-orders:🧾 All Orders Christmas, website, in person Open', 'messages:✉️ Unread messages In your inbox 1', 'quotes:📝 New quote requests Waiting for a reply 1', 'tasks:✅ Open follow-ups Calls and to-dos 1', 'stock:📦 Low stock Items to reorder 1', 'invoices:💵 Draft invoices Not sent yet 0', 'contacts:👥 Customer records Saved contacts 1']);
    await t.page.click('.cc-todo-tile[data-id="tasks"]');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Follow-ups');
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
    await t.page.fill('[data-form="new-contact"] [name="email"]', 'other@example.com');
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
    assert.match(await t.mainText(), /Tap a customer to open their page/);
    assert.equal(await t.page.$('[data-form="contact"]'), null, 'no record should be open before selecting');
    await selectCustomer(t, 'c2');
    assert.match(await t.page.textContent('#crm-record h2'), /Alex Kim/);
    assert.equal(await t.page.$('.crm-list'), null, 'the customer opens as its own page');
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
    await t.page.waitForSelector('#crm-record');
    assert.match(await t.page.textContent('#crm-record h2'), /Jordan Lee/);
    assert.equal((await t.writes('insert', 'customer_contacts')).length, 1);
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
    assert.ok(await t.page.$('#crm-record'), 'customer page stays open');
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

test('a website account with no customer record can be turned into one from Customers', async () => {
  const tables = sampleData();
  tables.customer_account_directory.push({ user_id: '33333333-3333-4333-8333-333333333333', email: 'newbie@example.com', created_at: '2026-11-05T10:00:00Z' });
  const t = await harness.open({ tables });
  try {
    await t.go('contacts');
    await t.page.click('.hub-unlinked summary');
    await t.page.click('[data-click="create-account-contact"][data-id="33333333-3333-4333-8333-333333333333"]');
    assert.equal(await t.page.inputValue('[data-form="new-contact"] [name="email"]'), 'newbie@example.com');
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
    // The customer opens as its own page; the list is not shown underneath.
    assert.equal(await t.page.$('.crm-list-panel'), null);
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
      if (view === 'overview') await t.page.click('.wf-more > summary'); // older numbers sit under "More numbers and alerts"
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
async function openAllOrders(t, { dashboard = xmasDashboard(), dashStatus = 200, manual = [], regOrders = [], regUpdates = [], details = true } = {}) {
  const manage = [];
  await t.page.route('**/api/register-orders/**', (route) => {
    const req = route.request();
    if (req.url().endsWith('/update')) { const b = JSON.parse(req.postData()); regUpdates.push(b); const o = regOrders.find((x) => x.id === b.id); Object.assign(o, b); return route.fulfill({ contentType: 'application/json', body: JSON.stringify(o) }); }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(regOrders) });
  });
  await t.page.route('**/api/seasonal-store/**', (route) => {
    const req = route.request();
    if (req.url().endsWith('/manage')) { manage.push(JSON.parse(req.postData())); return route.fulfill({ contentType: 'application/json', body: '{"ok":true}' }); }
    return route.fulfill({ status: dashStatus, contentType: 'application/json', body: JSON.stringify(dashStatus === 200 ? dashboard : { error: 'Store service unavailable.' }) });
  });
  if (manual.length) await t.page.evaluate((m) => { window.__fake.tables.manual_business_orders = m; }, manual);
  await t.page.evaluate((d) => localStorage.setItem('pa_orders_view', d ? 'details' : 'compact'), details); // every order open, all buttons showing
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
    assert.match(await t.page.textContent('#all-orders-root h2'), /^Orders \(6\)/); // 5 orders + 1 invoice waiting for signatures
    let cards = await cardTexts(t);           // "Open" view: active ones only, soonest due first
    assert.equal(cards.length, 3);
    const by = (re) => cards.find((c) => re.test(c)) || '';
    assert.match(by(/Insta Ann/), /Insta Ann — \$90\.00/); assert.match(by(/Insta Ann/), /Added by you/); assert.match(by(/Insta Ann/), /wants gift wrap/);
    assert.match(by(/Jessica M/), /Jessica M — \$45\.00/); assert.match(by(/Jessica M/), /Christmas shop/); assert.match(by(/Jessica M/), /Snow Hoodie Red M ×1/); assert.match(by(/Jessica M/), /Not paid yet · Venmo/);
    assert.match(by(/Holiday hoodie/), /Website/);
    await t.page.click('#all-orders-root [data-filter="all"]');
    const all = await cardTexts(t);
    assert.match(all[0], /Insta Ann/, 'All is newest first');
    await t.page.click('#all-orders-root [data-filter="all"]');
    cards = await cardTexts(t);
    assert.equal(cards.length, 6); // includes the invoice waiting for signatures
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

test('All Orders: register orders show the order number, pickup or ship, and the owner marks them shipped', async () => {
  const t = await harness.open();
  try {
    const regOrders = [
      { id: 'cccccccc-0000-4000-8000-000000000011', order_number: 'PA-1002', created_at: '2026-12-12T15:00:00Z', status: 'received', fulfillment: 'shipping', customer_name: 'Sam Ship', phone: '(631) 555-0142', email: 'sam@example.com', address: '12 Main St, Islip, NY 11751', shipping_cents: 895, total_cents: 4895, items: [{ name: 'Snow Hoodie', color: 'Red', size: 'M', qty: 1, unit_cents: 4000, stock_id: 'x' }, { name: 'Shipping', qty: 1, unit_cents: 895, stock_id: null }], note: '', carrier: null, tracking_number: null, customer_id: null },
      { id: 'cccccccc-0000-4000-8000-000000000012', order_number: 'PA-1001', created_at: '2026-12-12T14:00:00Z', status: 'received', fulfillment: 'pickup', customer_name: 'Pat Pickup', phone: '(631) 555-0143', email: 'pat@example.com', address: '', shipping_cents: 0, total_cents: 2000, items: [{ name: 'Tee', qty: 1, unit_cents: 2000, stock_id: 'y' }], note: '', carrier: null, tracking_number: null, customer_id: null },
    ];
    const regUpdates = [];
    await openAllOrders(t, { regOrders, regUpdates });
    await t.page.selectOption('#all-orders-root .ao-channel', 'regorder');
    let cards = await cardTexts(t);
    assert.equal(cards.length, 2);
    const sam0 = cards.find((c) => /Sam Ship/.test(c)) || '', pat0 = cards.find((c) => /Pat Pickup/.test(c)) || '';
    assert.match(sam0, /Sam Ship — \$48\.95/); assert.match(sam0, /PA-1002 · Snow Hoodie Red M ×1/); assert.doesNotMatch(sam0, /Shipping ×1/);
    assert.match(sam0, /Ship to 12 Main St, Islip, NY 11751 \(\$8\.95 paid\)/); assert.match(sam0, /Register order/);
    assert.match(pat0, /Pickup/);
    // Register orders are already counted as in-person sales, so they add nothing to the sales totals.
    const sam = t.page.locator('#all-orders-root .ao-card', { hasText: 'Sam Ship' });
    await sam.locator('button', { hasText: 'Shipped + tracking' }).click();
    await sam.locator('.ao-ship-form select').selectOption('UPS');
    await sam.locator('.ao-ship-form input').fill('1Z999AA10123456784');
    await sam.locator('.ao-ship-form button', { hasText: 'Save as shipped' }).click();
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    assert.deepEqual(regUpdates, [{ id: 'cccccccc-0000-4000-8000-000000000011', status: 'shipped', carrier: 'UPS', tracking_number: '1Z999AA10123456784' }]);
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Pat Pickup' }).locator('button', { hasText: 'Picked up' }).click();
    await t.page.waitForFunction(() => /Saved\./.test(document.querySelector('#all-orders-root [role=status]')?.textContent || ''));
    await t.page.click('#all-orders-root [data-filter="all"]'); // finished orders leave the Open tab
    assert.deepEqual(regUpdates[1], { id: 'cccccccc-0000-4000-8000-000000000012', status: 'picked_up' });
    cards = await cardTexts(t);
    assert.ok(cards.some((c) => /Sam Ship/.test(c) && /Shipped/.test(c) && /Tracking: UPS 1Z999AA10123456784/.test(c)));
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
    await t.page.locator('#all-orders-root .ao-card', { hasText: 'Holiday hoodie' }).locator('.ao-status button', { hasText: 'Ready' }).click();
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
    await t.page.click('#all-orders-root button:has-text("+ Create order")');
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
    await t.page.click('#all-orders-root .ao-sales-box > summary');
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

// ===== Features brought over from the v6 branch (follow-ups, invoice numbers, rewards, tools, pay links, deposits, printer) =====
function followupTables() {
  const d = sampleData();
  const day = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
  d.business_tasks = [
    { id: 't1', title: 'Call Sam', status: 'Open', priority: 'High', due_date: day(0), created_at: new Date().toISOString() },
    { id: 't2', title: 'Send mockup to Lee', customer_name: 'Lee Park', status: 'Open', priority: 'Normal', due_date: day(-2), created_at: new Date().toISOString() },
    { id: 't3', title: 'Order blanks', status: 'Open', priority: 'Normal', due_date: day(5), created_at: new Date().toISOString() },
    { id: 't4', title: 'Old task', status: 'Done', priority: 'Normal', due_date: day(-9), created_at: new Date().toISOString() },
  ];
  const old = new Date(Date.now() - 6 * 86400000).toISOString();
  d.business_invoices = [...d.business_invoices, { id: 'e9', invoice_number: 'PA-2026-0042', document_type: 'Estimate', status: 'Sent', total: 300, customer_name: 'Rocky Point Fishing Club', line_items: [], created_at: old, updated_at: old }];
  return { d, day };
}

async function convertEstimate(t) {
  await t.go('estimates');
  await t.page.click('[data-click="convert-estimate"][data-id="e1"]');
  await waitForToast(t, /invoice/i);
  return (await t.writes('insert', 'business_invoices'))[0]?.payload?.invoice_number;
}

function estimateTables() {
  const d = sampleData();
  d.business_invoices = [...d.business_invoices, { id: 'e1', invoice_number: 'PA-2026-000000009', document_type: 'Estimate', status: 'Sent', total: 120, subtotal: 120, customer_name: 'Sam Rivera', line_items: [{ description: 'Tee', quantity: 4, unit_price: 30 }], created_at: new Date().toISOString() }];
  return d;
}

function rewardsTables(tags) {
  const d = sampleData();
  const today = new Date().toISOString().slice(0, 10);
  d.customer_contacts[0].tags = tags;
  d.invoice_payments = [
    { id: 'pay1', invoice_id: 'i1', amount: 100, received_on: today, method: 'Cash' },
    { id: 'pay2', invoice_id: 'i1', amount: 80, received_on: today, method: 'Venmo' },
    { id: 'pay3', invoice_id: 'i1', amount: 500, received_on: '2025-01-15', method: 'Cash' },
  ];
  d.customer_order_payments = [{ id: 'op1', order_id: 'o1', amount: 400, received_on: today, method: 'Cash' }];
  return d;
}

test('overview shows overdue and today follow-ups, and the tab title counts them', async () => {
  const { d } = followupTables();
  const t = await harness.open({ tables: d });
  try {
    const panel = await t.page.textContent('.fu-panel');
    assert.match(panel, /2 due today or overdue/);
    assert.match(panel, /Send mockup to Lee/);
    assert.match(panel, /2 days overdue/);
    assert.match(panel, /Call Sam/);
    assert.doesNotMatch(panel, /Order blanks|Old task/);
    assert.match(panel, /Rocky Point Fishing Club/, 'sent estimate with no reply should be suggested');
    assert.match(await t.page.title(), /^\(2\) /);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Done and Snooze update only that follow-up', async () => {
  const { d, day } = followupTables();
  const t = await harness.open({ tables: d });
  try {
    await openMore(t);
    await t.page.click('.fu-panel [data-click="task-done"][data-id="t2"]');
    await waitForToast(t, /marked done/);
    let u = await t.writes('update', 'business_tasks');
    assert.equal(u.length, 1);
    assert.deepEqual(u[0].eq, [['id', 't2']]);
    assert.equal(u[0].payload.status, 'Done');
    await t.page.click('.fu-panel [data-click="task-snooze"][data-id="t1"][data-days="3"]');
    await waitForToast(t, /Snoozed/);
    u = await t.writes('update', 'business_tasks');
    assert.equal(u.length, 2);
    assert.deepEqual(u[1].eq, [['id', 't1']]);
    assert.equal(u[1].payload.due_date, day(3));
    assert.equal(u[1].payload.status, undefined, 'snooze must not change status');
  } finally { await t.close(); }
});

test('suggested follow-up adds one task for today, once', async () => {
  const { d, day } = followupTables();
  const t = await harness.open({ tables: d });
  try {
    await openMore(t);
    await t.page.click('.fu-panel [data-click="suggest-followup"][data-id="e9"]');
    await waitForToast(t, /Follow-up added/);
    const ins = await t.writes('insert', 'business_tasks');
    assert.equal(ins.length, 1);
    assert.equal(ins[0].payload.customer_name, 'Rocky Point Fishing Club');
    assert.equal(ins[0].payload.due_date, day(0));
    assert.match(ins[0].payload.title, /PA-2026-0042/);
  } finally { await t.close(); }
});

test('Follow-Ups page groups by overdue, today, this week; edit forms still available', async () => {
  const { d } = followupTables();
  const t = await harness.open({ tables: d });
  try {
    await t.go('tasks');
    const heads = await t.page.$$eval('.fu-head', (h) => h.map((x) => x.textContent));
    assert.deepEqual(heads.slice(0, 3), ['Overdue (1)', 'Today (1)', 'This week (1)']);
    assert.ok(heads.some((h) => /estimates waiting/.test(h)));
    assert.equal(await t.page.$$eval('[data-form="task"]', (f) => f.length), 4, 'every task keeps its edit form');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('no follow-up panel noise when the tasks source fails', async () => {
  const t = await harness.open({ fail: { business_tasks: 'permission denied for table business_tasks' } });
  try {
    assert.equal(await t.page.$('.fu-panel'), null);
    assert.doesNotMatch(await t.page.title(), /^\(\d+\)/);
  } finally { await t.close(); }
});

test('new invoice numbers are short random PA-INV-12345, never one already used (old numbers stay)', async () => {
  const t = await harness.open({ tables: estimateTables() });
  try {
    const n = await convertEstimate(t);
    assert.match(n, /^PA-INV-\d{5}$/);
    assert.equal((await t.writes('rpc', 'next_invoice_number')).length, 0, 'no longer counts up');
  } finally { await t.close(); }
});

test('a new estimate gets PA-EST-12345; a random number already in use is skipped', async () => {
  const d = estimateTables(); d.business_invoices = [...d.business_invoices, { id: 'x1', invoice_number: 'PA-INV-10000', document_type: 'Invoice', status: 'Draft', total: 1, customer_name: 'Old', line_items: [], created_at: '2026-12-01T10:00:00Z' }];
  const t = await harness.open({ tables: d });
  try {
    await t.page.evaluate(() => { let k = 0; crypto.getRandomValues = (arr) => { arr[0] = [0, 0, 7][Math.min(k++, 2)]; return arr; }; });
    assert.equal(await convertEstimate(t), 'PA-INV-10007', 'PA-INV-10000 is taken, so it picks again');
  } finally { await t.close(); }
});

test('rewards members get a tier from this season\'s invoice payments only', async () => {
  const t = await harness.open({ tables: rewardsTables('team, rewards') });
  try {
    await t.go('contacts');
    assert.match(await t.page.textContent('.loy-summary'), /1 member/);
    assert.match(await t.page.textContent('[data-click="select-contact"][data-id="c1"]'), /Silver/);
    await selectCustomer(t, 'c1');
    const card = await t.page.textContent('#crm-record .loy-card');
    assert.match(card, /Silver member/);
    assert.match(card, /\$180 paid on invoices this season/, 'old-season and web order payments must not count');
    assert.match(card, /\$120 more to reach Gold/);
    assert.match(card, /\$10 off one invoice/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('customers who have not signed up show no tier, and Sign up adds the rewards tag', async () => {
  const t = await harness.open({ tables: rewardsTables('team') });
  try {
    await t.go('contacts');
    assert.doesNotMatch(await t.page.textContent('[data-click="select-contact"][data-id="c1"]'), /Silver|Rewards/);
    await selectCustomer(t, 'c1');
    assert.match(await t.page.textContent('#crm-record .loy-card'), /Not signed up.*would be Silver/s);
    await t.page.click('[data-click="rewards-enroll"][data-on="1"]');
    await waitForToast(t, /Rewards member/);
    const u = await t.writes('update', 'customer_contacts');
    assert.equal(u.length, 1);
    assert.deepEqual(u[0].eq, [['id', 'c1']]);
    assert.equal(u[0].payload.tags, 'team, rewards');
    assert.match(await t.page.textContent('#crm-record .loy-card'), /Silver member/);
  } finally { await t.close(); }
});

test('Today shows key numbers and needs-attention items that open the right page', async () => {
  const t = await harness.open();
  try {
    await openMore(t);
    const kpis = await t.page.$$eval('.cc-kpi span', (s) => s.map((x) => x.textContent));
    assert.deepEqual(kpis, ['Collected this month', 'Owed to you', 'Open quotes', 'Orders in progress', 'Customers']);
    assert.match(await t.page.textContent('.cc-kpi[data-id="invoices"] strong'), /\$380\.00/, 'balance = 480 total - 100 paid');
    assert.match(await t.page.textContent('.cc-attention'), /Invoice overdue/);
    await t.page.click('.cc-att[data-id="invoices"]');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Invoices');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});




test('Marketing opens on the Growth Plan with moments, checklist and lists', async () => {
  const t = await harness.open();
  try {
    await t.go('marketing');
    await t.page.waitForSelector('.mkt-score');
    assert.match(await t.page.textContent('.mkt-score'), /Marketing health: \d of 4/);
    assert.ok(await t.page.$('.mkt-moment'), 'no selling moments listed');
    await t.page.click('.mkt-moment [data-mkt="moment-kit"]');
    assert.match(await t.page.textContent('.mkt-moment .mkt-kit'), /#PersenApparel/);
    await t.page.click('.mkt-moment [data-mkt="moment-task"]');
    await waitForToast(t, /Reminder added/);
    const ins = await t.writes('insert', 'business_tasks');
    assert.equal(ins.length, 1);
    assert.match(ins[0].payload.title, /^Marketing: /);
    await t.page.click('.mkt-moment [data-mkt="moment-email"]');
    await t.page.waitForSelector('#mkt-campaign-form');
    assert.ok(await t.page.$('#mkt-kit-panel'), 'builder shows the social & text kit');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Who to Reach lists people with personal email links, escaped', async () => {
  const d = sampleData();
  d.quote_requests[0].name = '<b>Sam</b> Rivera';
  d.quote_requests[0].created_at = '2026-01-01T10:00:00Z';
  const t = await harness.open({ tables: d });
  try {
    await t.go('marketing');
    await t.page.waitForSelector('.mkt-score');
    await t.page.click('[data-mkt="seg-open"][data-key="quotes"]');
    await t.page.waitForSelector('#seg-quotes .mkt-person');
    assert.equal(await t.page.$('#seg-quotes .mkt-person b'), null, 'names must be text');
    const href = await t.page.getAttribute('#seg-quotes .mkt-person a[href^="mailto:"]', 'href');
    assert.match(href, /^mailto:sam%40example\.com\?subject=/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Invoices: list first with money summary and status filters; + New opens the form', async () => {
  const d = sampleData();
  d.business_invoices.push({ id: 'i3', invoice_number: 'PA-2026-0003', document_type: 'Invoice', status: 'Draft', total: 90, customer_name: 'Lee Park', line_items: [], created_at: new Date().toISOString() });
  const t = await harness.open({ tables: d });
  try {
    await t.go('invoices');
    assert.match(await t.page.textContent('.cc-sum'), /Owed to you\s*\$380\.00/);
    assert.equal(await t.page.$eval('#cc-new-doc', (x) => x.open), false, 'form starts collapsed when documents exist');
    await t.page.click('[data-click="doc-filter"][data-id="draft"]');
    let text = await t.mainText();
    assert.match(text, /PA-2026-0003/);
    assert.doesNotMatch(text, /PA-2026-000000001 —/);
    await t.page.click('[data-click="doc-filter"][data-id="overdue"]');
    text = await t.mainText();
    assert.match(text, /PA-2026-000000001/);
    await t.page.click('[data-click="open-create"][data-id="cc-new-doc"]');
    assert.equal(await t.page.$eval('#cc-new-doc', (x) => x.open), true);
    assert.ok(await t.page.isVisible('[data-form="new-invoice"] [name="customer_name"]'));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Follow-Ups, Orders and Apparel show the list before a collapsed add form', async () => {
  const t = await harness.open();
  try {
    for (const [view, id] of [['tasks', 'cc-new-task'], ['products', 'cc-new-product']]) {
      await t.go(view);
      assert.equal(await t.page.$eval('#' + id, (x) => x.open), false, view + ' form should be collapsed');
    }
    await t.go('orders');
    assert.equal(await t.page.$eval('#cc-new-manual', (x) => x.open), true, 'opens when there are no manual orders yet');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Tools: shipping and pricing results flow into a new invoice', async () => {
  const t = await harness.open();
  try {
    await t.go('tools');
    await t.page.fill('#tl-ship [name="q_hoodie"]', '2');
    await t.page.selectOption('#tl-ship [name="region"]', 'ne');
    assert.match(await t.page.textContent('#tl-ship-out .tl-opt.best'), /Ground Advantage.*\$\d/s);
    const price = await t.page.getAttribute('#tl-ship-out .tl-opt.best [data-tl="use-shipping"]', 'data-price');
    await t.page.click('#tl-ship-out .tl-opt.best [data-tl="use-shipping"]');
    await t.page.waitForSelector('[data-form="new-invoice"]');
    assert.equal(await t.page.inputValue('[data-form="new-invoice"] [name="shipping"]'), Number(price).toFixed(2));
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="pricing"]');
    await t.page.fill('#tl-price [name="qty"]', '12');
    const each = (await t.page.textContent('#tl-price-out .tl-sum div:first-child strong')).replace('$', '');
    await t.page.click('[data-tl="use-price"]');
    await t.page.waitForSelector('[data-form="new-invoice"]');
    assert.equal(await t.page.inputValue('[data-form="new-invoice"] .v56-line-row [name="item_qty"]'), '12');
    assert.equal(await t.page.inputValue('[data-form="new-invoice"] .v56-line-row [name="item_price"]'), each);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Request payment from an invoice opens a ready message with every way to pay', async () => {
  const t = await harness.open();
  try {
    await t.go('invoices');
    await t.page.evaluate(() => document.querySelectorAll('.pd-more').forEach((d) => { d.open = true; })); // older buttons live under More options
    await t.page.click('[data-click="pay-request"][data-id="i1"]');
    await t.page.waitForSelector('#pay-i1 .tl-pre');
    const msgText = await t.page.textContent('#pay-i1 .tl-pre');
    assert.match(msgText, /\$380\.00 due/);
    assert.match(msgText, /Venmo: @persenapparel/);
    const href = await t.page.getAttribute('#pay-i1 a[href^="mailto:"]', 'href');
    assert.match(href, /^mailto:sam%40example\.com\?subject=Payment%20for%20invoice/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Booth sign-up adds a Rewards customer and records the email answer', async () => {
  const t = await harness.open();
  try {
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="signup"]');
    await t.page.fill('#tl-signup [name="name"]', 'Jordan Fox');
    await t.page.fill('#tl-signup [name="email"]', 'jordan@example.com');
    await t.page.fill('#tl-signup [name="where"]', 'Rocky Point PTA Holiday Boutique');
    await t.page.check('#tl-signup [name="emails"]');
    await t.page.click('#tl-signup button[type="submit"]');
    await waitForToast(t, /added to Persen Rewards/);
    const ins = await t.writes('insert', 'customer_contacts');
    assert.equal(ins.length, 1);
    assert.equal(ins[0].payload.tags, 'rewards');
    assert.match(ins[0].payload.internal_notes, /Rocky Point PTA Holiday Boutique.*Said YES to promotional emails/);
    // An existing customer is updated, not duplicated.
    await t.page.fill('#tl-signup [name="name"]', 'Sam Rivera');
    await t.page.fill('#tl-signup [name="email"]', 'sam@example.com');
    await t.page.click('#tl-signup button[type="submit"]');
    await waitForToast(t, /already a customer/);
    const up = await t.writes('update', 'customer_contacts');
    assert.equal(up.length, 1);
    assert.deepEqual(up[0].eq, [['id', 'c1']]);
    assert.equal(up[0].payload.tags, 'team, rewards');
    assert.equal((await t.writes('insert', 'customer_contacts')).length, 1);
  } finally { await t.close(); }
});

test('Tool settings save on this device and change the numbers', async () => {
  const t = await harness.open();
  try {
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="settings"]');
    await t.page.fill('#tl-settings [name="localDelivery"]', '8');
    await t.page.fill('#tl-settings [name="venmo"]', '@persen-test');
    await t.page.click('#tl-settings button[type="submit"]');
    await waitForToast(t, /settings saved/i);
    await t.page.click('[data-tl="tab"][data-id="shipping"]');
    assert.match(await t.page.textContent('#tl-ship-out'), /Local delivery \(Long Island\)[\s\S]*\$8\.00/);
    await t.page.click('[data-tl="tab"][data-id="payments"]');
    await t.page.click('[data-tl="pay-open"]');
    assert.match(await t.page.textContent('.tl-pre'), /Venmo: @persen-test/);
  } finally { await t.close(); }
});

test('Production board moves a custom order to the next stage', async () => {
  const d = sampleData();
  d.manual_business_orders = [{ id: 'm1', title: 'Team hoodies', customer_name: 'Coach Dana', quantity: 24, status: 'Awaiting proof', created_at: new Date().toISOString() }];
  const t = await harness.open({ tables: d });
  try {
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="board"]');
    await t.page.click('[data-tl="pb-move"][data-id="m1"][data-dir="1"]');
    await waitForToast(t, /Moved to Approved/);
    const u = await t.writes('update', 'manual_business_orders');
    assert.equal(u.length, 1);
    assert.deepEqual(u[0].eq, [['id', 'm1']]);
    assert.equal(u[0].payload.status, 'Approved');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Blank order builder and event planner render and keep working', async () => {
  const d = sampleData();
  d.business_invoices[0].created_at = new Date().toISOString();
  d.business_invoices[0].line_items = [{ name: 'Gildan 18500 hoodie', description: 'Forest green', size: 'M', quantity: 8, unit_price: 40 }];
  const t = await harness.open({ tables: d });
  try {
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="blanks"]');
    assert.match(await t.page.textContent('.tl-card h2'), /8 blanks to order/);
    await t.page.uncheck('[data-tl-blank="i1"]');
    assert.match(await t.page.textContent('.tl-card h2'), /Nothing to order/);
    await t.page.click('[data-tl="tab"][data-id="events"]');
    await t.page.click('[data-tl="ev-new"]');
    await t.page.fill('#ev-form [name="boothFee"]', '60');
    await t.page.fill('#ev-form [name="p_price_0"]', '45');
    await t.page.fill('#ev-form [name="p_cost_0"]', '22');
    await t.page.fill('#ev-form [name="p_expected_0"]', '20');
    await t.page.waitForTimeout(800);
    assert.match(await t.page.textContent('#ev-form'), /Break-even\s*3 pcs/);
    assert.equal(await t.page.inputValue('#ev-form [name="p_expected_0"]'), '20', 'typing survives the redraw');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Checkout view opens a customer-style order page; links copy when switched on', async () => {
  const t = await harness.open();
  try {
    await t.go('invoices');
    await t.page.evaluate(() => document.querySelectorAll('.pd-more').forEach((d) => { d.open = true; })); // older buttons live under More options
    const [popup] = await Promise.all([t.page.context().waitForEvent('page'), t.page.click('[data-click="checkout-view"][data-id="i1"]')]);
    await popup.waitForLoadState();
    const text = await popup.textContent('body');
    assert.match(text, /Order PA-2026-000000001/);
    assert.match(text, /Balance due\$380\.00/);
    assert.match(text, /Venmo/);
    await popup.close();
    await t.page.evaluate(() => { navigator.clipboard.writeText = async (x) => { window.__copied = x; }; });
    await t.page.click('[data-click="checkout-link"][data-id="i1"]');
    await waitForToast(t, /Checkout link copied/);
    const ins = await t.writes('insert', 'invoice_checkout_links');
    assert.equal(ins.length, 1);
    assert.equal(ins[0].payload.invoice_id, 'i1');
    assert.match(ins[0].payload.token, /^[a-f0-9]{48}$/);
    assert.match(await t.page.evaluate(() => window.__copied), /\/checkout\.html#t=[a-f0-9]{48}$/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Checkout link explains itself when links are not set up; paid claims show up', async () => {
  const off = await harness.open({ fail: { invoice_checkout_links: { message: 'relation does not exist', code: '42P01' } } });
  try {
    await off.go('invoices');
    await off.page.evaluate(() => document.querySelectorAll('.pd-more').forEach((d) => { d.open = true; })); // older buttons live under More options
    await off.page.click('[data-click="checkout-link"][data-id="i1"]');
    await waitForToast(off, /not switched on yet/);
    assert.equal(await off.page.$('.owner-load-issue'), null, 'a missing links table is not an error banner');
  } finally { await off.close(); }
  const d = sampleData();
  d.invoice_checkout_links = [{ token: 'a'.repeat(48), invoice_id: 'i1', created_at: new Date().toISOString(), expires_at: new Date(Date.now() + 86400000).toISOString(), claimed_method: 'venmo', claimed_at: new Date().toISOString() }];
  const t = await harness.open({ tables: d });
  try {
    assert.match(await t.page.textContent('.cc-attention'), /Customer says they paid/);
    await t.go('invoices');
    await t.page.evaluate(() => document.querySelectorAll('.pd-more').forEach((d) => { d.open = true; })); // older buttons live under More options
    assert.match(await t.page.textContent('.cc-claim'), /paid with Venmo/);
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="payments"]');
    await t.page.click('[data-tl="pay-open"]');
    assert.match(await t.page.textContent('.tl-pre'), /View your order and pay here: .*checkout\.html#t=a{48}/);
  } finally { await t.close(); }
});

test('Public checkout page loads an order by link and records "I paid with Venmo"', async () => {
  const t = await harness.open();
  try {
    const calls = [];
    await t.page.route('**/rest/v1/rpc/**', async (route) => {
      const name = route.request().url().split('/rpc/')[1];
      calls.push({ name, body: route.request().postDataJSON() });
      if (name === 'checkout_invoice') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ invoice_number: 'PA-2026-0102', document_type: 'Invoice', status: 'Sent', customer_name: 'Dana Lee', line_items: [{ name: 'Team hoodie', size: 'M', quantity: 4, unit_price: 40 }], subtotal: 160, shipping: 0, tax_amount: 0, total: 160, paid: 0 }) });
      return route.fulfill({ contentType: 'application/json', body: 'true' });
    });
    const token = 'b'.repeat(48);
    await t.page.goto(new URL('/checkout.html#t=' + token, t.page.url()).href);
    await t.page.waitForSelector('.co');
    assert.match(await t.page.textContent('.co'), /Order PA-2026-0102[\s\S]*\$160\.00/);
    await t.page.click('[data-claim="venmo"]');
    await t.page.waitForFunction(() => /Thanks!/.test(document.getElementById('claim-msg')?.textContent || ''));
    assert.deepEqual(calls.find((c) => c.name === 'checkout_mark_sent').body, { p_token: token, p_method: 'venmo' });
    await t.page.goto(new URL('/checkout.html#t=short', t.page.url()).href);
    await t.page.waitForSelector('.co-msg');
    assert.match(await t.page.textContent('.co-msg'), /Link not complete/);
  } finally { await t.close(); }
});

test('New invoice with a 50% deposit writes the deposit line; cards and checkout show it', async () => {
  const t = await harness.open();
  try {
    await t.go('invoices');
    await t.page.click('[data-click="open-create"][data-id="cc-new-doc"]');
    const f = '[data-form="new-invoice"]';
    await t.page.selectOption(`${f} [name="document_type"]`, 'Invoice');
    await t.page.fill(`${f} [name="customer_name"]`, 'Dana Lee');
    await t.page.fill(`${f} .v56-line-row [name="item_name"]`, 'Team hoodie');
    await t.page.fill(`${f} .v56-line-row [name="item_qty"]`, '10');
    await t.page.fill(`${f} .v56-line-row [name="item_price"]`, '40');
    assert.equal(await t.page.inputValue(`${f} [name="deposit_pct"]`), '50', 'defaults to 50%');
    await t.page.click(`${f} button.primary`);
    await waitForToast(t, /Document created/);
    const ins = await t.writes('insert', 'business_invoices');
    assert.match(ins[0].payload.public_notes, /^Deposit: 50% \(\$200\.00\) due before production starts\./);
  } finally { await t.close(); }
  const d = sampleData();
  d.business_invoices[0].public_notes = 'Deposit: 50% ($240.00) due before production starts.';
  const t2 = await harness.open({ tables: d });
  try {
    assert.match(await t2.page.textContent('.cc-attention'), /Deposit not paid yet/);
    await t2.go('invoices');
    await t2.page.evaluate(() => document.querySelectorAll('.pd-more').forEach((d) => { d.open = true; })); // older buttons live under More options
    assert.match(await t2.page.textContent('.cc-dep'), /50% deposit: \$140\.00 still due/);
    const [popup] = await Promise.all([t2.page.context().waitForEvent('page'), t2.page.click('[data-click="checkout-view"][data-id="i1"]')]);
    await popup.waitForLoadState();
    assert.match(await popup.textContent('.pay'), /Pay your 50% deposit to start\$140\.00/);
    await popup.close();
    await t2.page.selectOption('[data-form="invoice-deposit"][data-id="i1"] [name="deposit_pct"]', '25');
    await t2.page.click('[data-form="invoice-deposit"][data-id="i1"] button');
    await waitForToast(t2, /Deposit saved: 25%/);
    const up = await t2.writes('update', 'business_invoices');
    assert.equal(up.at(-1).payload.public_notes, 'Deposit: 25% ($120.00) due before production starts.');
    assert.deepEqual(t2.errors, []);
  } finally { await t2.close(); }
});

test('Ticket prints here on a computer; on "send to station" it queues a job', async () => {
  const t = await harness.open();
  try {
    await t.go('invoices');
    await t.page.evaluate(() => document.querySelectorAll('.pd-more').forEach((d) => { d.open = true; })); // older buttons live under More options
    await t.page.click('[data-click="thermal"][data-kind="ticket"][data-id="i1"]');
    await t.page.waitForFunction(() => [...document.querySelectorAll('iframe[srcdoc]')].some((f) => /ORDER TICKET/.test(f.srcdoc)));
    assert.equal((await t.writes('insert', 'cc_print_jobs')).length, 0);
    await t.page.evaluate(() => localStorage.setItem('persen_print_v1', JSON.stringify({ route: 'station', station: false })));
    await t.page.click('[data-click="thermal"][data-kind="production"][data-id="i1"]');
    await waitForToast(t, /Sent to the print station/);
    const jobs = await t.writes('insert', 'cc_print_jobs');
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].payload.kind, 'production');
    assert.match(jobs[0].payload.html, /PRODUCTION TICKET/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Print station claims a queued job once and marks it printed', async () => {
  const d = sampleData();
  d.cc_print_jobs = [{ id: 'j1', title: 'Ticket PA-1', html: '<!doctype html><p>ORDER TICKET</p>', status: 'queued', created_at: new Date().toISOString() }];
  const t = await harness.open({ tables: d });
  try {
    await t.page.evaluate(() => localStorage.setItem('persen_print_v1', JSON.stringify({ route: 'here', station: true, name: 'Laptop' })));
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'cc_print_jobs' && c.payload.status === 'printed'), null, { timeout: 15000 });
    const ups = await t.writes('update', 'cc_print_jobs');
    assert.equal(ups[0].payload.status, 'printing');
    assert.deepEqual(ups[0].eq, [['id', 'j1'], ['status', 'queued']], 'claim only if still queued');
    assert.equal(ups.at(-1).payload.status, 'printed');
  } finally { await t.close(); }
});

test('Without the print-station table, nothing breaks and prints happen here', async () => {
  const t = await harness.open({ fail: { cc_print_jobs: { message: 'relation does not exist', code: '42P01' } } });
  try {
    await openMore(t);
    await t.page.click('[data-click="print-daily"]');
    await t.page.waitForFunction(() => [...document.querySelectorAll('iframe[srcdoc]')].some((f) => /TODAY/.test(f.srcdoc)));
    assert.equal(await t.page.$('.owner-load-issue'), null);
    await t.go('tools');
    await t.page.click('[data-tl="tab"][data-id="printing"]');
    assert.match(await t.page.textContent('.tl-card'), /not switched on yet/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Pricing (owner request, Dec 10) ----
async function openPricing(t) { await t.go('pricing'); await t.page.waitForSelector('#pr-root .pr-tabs'); }
test('Pricing: quote a job shows price, cost and profit, and makes a draft invoice with the cost kept private', async () => {
  const t = await harness.open();
  try {
    await openPricing(t);
    await t.page.selectOption('#pr-quote [name=garment]', 'tee');
    await t.page.fill('#pr-quote [name=size_M]', '10');
    await t.page.fill('#pr-quote [name=size_XXL]', '2');
    await t.page.waitForSelector('#pr-quote-out .pr-sum');
    const out = await t.page.textContent('#pr-quote-out');
    assert.match(out, /Charge each/); assert.match(out, /Your profit/); assert.match(out, /2XL/);
    await t.page.fill('#pr-make [name=name]', 'Rocky Point Club');
    await t.page.click('[data-pr="make"][data-doc="Invoice"]');
    await waitForToast(t, /created as a draft/);
    const ins = (await t.writes('insert', 'business_invoices'))[0]?.payload;
    assert.equal(ins.document_type, 'Invoice'); assert.equal(ins.status, 'Draft'); assert.equal(ins.customer_name, 'Rocky Point Club');
    assert.deepEqual(ins.line_items.map((x) => [x.size, x.quantity]), [['M', 10], ['XXL', 2]]);
    assert.ok(ins.line_items.every((x) => !JSON.stringify(x).includes('cost')), 'cost leaked onto the invoice');
    const saved = (await t.writes('upsert', 'cc_pricing')).map((c) => c.payload);
    const jc = saved.find((x) => x.key === 'job_costs');
    assert.ok(jc && Object.values(jc.value)[0] > 0, 'job cost not saved');
    await t.page.waitForSelector('.cc-page-head h1:has-text("Invoices")');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Pricing: in-person discount shows the standard price, takes it off, and the invoice total equals the normal price', async () => {
  const t = await harness.open();
  try {
    await openPricing(t);
    await t.page.selectOption('#pr-quote [name=garment]', 'tee');
    await t.page.fill('#pr-quote [name=size_M]', '12');
    await t.page.waitForSelector('#pr-quote-out .pr-sum');
    const normal = await t.page.evaluate(() => { const S = window.PersenPricingUI._state().settings; return window.PersenPricing.lineItems(S, 'tee', { M: 12 }, ['front', 'back']).subtotal; });
    await t.page.check('#pr-quote [name=in_person]');
    await t.page.waitForSelector('#pr-quote-out .pr-disc');
    assert.match(await t.page.textContent('#pr-quote-out'), /in-person discount \(10%\)/);
    await t.page.fill('#pr-make [name=name]', 'Walk-in');
    await t.page.click('[data-pr="make"][data-doc="Estimate"]');
    await waitForToast(t, /created as a draft/);
    const ins = (await t.writes('insert', 'business_invoices'))[0]?.payload;
    assert.equal(ins.total, normal, 'customer pays the normal price');
    assert.ok(ins.subtotal > normal, 'standard price shown higher');
    assert.equal(ins.discount_type, 'Fixed'); assert.equal(Math.round((ins.subtotal - ins.discount_amount) * 100), Math.round(ins.total * 100));
    assert.match(ins.public_notes, /In-person discount 10%/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Pricing: 100+ hoodies are priced from the Ninja cost; for a Harsh order the owner types the price', async () => {
  const t = await harness.open();
  try {
    await openPricing(t);
    await t.page.selectOption('#pr-quote [name=garment]', 'g18500');
    await t.page.fill('#pr-quote [name=size_M]', '98');
    await t.page.fill('#pr-quote [name=size_XXL]', '2');
    const expected = await t.page.evaluate(() => window.PersenPricing.quote(window.PersenPricingUI._state().settings, 'g18500', 100, ['front', 'back']).price);
    await t.page.waitForFunction((p) => document.getElementById('pr-quote-out').textContent.includes('$' + p.toFixed(2)), expected);
    let out = await t.page.textContent('#pr-quote-out');
    assert.equal(await t.page.$('#pr-quote-out .pr-bulk'), null, 'no Harsh suggestion box');
    assert.doesNotMatch(out, /you set the price/i);
    assert.match(await t.page.textContent('#pr-quote'), /Not pressed from Ninja\?/);
    assert.equal(await t.page.$('#pr-quote [name=shipping]'), null, 'no Harsh shipping box when suggestions are off');
    await t.page.selectOption('#pr-quote [name=deco]', 'emb');
    // Embroidered by someone else: type what it costs you ($17) and the fair price is worked out:
    // 17 + 1.50 handling + 3.50 profit (100+) + 8 hoodie = $30.
    await t.page.fill('#pr-quote [name=own_cost]', '17');
    await t.page.waitForFunction(() => /Suggested price \$30\.00 each/.test(document.getElementById('pr-quote-out').textContent));
    assert.match(await t.page.textContent('#pr-quote-out'), /your cost \$17\.00 \+ your handling \$1\.50 \+ profit \$11\.50/);
    await t.page.fill('#pr-quote [name=owner_price]', '32');
    await t.page.waitForFunction(() => /your price/.test(document.getElementById('pr-quote-out').textContent));
    await t.page.fill('#pr-make [name=name]', 'Lakeside Soccer');
    await t.page.click('[data-pr="make"][data-doc="Estimate"]');
    await waitForToast(t, /created as a draft/);
    const ins = (await t.writes('insert', 'business_invoices'))[0]?.payload;
    assert.deepEqual(ins.line_items.map((x) => [x.size, x.unit_price]), [['M', 32], ['XXL', 34.5]]);
    assert.match(ins.line_items[0].description, /^Embroidery/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Pricing: price sheet, garments and costs save to the account; every tab renders', async () => {
  const t = await harness.open();
  try {
    await openPricing(t);
    await t.page.click('[data-pr-tab="sheet"]');
    await t.page.waitForSelector('.pr-sheet tbody tr');
    assert.ok((await t.page.$$('.pr-sheet tbody tr')).length >= 5);
    await t.page.selectOption('#pr-root select[name=sheet_front]', '');
    await t.page.waitForFunction(() => document.querySelector('#pr-root select[name=sheet_front]').value === '');
    await t.page.click('[data-pr-tab="garments"]');
    await t.page.fill('#pr-garments tr[data-row="0"] [name=cost]', '3.95');
    await t.page.fill('#pr-garments tr[data-row="0"] [name=my_12]', '18');
    await t.page.click('[data-pr="save-garments"]');
    await waitForToast(t, /Garments saved/);
    let up = (await t.writes('upsert', 'cc_pricing')).map((c) => c.payload).filter((x) => x.key === 'settings').pop();
    assert.equal(up.value.garments[0].cost, 3.95); assert.equal(up.value.garments[0].my['12'], 18);
    await t.page.click('[data-pr-tab="sheet"]');
    assert.match(await t.page.textContent('.pr-sheet'), /your price \$18\.00/);
    await t.page.click('[data-pr-tab="costs"]');
    await t.page.fill('#pr-costs [name=duty]', '25');
    await t.page.click('[data-pr="save-costs"]');
    await waitForToast(t, /Costs & profit saved/);
    up = (await t.writes('upsert', 'cc_pricing')).map((c) => c.payload).filter((x) => x.key === 'settings').pop();
    assert.equal(up.value.india.dutyPct, 25);
    await t.page.click('[data-pr-tab="profit"]');
    await t.page.waitForSelector('#pr-root .pr-sum');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Pricing: if the pricing table cannot load, it still works on this device and says so', async () => {
  const t = await harness.open({ fail: { cc_pricing: 'relation "public.cc_pricing" does not exist' } });
  try {
    await openPricing(t);
    assert.match(await t.page.textContent('#pr-root'), /saved on this device only/);
    await t.page.fill('#pr-quote [name=size_L]', '24');
    await t.page.waitForSelector('#pr-quote-out .pr-sum');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Pricing: the quote says which blanks to order after what inventory has, and the price does not change with who makes it', async () => {
  const t = await harness.open();
  try {
    await openPricing(t);
    await t.page.click('[data-pr-tab="garments"]');
    await t.page.selectOption('#pr-garments tr[data-row="0"] [name=blank]', 'Classic Tee | Black');
    await t.page.click('[data-pr="save-garments"]');
    await waitForToast(t, /Garments saved/);
    const up = (await t.writes('upsert', 'cc_pricing')).map((c) => c.payload).filter((x) => x.key === 'settings').pop();
    assert.equal(up.value.garments[0].blank, 'Classic Tee | Black');
    await t.page.click('[data-pr-tab="quote"]');
    await t.page.selectOption('#pr-quote [name=garment]', 'tee');
    assert.equal(await t.page.inputValue('#pr-quote [name=blank]'), 'Classic Tee | Black');
    await t.page.fill('#pr-quote [name=size_M]', '5');
    await t.page.fill('#pr-quote [name=size_L]', '1');
    await t.page.waitForSelector('#pr-quote-out .pr-blanks.pr-order');
    const b = await t.page.textContent('#pr-quote-out .pr-blanks');
    assert.match(b, /Order 4 Classic Tee \| Black blanks\. You already have 2 in inventory/);
    const price = await t.page.textContent('#pr-quote-out .pr-sum div:first-child strong');
    await t.page.fill('#pr-quote [name=size_M]', '2');
    await t.page.fill('#pr-quote [name=size_L]', '');
    await t.page.waitForSelector('#pr-quote-out .pr-blanks.pr-enough');
    assert.match(await t.page.textContent('#pr-quote-out .pr-blanks'), /Don't order blanks/);
    await t.page.fill('#pr-quote [name=size_M]', '5'); await t.page.fill('#pr-quote [name=size_L]', '1');
    await t.page.selectOption('#pr-quote [name=source]', 'inhouse');
    await t.page.waitForSelector('#pr-quote-out .pr-blanks.pr-order');
    assert.equal(await t.page.textContent('#pr-quote-out .pr-sum div:first-child strong'), price);
    const html = await t.page.content();
    assert.ok(!/India|🇮🇳|S&S/.test(html), 'supplier details shown');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Pricing: any design size, e.g. a 10x10 front only or a custom size, changes the cost and goes on the invoice', async () => {
  const t = await harness.open();
  try {
    await openPricing(t);
    await t.page.fill('#pr-quote [name=size_M]', '12');
    await t.page.selectOption('#pr-quote [name=spot_back]', '');
    await t.page.selectOption('#pr-quote [name=spot_front]', 'front');
    await t.page.waitForSelector('#pr-quote-out .pr-sum');
    const small = await t.page.textContent('#pr-quote-out .pr-sum div:nth-child(3) small');
    await t.page.selectOption('#pr-quote [name=spot_front]', 'front-full');
    await t.page.waitForFunction((s) => document.querySelector('#pr-quote-out .pr-sum div:nth-child(3) small')?.textContent !== s, small);
    await t.page.selectOption('#pr-quote [name=spot_front]', 'custom');
    await t.page.waitForSelector('#pr-quote [name=w_front]');
    await t.page.fill('#pr-quote [name=w_front]', '11');
    await t.page.fill('#pr-quote [name=h_front]', '13');
    await t.page.selectOption('#pr-quote [name=spot_sleeveL]', 'sleeve');
    await t.page.waitForSelector('#pr-quote-out .pr-sum');
    await t.page.fill('#pr-make [name=name]', 'Size Test');
    await t.page.click('[data-pr="make"][data-doc="Estimate"]');
    await waitForToast(t, /created as a draft/);
    const ins = (await t.writes('insert', 'business_invoices'))[0]?.payload;
    assert.match(ins.line_items[0].description, /Front \(custom\) 11"×13" \+ Left sleeve: Sleeve 3"×3"/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
// ---- Estimates & invoices: PIN approval, edit, delete, send (owner request, Dec 10) ----
async function openInvoices(t) { await t.go('invoices'); await t.page.waitForSelector('.pd-bar'); }
async function stubOpen(t) { await t.page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u || '')); return { document: { write() {}, close() {} }, focus() {}, print() {} }; }; }); }
test('Invoices: clean main buttons, old options kept under More, nothing approved without the PIN', async () => {
  const t = await harness.open();
  try {
    await openInvoices(t);
    const bar = await t.page.textContent('.pd-bar');
    assert.match(bar, /Not approved yet/); assert.match(bar, /Edit/); assert.match(bar, /Approve & send/); assert.match(bar, /Invoice PDF/); assert.match(bar, /Receipt PDF/); assert.match(bar, /Epson receipt/); assert.match(bar, /Delete/);
    assert.equal(await t.page.$eval('.pd-more', (d) => d.open), false);
    assert.ok(await t.page.$('.pd-more [data-form="invoice-status"]'), 'old status form kept');
    assert.ok(await t.page.$('.pd-more [data-click="compose-invoice"]'), 'old compose kept');
    await t.page.click('[data-pd="approve"][data-id="i1"]');
    await t.page.waitForSelector('#pd-approve');
    assert.equal(await t.page.inputValue('#pd-approve [name=deposit]'), '50', 'big order starts at 50%');
    await t.page.evaluate(() => { window.__fake.rpc.cc_approve_document = { data: { ok: false, error: 'Wrong PIN.' }, error: null }; });
    await t.page.fill('#pd-approve [name=pin]', '11111');
    await t.page.click('#pd-approve [type=submit]');
    await t.page.waitForSelector('#pd-approve .pd-err');
    assert.match(await t.page.textContent('#pd-approve .pd-err'), /Wrong PIN/);
    assert.equal(await t.page.inputValue('#pd-approve [name=pin]'), '', 'PIN cleared');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Invoices: approve with PIN, then send by Gmail or copy the link', async () => {
  const t = await harness.open();
  try {
    await openInvoices(t); await stubOpen(t);
    await t.page.evaluate(() => { window.__fake.rpc.cc_approve_document = { data: { ok: true, agreement_id: 'ag1' }, error: null }; });
    await t.page.click('[data-pd="approve"][data-id="i1"]');
    await t.page.selectOption('#pd-approve [name=deposit]', '25');
    await t.page.fill('#pd-approve [name=pin]', '24680');
    await t.page.click('#pd-approve [type=submit]');
    await t.page.waitForSelector('#pd-send');
    const call = (await t.writes('rpc', 'cc_approve_document'))[0].payload;
    assert.equal(call.p_id, 'i1'); assert.equal(call.p_pin, '24680'); assert.match(call.p_public_notes, /25%/); assert.ok(call.p_terms.length >= 20);
    const link = await t.page.inputValue('#pd-send [name=url]');
    assert.match(link, /checkout\.html#t=[a-f0-9]{48}$/);
    assert.match(await t.page.inputValue('#pd-send [name=body]'), /Review and sign it: https:\/\/persenapparel\.com\/#\/account/);
    await t.page.click('[data-pd="gmail"]');
    const opened = await t.page.evaluate(() => window.__opened);
    assert.ok(opened.some((u) => u.startsWith('https://mail.google.com/mail/?view=cm&fs=1&to=sam%40example.com&su=')), opened.join(' '));
    assert.ok(opened.some((u) => u.includes(encodeURIComponent(link))));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Invoices: edit any time; delete needs the PIN', async () => {
  const t = await harness.open();
  try {
    await openInvoices(t);
    await t.page.evaluate(() => { window.__fake.rpc.cc_edit_document = { data: { ok: true, needs_approval: false }, error: null }; window.__fake.rpc.cc_delete_document = { data: { ok: true }, error: null }; });
    await t.page.click('[data-pd="edit"][data-id="i1"]');
    await t.page.waitForSelector('#pd-edit');
    await t.page.fill('#pd-edit [name=l_name]', 'Jersey');
    await t.page.fill('#pd-edit [name=l_qty]', '30');
    await t.page.waitForFunction(() => /New total: \$600\.00/.test(document.getElementById('pd-total')?.textContent || ''));
    await t.page.click('[data-pd="add-line"]');
    const rows = await t.page.$$('#pd-lines .pd-line');
    await (await rows[1].$('[name=l_name]')).fill('Setup fee');
    await (await rows[1].$('[name=l_price]')).fill('25');
    await t.page.click('#pd-edit [type=submit]');
    await waitForToast(t, /Saved/);
    const edit = (await t.writes('rpc', 'cc_edit_document'))[0].payload;
    assert.equal(edit.p_id, 'i1');
    assert.deepEqual(edit.p_changes.line_items.map((x) => [x.name, x.quantity, x.unit_price]), [['Jersey', 30, 20], ['Setup fee', 1, 25]]);
    await t.page.click('[data-pd="delete"][data-id="i1"]');
    await t.page.waitForSelector('#pd-delete');
    await t.page.click('#pd-delete [type=submit]');
    assert.equal((await t.writes('rpc', 'cc_delete_document')).length, 0, 'no delete without PIN');
    await t.page.fill('#pd-delete [name=pin]', '24680');
    await t.page.click('#pd-delete [type=submit]');
    await waitForToast(t, /deleted/);
    assert.equal((await t.writes('rpc', 'cc_delete_document'))[0].payload.p_pin, '24680');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Invoices: a clear message if the database part is not switched on yet; receipt PDF uses the classic look', async () => {
  const t = await harness.open();
  try {
    await openInvoices(t); await stubOpen(t);
    await t.page.evaluate(() => { window.__fake.rpc.cc_delete_document = { data: null, error: { message: 'Could not find the function public.cc_delete_document', code: 'PGRST202' } }; });
    await t.page.click('[data-pd="delete"][data-id="i1"]');
    await t.page.fill('#pd-delete [name=pin]', '24680');
    await t.page.click('#pd-delete [type=submit]');
    await waitForToast(t, /switched on in the database/);
    await t.page.keyboard.press('Escape');
    const html = await t.page.evaluate(() => window.PersenClassic.html(window.PersenCC.data().invoices[0], { paid: 100, balance: 380, receipt: true, payments: [{ amount: 100, method: 'Cash', received_on: '2026-11-15' }] }));
    assert.match(html, /RECEIPT/); assert.match(html, /Balance: \$380\.00/); assert.match(html, /Print \/ Save as PDF/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
test('Receipts and estimates: receipt PDF in the classic invoice look; estimates get approve, edit, delete and make invoice', async () => {
  const d = sampleData();
  d.payment_receipts = [{ id: 'r1', receipt_number: 'PA-R-1', source_type: 'invoice', source_payment_id: 'pay1', invoice_id: 'i1', customer_name: 'Sam Rivera', customer_email: 'sam@example.com', document_number: 'PA-2026-000000001', document_title: 'Invoice PA-2026-000000001', line_items: [{ name: 'Jersey', quantity: 24, unit_price: 20 }], subtotal: 480, discount_amount: 0, shipping: 0, tax_amount: 0, total: 480, payment_amount: 100, total_paid: 100, balance_due: 380, payment_method: 'Cash', payment_date: '2026-11-15', created_at: '2026-11-15T10:00:00Z' }];
  d.business_invoices.push({ id: 'e1', invoice_number: 'PA-2026-000000002', document_type: 'Estimate', status: 'Draft', total: 90, customer_name: 'Lee', customer_email: 'lee@example.com', line_items: [{ name: 'Hoodie', quantity: 2, unit_price: 45 }], created_at: '2026-12-01T10:00:00Z' });
  const t = await harness.open({ tables: d });
  try {
    await t.go('receipts');
    await t.page.waitForSelector('[data-pd="receipt-pdf-r"][data-id="r1"]');
    await t.page.evaluate(() => { window.__written = ''; window.open = () => ({ document: { write(h) { window.__written += h; }, close() {} } }); });
    await t.page.click('[data-pd="receipt-pdf-r"][data-id="r1"]');
    const html = await t.page.evaluate(() => window.__written);
    assert.match(html, /RECEIPT/); assert.match(html, /PA-2026-000000001/); assert.match(html, /Balance: \$380\.00/); assert.match(html, /border-bottom:4px solid #E4602A/);
    await t.go('estimates');
    await t.page.waitForSelector('.pd-bar [data-pd="approve"][data-id="e1"]');
    const bar = await t.page.textContent('.pd-bar:has([data-id="e1"])');
    assert.match(bar, /Estimate PDF/); assert.match(bar, /Make invoice/); assert.match(bar, /Edit/); assert.match(bar, /Delete/);
    await t.page.click('[data-pd="approve"][data-id="e1"]');
    await t.page.waitForSelector('#pd-approve');
    assert.equal(await t.page.$('#pd-approve [name=deposit]'), null, 'estimates have no deposit');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Settle a past order (cc_settle_past_order) ----

test('Settle past order: sends what was paid, the date, the reason and the PIN once, and shows the summary', async () => {
  const t = await harness.open({ tables: sampleData() }); // i1: $480 invoice, $100 paid, never signed
  try {
    await t.page.evaluate(() => { window.__fake.rpc.cc_settle_past_order = { data: { ok: true, paid_total: 400, written_off: 80 }, error: null }; });
    await t.go('invoices');
    const btn = t.page.locator('[data-px="settle"][data-id="i1"]:visible').first();
    await btn.waitFor();
    await btn.click();
    await t.page.waitForSelector('#px-settle');
    await t.page.fill('#px-settle [name="amount"]', '300');
    assert.match(await t.page.textContent('#px-settle-sum'), /\$400\.00 paid, \$80\.00 forgiven/);
    await t.page.fill('#px-settle [name="received_on"]', '2026-11-28');
    await t.page.fill('#px-settle [name="reason"]', 'Paid at pickup, rest forgiven');
    await t.page.fill('#px-settle [name="pin"]', '2468');
    await submitTwice(t.page, '#px-settle');
    assert.match(await waitForToast(t, /settled/), /\$400\.00 paid, \$80\.00 forgiven/);
    const calls = await t.writes('rpc', 'cc_settle_past_order');
    assert.equal(calls.length, 1, 'sent once');
    assert.deepEqual(calls[0].payload, { p_id: 'i1', p_paid: 300, p_method: 'Cash', p_received_on: '2026-11-28', p_reason: 'Paid at pickup, rest forgiven', p_pin: '2468' });
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Settle past order: a refusal is shown in the form and the PIN is cleared', async () => {
  const t = await harness.open({ tables: sampleData() });
  try {
    await t.page.evaluate(() => { window.__fake.rpc.cc_settle_past_order = { data: { ok: false, error: 'Wrong PIN.' }, error: null }; });
    await t.go('invoices');
    const btn = t.page.locator('[data-px="settle"][data-id="i1"]:visible').first();
    await btn.waitFor();
    await btn.click();
    await t.page.fill('#px-settle [name="amount"]', '300');
    await t.page.fill('#px-settle [name="received_on"]', '2026-11-28');
    await t.page.fill('#px-settle [name="reason"]', 'Paid at pickup, rest forgiven');
    await t.page.fill('#px-settle [name="pin"]', '1111');
    await t.page.evaluate(() => document.querySelector('#px-settle').requestSubmit());
    await t.page.waitForFunction(() => /Wrong PIN/.test(document.querySelector('#px-settle .pd-err')?.textContent || ''));
    assert.equal(await t.page.inputValue('#px-settle [name="pin"]'), '', 'PIN cleared');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('a settled invoice shows as closed: nothing owed, no Edit, Approve or Delete, and what was forgiven', async () => {
  const tables = sampleData();
  tables.business_invoices[0].status = 'Paid';
  tables.invoice_payments = [{ id: 'pay1', invoice_id: 'i1', amount: 400, received_on: '2026-11-15', method: 'Cash' }];
  tables.cc_invoice_writeoffs = [{ id: 'w1', invoice_id: 'i1', amount: 80, paid_amount: 400, reason: 'Paid at pickup, rest forgiven', settled_on: '2026-11-15', recorded_at: '2026-12-20T10:00:00Z' }];
  const t = await harness.open({ tables });
  try {
    await t.go('invoices');
    const bar = t.page.locator('.pd-bar:visible', { hasText: 'Settled · closed' }).first();
    await bar.waitFor();
    const text = await bar.innerText();
    assert.match(text, /Settled · \$80\.00 forgiven/);
    assert.equal(await bar.locator('[data-pd="edit"], [data-pd="approve"], [data-pd="delete"], [data-px="settle"], [data-px="deposit"]').count(), 0);
    assert.equal(await t.page.evaluate(() => window.PersenCC.balance(window.PersenCC.data().invoices.find((i) => i.id === 'i1'))), 0);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Tips on invoice payments (cc_record_payment_tip, Dec 21) ----

test('Record deposit with a tip: extra over the balance becomes a tip, sent once to cc_record_payment_tip', async () => {
  const t = await harness.open({ tables: sampleData() }); // i1: $480 invoice, $100 paid, $380 owed
  try {
    await t.page.evaluate(() => { window.__fake.rpc.cc_record_payment_tip = { data: { ok: true, payment_id: 'new-pay', balance: 0, tip: 1 }, error: null }; });
    await t.go('invoices');
    const btn = t.page.locator('[data-px="deposit"][data-id="i1"]:visible').first();
    await btn.waitFor();
    await btn.click();
    await t.page.waitForSelector('#px-deposit');
    await t.page.fill('#px-deposit [name="amount"]', '381');
    assert.match(await t.page.textContent('#px-deposit-sum'), /\$1\.00 more than the \$380\.00 still owed/);
    await t.page.click('#px-deposit-sum [data-px="tip-extra"]');
    assert.equal(await t.page.inputValue('#px-deposit [name="amount"]'), '380.00');
    assert.equal(await t.page.inputValue('#px-deposit [name="tip"]'), '1.00');
    assert.match(await t.page.textContent('#px-deposit-sum'), /They gave you \$381\.00: \$380\.00 toward the invoice and a \$1\.00 tip/);
    const day = await t.page.inputValue('#px-deposit [name="received_on"]');
    await submitTwice(t.page, '#px-deposit');
    assert.match(await waitForToast(t, /tip/), /\$380\.00 recorded on PA-2026-000000001, plus a \$1\.00 tip\. Still owed \$0\.00\./);
    const calls = await t.writes('rpc', 'cc_record_payment_tip');
    assert.equal(calls.length, 1, 'sent once');
    assert.deepEqual(calls[0].payload, { p_id: 'i1', p_amount: 380, p_method: 'Cash', p_received_on: day, p_notes: 'Deposit', p_tip: 1 });
    assert.equal((await t.writes('rpc', 'cc_record_deposit')).length, 0, 'no second payment');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Record deposit without a tip still uses cc_record_deposit, and a tip bigger than the payment is stopped', async () => {
  const t = await harness.open({ tables: sampleData() });
  try {
    await t.page.evaluate(() => { window.__fake.rpc.cc_record_deposit = { data: { ok: true, payment_id: 'new-pay', balance: 330 }, error: null }; });
    await t.go('invoices');
    const btn = t.page.locator('[data-px="deposit"][data-id="i1"]:visible').first();
    await btn.waitFor();
    await btn.click();
    await t.page.waitForSelector('#px-deposit');
    await t.page.fill('#px-deposit [name="amount"]', '50');
    await t.page.fill('#px-deposit [name="tip"]', '60');
    await t.page.evaluate(() => document.querySelector('#px-deposit').requestSubmit());
    await t.page.waitForFunction(() => /tip is more than the payment/.test(document.querySelector('#px-deposit .pd-err')?.textContent || ''));
    assert.equal((await t.writes('rpc', 'cc_record_payment_tip')).length, 0);
    await t.page.fill('#px-deposit [name="tip"]', '');
    const day = await t.page.inputValue('#px-deposit [name="received_on"]');
    await submitTwice(t.page, '#px-deposit');
    assert.match(await waitForToast(t, /recorded/), /\$50\.00 recorded on PA-2026-000000001\. Still owed \$330\.00\./);
    const calls = await t.writes('rpc', 'cc_record_deposit');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].payload, { p_id: 'i1', p_amount: 50, p_method: 'Cash', p_received_on: day, p_notes: 'Deposit' });
    assert.equal((await t.writes('rpc', 'cc_record_payment_tip')).length, 0);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('A recorded tip shows on the invoice, in its payment history and on the thermal receipt, never in the balance', async () => {
  const tables = sampleData();
  tables.cc_invoice_tips = [{ id: 'tip1', invoice_id: 'i1', payment_id: 'pay1', amount: 2.5, method: 'Cash', received_on: '2026-11-15' }];
  const t = await harness.open({ tables });
  try {
    await t.go('invoices');
    await t.page.locator('.px-chip:visible', { hasText: 'tip' }).first().waitFor();
    assert.match(await t.page.locator('.px-chip:visible', { hasText: 'tip' }).first().innerText(), /\$2\.50 tip/);
    assert.equal(await t.page.evaluate(() => window.PersenCC.balance(window.PersenCC.data().invoices.find((i) => i.id === 'i1'))), 380, 'balance ignores the tip');
    const history = await t.page.evaluate(() => [...document.querySelectorAll('.v4-timeline p')].map((p) => p.textContent).join('|'));
    assert.match(history, /\$100\.00 · Cash · \+ \$2\.50 tip/);
    await t.page.evaluate(() => { window.__written = ''; window.open = () => ({ document: { open() {}, write(h) { window.__written += h; }, close() {} } }); });
    await t.page.waitForSelector('[data-boutique-receipt="invoice-payment"][data-id="pay1"]', { state: 'attached' });
    await t.page.evaluate(() => document.querySelector('[data-boutique-receipt="invoice-payment"][data-id="pay1"]').click()); // sits under "More options"
    const html = await t.page.evaluate(() => window.__written);
    assert.match(html, /Tip · thank you!<\/span><strong>\$2\.50/);
    assert.match(html, /Total received<\/span><strong>\$102\.50/);
    assert.match(html, /Balance remaining<\/span><strong>\$380\.00/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Stock: paste a count and see what an order already has (Dec 22) ----
test('Stock: Paste a count shows a preview, then saves the whole count once through inventory_import_count', async () => {
  const t = await harness.open({ tables: sampleData() }); // Classic Tee, Black, M: 2 on hand
  try {
    await t.page.evaluate(() => { window.__fake.rpc.inventory_import_count = { data: { added: 2, changed: 1, unchanged: 0, new_products: 1, units: 20 }, error: null }; });
    await t.go('stock');
    assert.equal(await t.page.textContent('.owner-nav button[data-id="stock"]'), 'Stock');
    const paste = t.page.locator('.hub-toolbar button', { hasText: 'Paste a count' });
    await paste.waitFor();
    await paste.click();
    await t.page.fill('.hub-paste-text', 'Classic Tee, Black, M, 7\nEagles Hoodie, Navy, Banana 4');
    await t.page.click('.hub-paste button:has-text("Check it")');
    assert.match(await t.page.textContent('.hub-paste-problems'), /Line 2: "Banana 4" isn't a size and a number/);
    assert.ok(await t.page.isDisabled('.hub-paste button:has-text("Save count")'), 'a paste with problems cannot be saved');
    await t.page.fill('.hub-paste-text', 'Classic Tee, Black, M, 7\nEagles Hoodie, Navy, YM 5, L 8');
    await t.page.selectOption('.hub-paste [name="paste_type"]', 'sales');
    await t.page.click('.hub-paste button:has-text("Check it")');
    const sum = await t.page.textContent('.hub-paste-sum');
    assert.match(sum, /3 sizes, 20 pieces\. 1 new product \(Sales Products\)\. Sizes you leave out stay as they are\./);
    const rows = await t.page.$$eval('.hub-paste-table tbody tr', (r) => r.map((x) => [...x.cells].map((c) => c.textContent)));
    assert.deepEqual(rows, [['Classic Tee', 'Black', 'M', '2', '7'], ['Eagles Hoodie (new)', 'Navy', 'YM', '0', '5'], ['Eagles Hoodie (new)', 'Navy', 'L', '0', '8']]);
    await t.page.selectOption('.hub-paste [name="paste_mode"]', 'add');
    assert.match(await t.page.textContent('.hub-paste-table tbody tr'), /Classic TeeBlackM29/, 'a delivery adds on top');
    await t.page.click('.hub-paste button:has-text("Save count")');
    await t.page.waitForFunction(() => /Count saved/.test(document.getElementById('inventory-hub-message')?.textContent || ''));
    assert.match(await t.page.textContent('#inventory-hub-message'), /Count saved: 2 new sizes, 1 changed, 0 already right, 1 new product\. New products are under Sales Products\./);
    const calls = await t.writes('rpc', 'inventory_import_count');
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].payload, { p_mode: 'add', p_type: 'sales', p_items: [
      { product: 'Classic Tee', color: 'Black', size: 'M', quantity: 7 },
      { product: 'Eagles Hoodie', color: 'Navy', size: 'YM', quantity: 5 },
      { product: 'Eagles Hoodie', color: 'Navy', size: 'L', quantity: 8 }] });
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Stock: an invoice shows what Stock already has for its lines, and nothing is written', async () => {
  const tables = sampleData();
  tables.stock_items.push({ id: 's2', sku: 'G64-BLK-L', product_name: 'Gildan 64000 Softstyle Tee', color: 'Black', size: 'L', quantity: 9, reorder_at: 5 });
  tables.business_invoices[0].line_items = [
    { name: 'Team tees', size: 'L', quantity: 12, unit_price: 20, description: '64000 Black' },
    { name: 'Classic Tee', size: 'M', quantity: 1, unit_price: 20, description: 'Black' },
    { name: 'Shipping', quantity: 1, unit_price: 12 }
  ];
  const t = await harness.open({ tables });
  try {
    await t.go('invoices');
    const chip = t.page.locator('[data-px="stock"][data-id="i1"]:visible').first();
    await chip.waitFor();
    assert.equal((await chip.textContent()).trim(), '📦 In stock: 10 of 13');
    const before = await t.page.evaluate(() => window.__fake.calls.length);
    await chip.click();
    await t.page.waitForSelector('#px-dialog[open] .px-stock');
    const text = await t.page.textContent('#px-dialog .px-stock');
    assert.match(text, /Team tees · L · needs 12🟡 Stock has 9 of 12Gildan 64000 Softstyle Tee · Black · L: 9/);
    assert.match(text, /Classic Tee · M · needs 1✅ Enough in StockClassic Tee · Black · M: 2/);
    assert.doesNotMatch(text, /Shipping/);
    assert.equal(await t.page.evaluate(() => window.__fake.calls.length), before, 'opening the stock view writes nothing');
    await t.page.click('#px-dialog [data-px="open-stock"]');
    await t.page.waitForSelector('#inventory-hub-root .hub-product');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

// ---- Stock boxes, barcodes and labels (Dec 22) ----
function boxTables() {
  const tables = sampleData();
  tables.stock_items = [
    { id: 's1', sku: 'TEE-BLK-M', barcode: 'PA000001', product_name: 'Classic Tee', color: 'Black', size: 'M', quantity: 2, reorder_at: 5, box_id: 'b1', updated_at: '2026-12-21T12:00:00Z' },
    { id: 's2', sku: 'TEE-BLK-L', barcode: 'PA000002', product_name: 'Classic Tee', color: 'Black', size: 'L', quantity: 9, reorder_at: 5, box_id: null, updated_at: '2026-12-22T12:00:00Z' }
  ];
  tables.stock_boxes = [{ id: 'b1', code: 'BX0001', name: 'Black tees', location: 'Shelf A', note: '' }];
  return tables;
}
async function stockPage(t) {
  await t.go('stock');
  await t.page.waitForSelector('#inventory-hub-root .sb-facts');
  await t.page.evaluate(() => { window.__printed = []; window.PersenThermal = { ...window.PersenThermal, printHere: (h) => { window.__printed.push(h); return true; } }; });
}

test('Stock at a glance, and scanning an item code shows it and its box; a box code opens the box', async () => {
  const t = await harness.open({ tables: boxTables() });
  try {
    await stockPage(t);
    const facts = await t.page.textContent('.sb-facts');
    assert.match(facts, /11pieces on hand/); assert.match(facts, /1running low/); assert.match(facts, /1boxes · 1 sizes not boxed/);
    assert.match(await t.page.textContent('.sb-glance'), /Running low: Classic Tee Black M: 2\./);
    await t.page.fill('.sb-scan input', 'pa000001');
    await t.page.press('.sb-scan input', 'Enter'); // what a USB scanner does
    const hit = await t.page.textContent('#sb-result');
    assert.match(hit, /ITEM · PA000001/); assert.match(hit, /Classic Tee/); assert.match(hit, /In box Black tees \(BX0001\), Shelf A\./);
    await t.page.fill('.sb-scan input', 'BX0001');
    await t.page.press('.sb-scan input', 'Enter');
    assert.match(await t.page.textContent('#sb-result'), /BOX · BX0001Black teesShelf A2pieces · 1 sizes/);
    await t.page.fill('.sb-scan input', 'PA999');
    await t.page.press('.sb-scan input', 'Enter');
    assert.match(await t.page.textContent('#sb-result'), /No item or box has the code PA999\./);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Boxes: make a box, put stock in and take it out in one save, print labels', async () => {
  const t = await harness.open({ tables: boxTables() });
  try {
    await t.page.evaluate(() => { window.__fake.rpc.stock_box_set_items = { data: { put_in: 1, taken_out: 1 }, error: null }; });
    await stockPage(t);
    await t.page.click('.hub-tab:has-text("Boxes")');
    await t.page.fill('.hub-event-new input[aria-label="Box name"]', 'Hoodies');
    await t.page.fill('.hub-event-new input[aria-label="Where the box is"]', 'Shelf B');
    await t.page.click('.hub-event-new button[type="submit"]');
    await t.page.waitForFunction(() => /made: Hoodies/.test(document.getElementById('inventory-hub-message')?.textContent || ''));
    const made = await t.writes('insert', 'stock_boxes');
    assert.equal(made.length, 1); assert.deepEqual(made[0].payload, { name: 'Hoodies', location: 'Shelf B' });
    await t.page.click('.sb-box[data-box="BX0001"] button:has-text("Open")');
    await t.page.check('#sb-result input[name="take_out"][value="s1"]');
    await t.page.click('#sb-result .sb-add summary');
    await t.page.check('#sb-result input[name="put_in"][value="s2"]');
    await t.page.click('#sb-result button:has-text("Save box")');
    await t.page.waitForFunction(() => /1 put in, 1 taken out/.test(document.getElementById('inventory-hub-message')?.textContent || ''));
    const moves = await t.writes('rpc', 'stock_box_set_items');
    assert.equal(moves.length, 1); assert.deepEqual(moves[0].payload, { p_box: 'b1', p_add: ['s2'], p_remove: ['s1'] });
    await t.page.click('.sb-box[data-box="BX0001"] button:has-text("Label")');
    const box = await t.page.evaluate(() => window.__printed.at(-1));
    assert.match(box, /<h1>Black tees<\/h1>/); assert.match(box, /BX0001/);
    await t.page.click('.hub-tab:has-text("Blanks")');
    await t.page.click('.hub-product button:has-text("Labels")');
    await t.page.selectOption('.sb-labels select[name="label_copies"]', 'each');
    await t.page.click('.sb-labels button:has-text("Print labels")');
    const sheet = await t.page.evaluate(() => window.__printed.at(-1));
    assert.equal((sheet.match(/class="lab"/g) || []).length, 11, 'one label per piece: 2 + 9');
    assert.match(await t.page.textContent('#inventory-hub-message'), /Sent 11 labels to the printer\./);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Boxes before the database update: the Boxes tab says so and the rest of Stock still works', async () => {
  const t = await harness.open({ tables: sampleData(), fail: { stock_boxes: 'relation "public.stock_boxes" does not exist' } });
  try {
    await t.go('stock');
    await t.page.waitForSelector('#inventory-hub-root .hub-product');
    await t.page.click('.hub-tab:has-text("Boxes")');
    assert.match(await t.page.textContent('#inventory-hub-root'), /Boxes and barcodes need the new database update switched on first\./);
    await t.page.click('.hub-tab:has-text("Blanks")');
    assert.match(await t.page.textContent('.hub-product'), /Classic Tee/);
    assert.deepEqual(t.errors.filter((e) => !/stock_boxes/.test(e)), []);
  } finally { await t.close(); }
});

test('Quote requests: Open full request shows the design in words and its pictures', async () => {
  const tables = sampleData();
  const uid = tables.quote_requests[0].user_id;
  tables.quote_requests.push({ id: 'q2', user_id: uid, name: 'cust@example.com', email: 'cust@example.com', category: 'Multiple apparel designs', quantity: 1, details: 'Quote requested for: 1. Full-Zip Hoodie', status: 'New', created_at: '2026-12-23T01:03:01Z',
    design_summary: [{ product: 'Full-Zip Hoodie', size: 'XL', color: '#142a49', quantity: 1, layers: { front: [{ type: 'text', text: 'EST. 2011', font: 'manrope' }], back: [] },
      files: [{ kind: 'preview', side: 'front', path: `${uid}/k1/1-front-preview.png` }, { kind: 'artwork', side: 'front', path: `${uid}/k1/1-front-art-1.webp` }] }] });
  const t = await harness.open({ tables });
  try {
    await t.go('quotes');
    assert.equal(await t.page.$('#quote-detail-q2'), null, 'closed until opened');
    await t.page.click('[data-click="quote-open"][data-id="q2"]');
    await t.page.waitForSelector('#quote-detail-q2');
    const text = await t.page.textContent('#quote-detail-q2');
    assert.match(text, /Full-Zip Hoodie · Size XL · Qty 1/);
    assert.match(text, /Front: “EST\. 2011”/);
    await t.page.waitForFunction(() => [...document.querySelectorAll('#quote-detail-q2 img[data-quote-img]')].every((i) => i.getAttribute('src')));
    const signed = await t.page.evaluate(() => window.__fake.calls.filter((c) => c.op === 'signed-url').map((c) => c.table + ':' + c.payload.path));
    assert.deepEqual(signed, [`quote-artwork:${uid}/k1/1-front-preview.png`, `quote-artwork:${uid}/k1/1-front-art-1.webp`]);
    assert.equal(await t.page.getAttribute('[data-click="quote-open"][data-id="q2"]', 'aria-expanded'), 'true');
    await t.page.click('[data-click="quote-open"][data-id="q2"]');
    assert.equal(await t.page.$('#quote-detail-q2'), null, 'second press closes it');
    await t.page.click('[data-click="quote-open"][data-id="q1"]');
    assert.match(await t.page.textContent('#quote-detail-q1'), /came from the quote form/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
