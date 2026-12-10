// Browser tests for the Customers hub (customer-hub.js). Fake Supabase only: no live services.
// Run: node --test tests/customer-hub.test.mjs   (needs Playwright + Chromium)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, sampleData } from './helpers/command-center-harness.mjs';

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

function tables() {
  const t = sampleData();
  t.customer_contacts[0].stage = 'quoted';
  t.customer_contacts[0].account_user_id = t.customer_account_directory[0].user_id;
  t.customer_contacts.push({ id: 'c2', full_name: 'Ava Chen', email: 'ava@example.com', stage: 'new', created_at: '2026-11-02T10:00:00Z', updated_at: '2026-11-02T10:00:00Z' });
  t.customer_account_directory.push({ user_id: '22222222-2222-4222-8222-222222222222', email: 'loner@example.com', created_at: '2026-11-03T10:00:00Z' });
  t.customer_files = [{ id: 'f1', contact_id: 'c1', storage_path: 'c1/x-logo.png', file_name: 'logo.png', size_bytes: 2048, note: 'final logo', created_at: '2026-12-01T10:00:00Z' }];
  return t;
}

// Fake account service and storage calls, recorded in window.__hubCalls.
async function fakeServices(page) {
  await page.evaluate(() => {
    window.__hubCalls = [];
    PA.db.functions.invoke = async (name, { body }) => {
      window.__hubCalls.push({ name, ...body });
      const account = { user_id: 'u-new', email: 'sam@example.com', created_at: '2026-11-01T10:00:00Z', last_sign_in_at: null, disabled: body.action === 'disable' };
      if (body.action === 'send_link') return { data: { ok: true, sent_to: 'sam@example.com' }, error: null };
      return { data: { ok: true, account }, error: null };
    };
    const real = PA.db.storage.from;
    PA.db.storage.from = (bucket) => ({ ...real(bucket),
      upload: async (path) => { window.__hubCalls.push({ name: 'upload', bucket, path }); return { data: { path }, error: null }; },
      remove: async (paths) => { window.__hubCalls.push({ name: 'remove', bucket, paths }); return { data: [], error: null }; },
      createSignedUrl: async (path) => { window.__hubCalls.push({ name: 'sign', bucket, path }); return { data: { signedUrl: 'about:blank' }, error: null }; } });
  });
}

test('Customers is one menu item; list shows progress, account badges and accounts with no record', async () => {
  const t = await harness.open({ tables: tables() });
  try {
    const nav = await t.page.$$eval('.owner-nav button[data-id]', (b) => b.map((x) => x.dataset.id));
    assert.ok(!nav.includes('accounts'), 'Customer Accounts should be folded into Customers');
    await t.go('contacts');
    const text = await t.mainText();
    assert.match(text, /Quoted/); assert.match(text, /No account/);
    assert.match(text, /Website accounts with no customer record \(1\)/);
    await t.page.click('[data-hub="filter"][data-id="quoted"]');
    assert.equal(await t.page.$$eval('[data-contact-row]', (r) => r.length), 1, 'filter shows only Quoted');
    assert.equal(await t.page.getAttribute('[data-form="new-contact"] [name="email"]', 'required'), '', 'email required for new customers');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Opening a customer shows a full page with its own address, and Back returns to the list', async () => {
  const t = await harness.open({ tables: tables() });
  try {
    await fakeServices(t.page);
    await t.go('contacts');
    await t.page.click('[data-click="select-contact"][data-id="c1"]');
    await t.page.waitForSelector('.hub-page #crm-record');
    assert.equal(await t.page.$('.crm-list'), null, 'list hidden on the customer page');
    assert.match(await t.page.evaluate(() => location.hash), /^#customer=c1$/);
    await t.page.waitForFunction(() => /logo\.png/.test(document.getElementById('hub-files')?.textContent || ''));
    await t.page.waitForFunction(() => /Send login link/.test(document.getElementById('hub-account')?.textContent || ''));
    await t.page.goBack();
    await t.page.waitForSelector('.crm-list');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('Progress, notes edit/delete, files and account actions write the right things', async () => {
  const t = await harness.open({ tables: tables() });
  try {
    await fakeServices(t.page);
    await t.go('contacts');
    await t.page.click('[data-click="select-contact"][data-id="c1"]');
    await t.page.waitForSelector('#hub-stage');

    await t.page.selectOption('#hub-stage', 'in_production');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'customer_contacts' && c.payload.stage === 'in_production'));

    await t.page.click('[data-hub="note-edit"][data-id="a1"]');
    await t.page.fill('[data-hub-form="note-edit"] textarea', 'Updated note');
    await t.page.click('[data-hub-form="note-edit"] button.primary');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'customer_activities' && c.payload.summary === 'Updated note'));

    await t.page.click('[data-hub="note-delete"][data-id="a1"]');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'delete' && c.table === 'customer_activities'));

    await t.page.setInputFiles('[data-hub-form="upload"] [name="file"]', { name: 'mock up.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await t.page.fill('[data-hub-form="upload"] [name="note"]', 'v2');
    await t.page.click('[data-hub-form="upload"] button');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'customer_files'));
    const [ins] = await t.writes('insert', 'customer_files');
    assert.match(ins.payload.storage_path, /^c1\/.+-mock_up\.pdf$/);
    assert.equal(ins.payload.note, 'v2'); assert.equal(ins.payload.contact_id, 'c1');
    const up = await t.page.evaluate(() => window.__hubCalls.find((c) => c.name === 'upload'));
    assert.equal(up.bucket, 'customer-files'); assert.equal(up.path, ins.payload.storage_path);

    await t.page.waitForSelector('[data-hub="file-delete"][data-id="f1"]');
    await t.page.click('[data-hub="file-delete"][data-id="f1"]');
    await t.page.waitForFunction(() => window.__hubCalls.some((c) => c.name === 'remove' && c.paths[0] === 'c1/x-logo.png'));

    await t.page.click('[data-hub="acct-link"]');
    await t.page.waitForFunction(() => window.__hubCalls.some((c) => c.action === 'send_link' && c.contact_id === 'c1'));
    await t.page.click('[data-hub="acct-disable"]');
    await t.page.waitForSelector('[data-hub="acct-enable"]');
    assert.match(await t.page.textContent('#hub-account'), /Turned off/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('New customer with "create login" ticked creates the account; no email sent', async () => {
  const t = await harness.open({ tables: tables() });
  try {
    await fakeServices(t.page);
    await t.go('contacts');
    await t.page.evaluate(() => { document.querySelector('[data-form="new-contact"]').closest('details').open = true; });
    await t.page.fill('[data-form="new-contact"] [name="full_name"]', 'Jordan Lee');
    await t.page.fill('[data-form="new-contact"] [name="email"]', 'jordan@example.com');
    await t.page.fill('[data-form="new-contact"] [name="address"]', '1 Main St');
    await t.page.click('[data-form="new-contact"] button.primary');
    await t.page.waitForFunction(() => window.__hubCalls.some((c) => c.action === 'create'));
    const [ins] = await t.writes('insert', 'customer_contacts');
    assert.equal(ins.payload.address, '1 Main St');
    assert.ok(!(await t.page.evaluate(() => window.__hubCalls.some((c) => c.action === 'send_link'))), 'no email sent automatically');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
