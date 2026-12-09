// Persen Rewards tier math (loyalty.js). Pure, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
const require = createRequire(import.meta.url);
const L = require('../loyalty.js');

test('seasons are 9 months long, back to back from Sep 1 2026', () => {
  assert.deepEqual([L.season('2026-12-09').start, L.season('2026-12-09').end], ['2026-09-01', '2027-06-01']);
  assert.equal(L.season('2027-05-31').start, '2026-09-01');
  assert.equal(L.season('2027-06-01').start, '2027-06-01');
  assert.equal(L.season('2027-06-01').end, '2028-03-01');
  assert.equal(L.season('2026-08-31').start, '2025-12-01', 'dates before the anchor step backwards');
  assert.equal(L.season('2026-12-09').resets, 'Jun 1, 2027');
});

test('tiers: Insider $75, Silver $150, Gold $300', () => {
  assert.equal(L.status(0).tier, null);
  assert.equal(L.status(74.99).tier, null);
  assert.equal(L.status(74.99).next.name, 'Insider');
  assert.equal(L.status(75).tier.name, 'Insider');
  const s = L.status(120);
  assert.equal(s.tier.name, 'Insider'); assert.equal(s.next.name, 'Silver'); assert.equal(s.toNext, 30); assert.equal(s.progress, 0.6);
  assert.equal(L.status(300).tier.name, 'Gold'); assert.equal(L.status(300).next, null); assert.equal(L.status(999).progress, 1);
  assert.ok(L.status(300).perks.some((p) => /15% off/.test(p)));
});

test('only payments inside the current season count', () => {
  const s = L.season('2026-12-09');
  const rows = [{ amount: 100, date: '2026-09-01' }, { amount: 50, date: '2026-08-31' }, { amount: 40, date: '2027-06-01' }, { amount: '25.50', date: '2026-12-08T18:00:00' }, { amount: -10, date: '2026-10-01' }, { amount: 'x', date: '2026-10-01' }];
  assert.equal(L.seasonSpend(rows, s), 125.5);
});

test('phone and email keys normalize formatting', () => {
  assert.equal(L.phoneKey('+1 (631) 555-0100'), '6315550100');
  assert.equal(L.phoneKey('555-0100'), '');
  assert.equal(L.emailKey('  Sam@Example.COM '), 'sam@example.com');
});

test('the POS copy of loyalty.js is identical when present', () => {
  const pos = new URL('../pos/loyalty.js', import.meta.url);
  if (!fs.existsSync(pos)) return;
  assert.equal(fs.readFileSync(pos, 'utf8'), fs.readFileSync(new URL('../loyalty.js', import.meta.url), 'utf8'));
});

test('membership is the "rewards" tag on the customer record', () => {
  assert.equal(L.isMember({ tags: 'team, Rewards' }), true);
  assert.equal(L.isMember({ tags: 'team, rewardsplus' }), false);
  assert.equal(L.isMember({ tags: null }), false);
  assert.equal(L.withMembership('team', true), 'team, rewards');
  assert.equal(L.withMembership('team, rewards', true), 'team, rewards');
  assert.equal(L.withMembership('team, Rewards, vip', false), 'team, vip');
  assert.equal(L.withMembership('', true), 'rewards');
});
