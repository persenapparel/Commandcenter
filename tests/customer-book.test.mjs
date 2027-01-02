// Browser tests for the customer book (customer-book.js). Fake Supabase and stand-in orders only.
// Run: node --test tests/customer-book.test.mjs   (needs Playwright + Chromium)
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness } from './helpers/command-center-harness.mjs';
import { bookTables, routeOrders } from './helpers/customer-book-sample.mjs';

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function openBook(opts = {}) {
  const t = await harness.open({ tables: bookTables(), ...opts });
  await routeOrders(t.page);
  await t.go('contacts');
  await t.page.evaluate(() => window.PersenCustomerBook.reload());
  await t.page.waitForFunction(() => /Rob Klein/.test(document.getElementById('cust-book-root')?.innerText || ''));
  return t;
}
const tab = async (t, id) => { await t.page.click(`[data-cb="tab"][data-id="${id}"]`); await t.page.waitForTimeout(80); };
const bookText = (t) => t.page.evaluate(() => document.getElementById('cust-book-root').innerText);
const allWrites = (t) => t.page.evaluate(() => window.__fake.calls.filter((c) => ['insert', 'update', 'upsert', 'delete'].includes(c.op) && c.table !== 'cc_order_meta'));

test('everyone you sold to, matched by email and phone, biggest spenders first', async () => {
  const t = await openBook();
  try {
    const names = await t.page.$$eval('#cust-book-root .cb-tr:not(.cb-th) .cb-name strong', (n) => n.map((x) => x.textContent));
    assert.deepEqual(names.slice(0, 3), ['Sam Rivera', 'Maria Lopez', 'Chris Nguyen']);
    assert.equal(names.length, 9, 'nine people: five saved records collapse to four, five not saved');
    const text = await bookText(t);
    assert.match(text, /\$1,620\.00/, 'Sam: two paid invoices');
    assert.match(text, /Rob Klein/, 'Christmas shop order with no record shows up');
    assert.doesNotMatch(text, /Walk-in/, 'walk-in register sales have no customer');
    assert.match(text, /Not saved/);
    // Search by phone in any format.
    await t.page.fill('#cb-search', '516 555 0133');
    const left = await t.page.$$eval('#cust-book-root .cb-tr:not(.cb-th) .cb-name strong', (n) => n.map((x) => x.textContent));
    assert.deepEqual(left, ['Rob Klein']);
    assert.equal(await t.page.evaluate(() => document.activeElement?.id), 'cb-search', 'typing keeps the cursor in the search box');
    // The old list of saved records is still there below.
    assert.ok(await t.page.$('[data-click="select-contact"][data-id="c1"]'));
    assert.deepEqual(await allWrites(t), [], 'looking writes nothing');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('reach out: quiet 60+ days, no recent note, sorted by spend; "I reached out" logs one note', async () => {
  const t = await openBook();
  try {
    await tab(t, 'reach');
    const names = await t.page.$$eval('#cust-book-root .cb-card > div:first-child strong', (n) => n.map((x) => x.textContent));
    assert.deepEqual(names, ['Maria Lopez', 'Chris Nguyen', 'Rob Klein']);
    const text = await bookText(t);
    assert.doesNotMatch(text, /Sam Rivera/, 'Sam sent a quote 3 days ago');
    assert.ok(await t.page.$('#cust-book-root a[href="mailto:maria%40lopezlandscaping.example"]'), 'Email opens your own mail app');
    await t.page.selectOption('#cust-book-root [data-cb-form="reached"][data-id="c2"] select', 'Phone');
    await t.page.click('#cust-book-root [data-cb-form="reached"][data-id="c2"] button');
    await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'customer_activities'));
    const notes = await t.writes('insert', 'customer_activities');
    assert.equal(notes.length, 1);
    const row = Array.isArray(notes[0].payload) ? notes[0].payload[0] : notes[0].payload;
    assert.equal(row.contact_id, 'c2'); assert.equal(row.channel, 'Phone');
    await t.page.waitForTimeout(300);
    const after = await t.page.$$eval('#cust-book-root .cb-card > div:first-child strong', (n) => n.map((x) => x.textContent));
    assert.deepEqual(after, ['Chris Nguyen', 'Rob Klein'], 'Maria leaves the list after the note');
    const other = (await allWrites(t)).filter((c) => !(c.op === 'insert' && c.table === 'customer_activities'));
    assert.deepEqual(other, [], 'nothing else is written');
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('quiet quotes, possible duplicates (never merged) and people not saved yet', async () => {
  const t = await openBook();
  try {
    await tab(t, 'quiet');
    let text = await bookText(t);
    const order = ['Tom Becker', 'Priya Shah', 'Dana Fox'].map((n) => text.indexOf(n));
    assert.ok(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], 'biggest quote first: ' + order);
    assert.match(text, /\$1,860\.00/);
    await tab(t, 'dups');
    text = await bookText(t);
    assert.match(text, /2 saved records share an email or phone/);
    assert.match(text, /Tommy Becker/); assert.match(text, /T\. Becker/);
    assert.match(text, /Nothing here is merged or deleted/);
    assert.equal(await t.page.$('#cust-book-root [data-click="delete-contact"]'), null, 'no delete button in the book');
    await tab(t, 'unsaved');
    const names = (await t.page.$$eval('#cust-book-root .cb-card > div:first-child strong', (n) => n.map((x) => x.textContent))).sort();
    assert.deepEqual(names, ['Chris Nguyen', 'Dana Fox', 'Jenna Walsh', 'Priya Shah', 'Rob Klein']);
    assert.deepEqual(await allWrites(t), []);
  } finally { await t.close(); }
});

test('"Save as customer" adds exactly one record with their name, email and phone, then opens it', async () => {
  const t = await openBook();
  try {
    await tab(t, 'unsaved');
    const key = await t.page.$eval('#cust-book-root .cb-card', (el) => el.querySelector('[data-cb="save"]').dataset.key);
    const who = await t.page.$eval(`#cust-book-root [data-cb="save"][data-key="${key}"]`, (b) => b.closest('.cb-card').querySelector('strong').textContent);
    await t.page.click(`#cust-book-root [data-cb="save"][data-key="${key}"]`);
    await t.page.waitForSelector('#crm-record');
    const ins = await t.writes('insert', 'customer_contacts');
    assert.equal(ins.length, 1);
    const row = Array.isArray(ins[0].payload) ? ins[0].payload[0] : ins[0].payload;
    assert.equal(row.full_name, who);
    assert.ok(row.email || row.phone);
    assert.deepEqual(Object.keys(row).sort(), ['email', 'full_name', 'organization', 'phone']);
    assert.match(await t.page.textContent('#crm-record h2'), new RegExp(who));
    assert.equal((await t.page.evaluate(() => window.__fake.calls.filter((c) => c.op === 'invoke'))).length, 0, 'no login account is made and nothing is emailed');
  } finally { await t.close(); }
});

test('customer page: spend, last order, last contact and every order from every place', async () => {
  const t = await openBook();
  try {
    await t.page.click('[data-click="select-contact"][data-id="c4"]');
    await t.page.waitForSelector('#cust-book-summary');
    await t.page.waitForFunction(() => /Christmas shop/.test(document.getElementById('cust-book-summary')?.innerText || ''));
    const text = await t.page.textContent('#cust-book-summary');
    assert.match(text, /Possible duplicate/); assert.match(text, /T\. Becker/);
    assert.match(text, /\$90\.00/, 'Christmas order found by phone');
    assert.match(text, /Nothing was merged/);
    await t.page.click('[data-click="clear-contact"]');
    await t.page.click('[data-click="select-contact"][data-id="c1"]');
    await t.page.waitForSelector('#cust-book-summary .cb-tiles');
    const sam = await t.page.textContent('#cust-book-summary');
    assert.match(sam, /\$1,620\.00/); assert.match(sam, /Website quote/); assert.match(sam, /Invoice PA-2026-000000101/);
    // The existing record page is still all there.
    assert.ok(await t.page.$('#crm-record [data-form="contact"]'));
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('when the Christmas shop is down, the book still loads and says totals may be low', async () => {
  const t = await harness.open({ tables: bookTables() });
  try {
    await t.go('contacts');
    await t.page.evaluate(() => window.PersenCustomerBook.reload());
    await t.page.waitForFunction(() => /didn't load/.test(document.getElementById('cust-book-root')?.innerText || ''));
    assert.match(await bookText(t), /Sam Rivera/);
  } finally { await t.close(); }
});

test('phone: the book fits the screen', async () => {
  const t = await openBook({ viewport: { width: 390, height: 844 } });
  try {
    const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(wide <= 1, 'page scrolls sideways by ' + wide + 'px');
    await tab(t, 'reach');
    const wide2 = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(wide2 <= 1, 'reach out scrolls sideways by ' + wide2 + 'px');
  } finally { await t.close(); }
});
