// Persen Growth planning logic (marketing-growth.js). Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const G = require('../marketing-growth.js');

test('selling moments: open now vs coming soon, in start order', () => {
  const m = G.moments(new Date(2026, 11, 9), { days: 60 });
  assert.equal(m[0].key, 'xmas-cutoff');
  assert.equal(m[0].status, 'now');
  assert.equal(m[0].dateLabel, 'Dec 12');
  assert.ok(m.some((x) => x.key === 'spring-teams' && x.status === 'soon'), 'teams are reached weeks ahead');
  assert.ok(!m.some((x) => x.key === 'holiday-guide'), 'past moments drop off');
  for (let i = 1; i < m.length; i++) assert.ok(m[i - 1].start <= m[i].start);
});

test('moving holidays are computed per year', () => {
  const y = G.yearMoments(2027);
  const byKey = Object.fromEntries(y.map((x) => [x.key, x.date]));
  assert.equal(G.ymd(byKey['small-business']), '2027-11-27', 'Saturday after Thanksgiving');
  assert.equal(G.ymd(byKey.mothers), '2027-05-09');
  assert.equal(G.ymd(byKey.fathers), '2027-06-20');
});

test('rewards season ending soon becomes a moment', () => {
  assert.equal(G.rewardsMoment(new Date(2027, 4, 1), { end: '2027-06-01' }).length, 1);
  assert.equal(G.rewardsMoment(new Date(2026, 11, 9), { end: '2027-06-01' }).length, 0);
});

const ctx = () => {
  const today = '2026-12-09';
  return {
    contacts: [
      { id: 'a', full_name: 'Dana Lee', email: 'dana@x.org', phone: '631-555-0177', organization: 'Rocky Point FC', tags: 'rewards' },
      { id: 'b', full_name: 'Sam Rivera', email: 'sam@x.com', tags: '' },
      { id: 'c', full_name: 'Old Customer', email: 'old@x.com', tags: '' },
    ],
    invoices: [
      { id: 'i1', document_type: 'Invoice', contact_id: 'a', status: 'Paid' },
      { id: 'i2', document_type: 'Invoice', customer_email: 'SAM@x.com', status: 'Paid' },
      { id: 'i3', document_type: 'Invoice', contact_id: 'c', status: 'Paid' },
      { id: 'e1', document_type: 'Estimate', status: 'Sent', customer_name: 'Pat Smith', customer_email: 'pat@x.com', created_at: '2026-12-01T10:00:00Z' },
    ],
    payments: [
      { invoice_id: 'i1', amount: 260, received_on: '2026-11-01' },
      { invoice_id: 'i2', amount: 50, received_on: today },
      { invoice_id: 'i3', amount: 90, received_on: '2026-06-01' },
    ],
    quotes: [{ id: 'q', name: 'Jo Park', email: 'jo@x.com', status: 'New', created_at: '2026-12-01T10:00:00Z' }],
    isMember: (c) => /rewards/.test(c.tags),
    loyaltyFor: (c) => (c.id === 'a' ? { spend: 260, tier: { name: 'Silver' }, next: { name: 'Gold' }, toNext: 40 } : null),
  };
};

test('segments: rewards, close to tier, invite, win-back, teams, estimates, quotes', () => {
  const s = Object.fromEntries(G.segments(ctx(), new Date(2026, 11, 9)).map((x) => [x.key, x]));
  assert.deepEqual(s.rewards.people.map((p) => p.name), ['Dana Lee']);
  assert.deepEqual(s.close.people.map((p) => p.detail), ['$40 from Gold']);
  assert.deepEqual(s.invite.people.map((p) => p.name).sort(), ['Old Customer', 'Sam Rivera'], 'paying customers who have not joined');
  assert.deepEqual(s.winback.people.map((p) => p.name), ['Old Customer'], '90+ days since last payment');
  assert.deepEqual(s.teams.people.map((p) => p.name), ['Dana Lee']);
  assert.deepEqual(s.estimates.people.map((p) => p.name), ['Pat Smith']);
  assert.deepEqual(s.quotes.people.map((p) => p.name), ['Jo Park']);
});

test('personal messages fill the first name and build email/text links', () => {
  const p = { first: 'Dana', email: 'dana@x.org', phone: '(631) 555-0177' };
  const msg = { subject: 'Hi {first}', body: 'Hey {first}, thanks!' };
  assert.equal(G.fill(msg.body, p), 'Hey Dana, thanks!');
  assert.match(G.mailto(p, msg), /^mailto:dana%40x\.org\?subject=Hi%20Dana&body=Hey%20Dana%2C%20thanks!$/);
  assert.match(G.sms(p, msg), /^sms:6315550177\?&body=Hey%20Dana/);
  assert.equal(G.mailto({ first: 'X' }, msg), '');
});

test('social kit has a caption with hashtags, 3 stories and a short text', () => {
  const k = G.kit({ content: { headline: 'Gear up.', body: 'x '.repeat(200), button_label: 'Get a quote', button_url: 'https://persenapparel.com' } });
  assert.match(k.caption, /^Gear up\./);
  assert.match(k.caption, /#PersenApparel/);
  assert.equal(k.stories.length, 3);
  assert.ok(k.text.length <= 300);
});

test('after(): counts activity in the 7 days after a sent campaign only', () => {
  const sent = new Date(Date.now() - 10 * 86400000);
  const inWeek = new Date(sent.getTime() + 2 * 86400000).toISOString();
  const later = new Date(sent.getTime() + 9 * 86400000).toISOString();
  const r = G.after({ status: 'sent', scheduled_at: sent.toISOString() }, {
    quotes: [{ created_at: inWeek }, { created_at: later }],
    orders: [{ created_at: inWeek }], manualOrders: [], invoices: [{ created_at: inWeek }],
    payments: [{ amount: 120, received_on: inWeek.slice(0, 10) }], orderPayments: [],
  });
  assert.deepEqual(r, { quotes: 1, orders: 1, invoices: 1, paid: 120 });
  assert.equal(G.after({ status: 'draft' }, {}), null);
});
