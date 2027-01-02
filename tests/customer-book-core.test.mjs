// Customer book math (customer-book-core.js) on a small stand-in copy of the business. No database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const B = createRequire(import.meta.url)('../customer-book-core.js');

const NOW = new Date('2027-01-02T15:00:00Z').getTime();
const ago = (n) => new Date(NOW - n * 86400000).toISOString();
const data = () => ({
  contacts: [
    { id: 'c1', full_name: 'Ana Ortiz', email: 'Ana@Example.com ', phone: '(631) 555-0101', organization: 'Ortiz Landscaping', created_at: ago(200) },
    { id: 'c2', full_name: 'Ben Lee', email: 'ben@example.com', phone: '', created_at: ago(100) },
    { id: 'c3', full_name: 'Benjamin Lee', email: '', phone: '631.555.0202', created_at: ago(20) },
    { id: 'c4', full_name: 'Ben Lee', email: 'ben2@example.com', phone: '631-555-0202', created_at: ago(10) }
  ],
  invoices: [
    { id: 'i1', contact_id: 'c1', customer_name: 'Ana Ortiz', customer_email: 'ana@example.com', document_type: 'Invoice', status: 'Paid', total: 300, created_at: ago(120), invoice_number: 'PA-1' },
    { id: 'i2', customer_name: 'Ana O', customer_email: 'ANA@example.com', document_type: 'Invoice', status: 'Sent', total: 200, created_at: ago(90), invoice_number: 'PA-2' },
    { id: 'i3', customer_name: 'Cara Diaz', customer_email: 'cara@example.com', document_type: 'Invoice', status: 'Paid', total: 80, created_at: ago(5), invoice_number: 'PA-3' },
    { id: 'i4', customer_name: 'Dev Shah', customer_email: 'dev@example.com', document_type: 'Estimate', status: 'Sent', total: 900, created_at: ago(20), invoice_number: 'PA-E1' },
    { id: 'i5', customer_name: 'Eve Park', customer_email: 'eve@example.com', document_type: 'Estimate', status: 'Sent', total: 400, created_at: ago(30), invoice_number: 'PA-E2' },
    { id: 'i6', customer_name: 'Eve Park', customer_email: 'eve@example.com', document_type: 'Invoice', status: 'Paid', total: 400, source_estimate_id: 'i5', created_at: ago(25), invoice_number: 'PA-4' },
    { id: 'i7', customer_name: 'Void Guy', customer_email: 'void@example.com', document_type: 'Invoice', status: 'Void', total: 999, created_at: ago(5) },
    { id: 'i8', customer_name: 'Dee Draft', customer_email: 'dee@example.com', document_type: 'Invoice', status: 'Draft', total: 50, created_at: ago(3) }
  ],
  payments: [{ invoice_id: 'i1', amount: 300 }, { invoice_id: 'i2', amount: 50 }, { invoice_id: 'i3', amount: 80 }, { invoice_id: 'i6', amount: 400 }],
  quotes: [
    { id: 'q1', name: 'Fay Moss', email: 'fay@example.com', contact_phone: '', category: 'Team jerseys', quantity: 20, status: 'New', created_at: ago(14), design_summary: { estimated_total: 640 } },
    { id: 'q2', name: 'Cara Diaz', email: 'cara@example.com', category: 'Hoodies', quantity: 10, status: 'New', created_at: ago(12) },
    { id: 'q3', name: 'Gus New', email: 'gus@example.com', category: 'Hats', quantity: 5, status: 'New', created_at: ago(2) }
  ],
  orders: [
    { kind: 'christmas', id: 'x1', created: ago(70), name: 'Ben Lee', phone: '6315550202', email: '', total: 45, received: 45, status: 'Picked up', stage: 'done' },
    { kind: 'regorder', id: 'r1', created: ago(65), name: 'Hal Stone', phone: '', email: 'hal@example.com', total: 60, received: 0, status: 'Picked up', stage: 'done' },
    { kind: 'register', id: 'w1', created: ago(1), name: 'Walk-in customer', total: 20, received: 20, stage: 'done' },
    { kind: 'website', id: 'o1', created: ago(8), name: 'Ivy Cole', email: 'ivy@example.com', total: 30, received: 0, status: 'Cancelled', stage: 'cancelled' }
  ],
  activities: [{ id: 'a1', contact_id: 'c2', channel: 'Text', summary: 'Asked about spring order', occurred_at: ago(80) }],
  messages: []
});

