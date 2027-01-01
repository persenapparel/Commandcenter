// Customer messages function (switched off). Run: node --test tests/customer-messages.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler, reviewEmail, readyText } from '../supabase/functions/cc-customer-message/handler.js';

const LINK = 'https://g.page/r/soundside-test/review';
function setup(envVars, { setting = { review: { enabled: true }, ready_text: { enabled: true } }, link = LINK, order = { id: 'w1', customer_phone: '631-555-0101', sms_consent: true }, sent = [] } = {}) {
  const calls = [], logged = [];
  const h = makeHandler({
    env: (n) => envVars[n],
    userFromAuth: async (a) => (a === 'Bearer owner' ? { id: 'u-owner' } : a === 'Bearer other' ? { id: 'u-other' } : null),
    isOwner: async (id) => id === 'u-owner',
    getSetting: async () => setting,
    getReviewLink: async () => link,
    getWebsiteOrder: async (id) => (order && id === order.id ? order : null),
    alreadySent: async (a, k, i) => sent.includes(a + ':' + k + ':' + i),
    logSent: async (...a) => { logged.push(a); sent.push(a[0] + ':' + a[1] + ':' + a[2]); },
    fetchImpl: async (url, opt) => { calls.push({ url, opt }); return { ok: true, json: async () => ({}) }; },
  });
  const call = (body, auth = 'Bearer owner') => h(new Request('https://x/fn', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify(body) }));
  return { call, calls, logged };
}
const ALL = { CUSTOMER_MESSAGES_ENABLED: 'true', RESEND_TRANSACTIONAL_API_KEY: 're_test', RESEND_RECEIPTS_FROM: 'Soundside <orders@example.com>', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM_NUMBER: '+16315550100' };
const review = { action: 'review', kind: 'invoice', id: 'i1', email: 'pat@example.com', name: 'Pat Doe' };

test('switched off by default: sends nothing even with senders set up', async () => {
  for (const env of [{}, { ...ALL, CUSTOMER_MESSAGES_ENABLED: 'yes' }, { RESEND_TRANSACTIONAL_API_KEY: 're_test' }]) {
    const t = setup(env);
    const r = await t.call(review);
    assert.equal((await r.json()).enabled, false);
    assert.equal(t.calls.length, 0); assert.equal(t.logged.length, 0);
  }
});
test('the Command Center switch must be on too', async () => {
  const t = setup(ALL, { setting: {} });
  assert.equal((await (await t.call(review)).json()).enabled, false);
  assert.equal(t.calls.length, 0);
});
test('owner only', async () => {
  const t = setup(ALL);
  assert.equal((await t.call(review, 'Bearer other')).status, 403);
  assert.equal((await t.call(review, '')).status, 403);
  assert.equal(t.calls.length, 0);
});
test('review email goes once per order, with the Google link', async () => {
  const t = setup(ALL);
  assert.equal((await (await t.call(review)).json()).sent, true);
  assert.equal(t.calls.length, 1);
  const body = JSON.parse(t.calls[0].opt.body);
  assert.deepEqual(body.to, ['pat@example.com']); assert.match(body.text, /Hi Pat,/); assert.match(body.text, /g\.page/);
  assert.equal((await (await t.call(review)).json()).reason, 'already_sent');
  assert.equal(t.calls.length, 1);
});
test('review refuses a link that is not Google and skips a bad email', async () => {
  const t = setup(ALL, { link: 'https://evil.example.com/review' });
  assert.equal((await t.call(review)).status, 409);
  const t2 = setup(ALL);
  assert.equal((await (await t2.call({ ...review, email: 'nope' })).json()).reason, 'no_email');
  assert.equal(t.calls.length + t2.calls.length, 0);
});
test('ready text only for website orders where the customer said yes to texts', async () => {
  const t = setup(ALL);
  assert.equal((await (await t.call({ action: 'ready_text', kind: 'invoice', id: 'i1' })).json()).reason, 'no_consent');
  const t2 = setup(ALL, { order: { id: 'w1', customer_phone: '6315550101', sms_consent: false } });
  assert.equal((await (await t2.call({ action: 'ready_text', kind: 'website', id: 'w1' })).json()).reason, 'no_consent');
  const t3 = setup(ALL);
  assert.equal((await (await t3.call({ action: 'ready_text', kind: 'website', id: 'w1', label: 'W-12' })).json()).sent, true);
  assert.equal(t3.calls.length, 1); assert.match(t3.calls[0].url, /api\.twilio\.com/);
  assert.match(decodeURIComponent(t3.calls[0].opt.body), /To=\+16315550101/);
  assert.equal(t.calls.length + t2.calls.length, 0);
});
test('message wording', () => {
  assert.match(readyText('W-12'), /ready for pickup\. Reply STOP to stop texts\.$/);
  assert.ok(readyText('x'.repeat(300)).length <= 160);
  const m = reviewEmail('', LINK);
  assert.match(m.text, /^Hi,/); assert.match(m.html, /Leave a Google review/);
});
