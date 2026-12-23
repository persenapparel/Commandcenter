// Quote request details (quote-details.js): readable panel, pictures only from the customer's own folder.
// Run: node --test tests/quote-details.test.mjs   (no browser, no database)
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Q = require('../quote-details.js');
const safe = (x) => String(x ?? '').replace(/[&<>"']/g, (y) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[y]));
const UID = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const base = { id: 'q1', user_id: UID, name: 'cust@example.invalid', email: 'cust@example.invalid', category: 'Multiple apparel designs', quantity: 1, details: 'Quote requested for: 1 hoodie', created_at: '2026-12-23T01:03:01Z', status: 'New' };
// Same shape as the Dec 22 request: text only, nothing uploaded.
const textOnly = [{ size: 'XL', color: '#142a49', product: 'Full-Zip Hoodie', quantity: 1, blank_reference: 'Style to be confirmed', print_locations: ['front', 'leftSleeve', 'rightSleeve'], layers: { back: [], front: [{ font: 'manrope', text: 'EST. 2011', type: 'text' }, { font: 'script', text: 'Abuela', type: 'text' }], leftSleeve: [{ font: 'script', text: 'Noah', type: 'text' }], rightSleeve: [{ font: 'script', text: 'Chase', type: 'text' }] } }];

test('a text-only design reads as plain words, says no picture came, and shows no raw code', () => {
  const html = Q.panel({ ...base, design_summary: textOnly }, safe);
  assert.match(html, /1\. Full-Zip Hoodie · Size XL · Qty 1/);
  assert.match(html, /<b>Front:<\/b> “EST\. 2011”[\s\S]*“Abuela”/);
  assert.match(html, /<b>Left sleeve:<\/b> “Noah”/);
  assert.match(html, /<b>Right sleeve:<\/b> “Chase”/);
  assert.doesNotMatch(html, /Back:/, 'empty sides are left out');
  assert.match(html, /No picture came with this design/);
  assert.doesNotMatch(html, /"layers"|<pre/);
  assert.deepEqual(Q.pictureList({ ...base, design_summary: textOnly }), []);
});

test('an older request that had a picture says it was never saved', () => {
  const ds = [{ ...textOnly[0], layers: { front: [{ type: 'uploaded artwork', originalWidth: 800, originalHeight: 600 }] } }];
  const html = Q.panel({ ...base, design_summary: ds }, safe);
  assert.match(html, /a picture <span class="qd-muted">\(800×600 px\)/);
  assert.match(html, /never saved\. Ask them to email it/);
});

test('pictures show only from the customer\'s own folder in the right shape', () => {
  const files = [
    { kind: 'preview', side: 'front', path: `${UID}/k1/1-front-preview.png` },
    { kind: 'artwork', side: 'front', path: `${UID}/k1/1-front-art-1.webp` },
    { kind: 'artwork', side: 'front', path: `${OTHER}/k9/stolen.png` },
    { kind: 'artwork', side: 'front', path: `${UID}/../${OTHER}/x.png` },
    { kind: 'artwork', side: 'front', path: `${UID}/k1/page.svg` },
    { kind: 'artwork', side: 'front', path: 'https://evil.example/x.png' },
    { kind: 'artwork', side: 'front', path: `${UID}/k1/a"onerror="x.png` }
  ];
  const q = { ...base, design_summary: [{ ...textOnly[0], files }] };
  assert.deepEqual(Q.pictureList(q), [`${UID}/k1/1-front-preview.png`, `${UID}/k1/1-front-art-1.webp`]);
  const html = Q.panel(q, safe);
  assert.equal((html.match(/data-quote-img=/g) || []).length, 2);
  assert.match(html, /Preview · Front/);
  assert.match(html, /Their picture · Front/);
  assert.doesNotMatch(html, /No picture came/);
  assert.doesNotMatch(html, /evil|stolen|onerror/);
});

test('customer words are escaped', () => {
  const ds = [{ ...textOnly[0], product: '<b>Hoodie</b>', layers: { front: [{ type: 'text', text: '<img src=x onerror=alert(1)>', font: '"><script>' }] } }];
  const html = Q.panel({ ...base, details: '<script>alert(1)</script>', design_summary: ds }, safe);
  assert.doesNotMatch(html, /<script>|<img src=x|<b>Hoodie/);
});

test('jersey and form requests keep working', () => {
  const jersey = Q.panel({ ...base, category: 'Jersey Request', design_summary: { estimated_total: 480, players: [] } }, safe);
  assert.match(jersey, /Show the raw request data/);
  const form = Q.panel({ ...base, category: 'T-Shirts', design_summary: null }, safe);
  assert.match(form, /came from the quote form/);
  assert.deepEqual(Q.items(null), []);
  assert.equal(Q.validPath(`${UID}/k1/a.png`, null), false);
});