test('people are matched by email (any case) and phone (any format), never by name alone', () => {
  const b = B.build(data(), { now: NOW });
  const ana = b.people.find((p) => p.contactIds.includes('c1'));
  assert.deepEqual(ana.orders.map((o) => o.id).sort(), ['i1', 'i2']);
  assert.equal(ana.name, 'Ana Ortiz', 'the saved record name wins');
  assert.equal(ana.spend, 350);
  assert.equal(ana.billed, 500);
  assert.equal(ana.owed, 150);
  assert.equal(ana.orderCount, 2);
  // Ben Lee (c2, email only) and Benjamin Lee (c3, phone) are NOT joined: no shared email or phone.
  const ben = b.people.find((p) => p.contactIds.includes('c2'));
  assert.deepEqual(ben.contactIds, ['c2']);
  // c3 and c4 share a phone, so they are one person with two saved records; the Christmas order by phone joins them.
  const benj = b.people.find((p) => p.contactIds.includes('c3'));
  assert.deepEqual(benj.contactIds.sort(), ['c3', 'c4']);
  assert.ok(benj.orders.some((o) => o.id === 'x1'));
});

test('void invoices, walk-in sales, cancelled orders and drafts are not spend', () => {
  const b = B.build(data(), { now: NOW });
  assert.equal(b.people.some((p) => p.emails.includes('void@example.com')), false);
  assert.equal(b.people.some((p) => /walk/i.test(p.name)), false);
  const ivy = b.people.find((p) => p.emails.includes('ivy@example.com'));
  assert.equal(ivy.orderCount, 0);
  const dee = b.people.find((p) => p.emails.includes('dee@example.com'));
  assert.equal(dee.orderCount, 0, 'an unpaid draft invoice is not an order yet');
  const hal = b.people.find((p) => p.emails.includes('hal@example.com'));
  assert.equal(hal.spend, 60, 'register orders are paid at the register');
});

test('reach out: bought before, quiet 60+ days, no note in 30 days, biggest spender first', () => {
  const b = B.build(data(), { now: NOW });
  const names = b.reachOut.map((r) => r.person.name);
  assert.deepEqual(names, ['Ana Ortiz', 'Hal Stone', 'Benjamin Lee']); // Benjamin's two records share a phone; the first saved name shows
  assert.match(b.reachOut[0].reason, /90 days/);
  // Cara ordered 5 days ago: not due.
  assert.equal(names.includes('Cara Diaz'), false);
  // A fresh note takes someone off the list.
  const d = data(); d.activities.push({ id: 'a2', contact_id: 'c1', channel: 'Text', summary: 'Checked in', occurred_at: ago(3) });
  assert.equal(B.build(d, { now: NOW }).reachOut.some((r) => r.person.name === 'Ana Ortiz'), false);
});

test('quiet quotes: old enough, not converted, no order after, biggest first', () => {
  const b = B.build(data(), { now: NOW });
  const ids = b.quietQuotes.map((q) => q.quote.id);
  assert.deepEqual(ids, ['i4', 'q1']); // Dev's $900 estimate, Fay's $640 quote
  assert.equal(ids.includes('i5'), false, 'estimate turned into an invoice');
  assert.equal(ids.includes('q3'), false, 'too new');
  assert.equal(ids.includes('q2'), false, 'Cara ordered after asking');
});

test('possible duplicates are listed, never merged into one record', () => {
  const b = B.build(data(), { now: NOW });
  const recs = b.duplicates.find((g) => g.kind === 'records');
  assert.deepEqual(recs.people[0].contactIds.sort(), ['c3', 'c4']);
  const same = b.duplicates.find((g) => g.kind === 'name');
  assert.equal(same.people.length, 2, 'two Ben Lees with different email/phone');
});

test('people with orders or quotes and no saved record are listed to save (an unpaid draft is neither)', () => {
  const b = B.build(data(), { now: NOW });
  const names = b.notSaved.map((p) => p.name).sort();
  assert.deepEqual(names, ['Cara Diaz', 'Dev Shah', 'Eve Park', 'Fay Moss', 'Gus New', 'Hal Stone']);
});

test('last contact uses notes, quotes, messages and orders', () => {
  const d = data(); d.messages.push({ id: 'm1', email: 'hal@example.com', name: 'Hal', created_at: ago(4) });
  const b = B.build(d, { now: NOW });
  const hal = b.people.find((p) => p.emails.includes('hal@example.com'));
  assert.equal(hal.daysSinceContact, 4);
  assert.equal(hal.lastContactKind, 'message');
  assert.equal(b.reachOut.some((r) => r.person === hal), false, 'a recent message means they are in touch');
});

test('helpers', () => {
  assert.equal(B.phoneOf('+1 (631) 555-0101'), '6315550101');
  assert.equal(B.phoneOf('555-0101'), '');
  assert.equal(B.emailOf(' A@B.co '), 'a@b.co');
  assert.equal(B.emailOf('not an email'), '');
  assert.equal(B.ago(0), 'today');
  assert.equal(B.ago(75), '2 months ago');
  assert.equal(B.prettyPhone('6315550101'), '(631) 555-0101');
});
