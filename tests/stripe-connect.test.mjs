// Stripe Connect handler (switched off). Run: node --test tests/stripe-connect.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../supabase/functions/cc-stripe-connect/handler.js';

function setup(envVars, client = { id: 'c1', business_name: 'Sample Bakery', contact_email: 'owner@example.com', stripe_account_id: null, charges_enabled: false }) {
  const calls = [], saved = [];
  const h = makeHandler({
    env: (n) => envVars[n],
    userFromAuth: async (a) => (a === 'Bearer owner' ? { id: 'u-owner' } : a === 'Bearer other' ? { id: 'u-other' } : null),
    isOwner: async (id) => id === 'u-owner',
    getClient: async (id) => (id === client.id ? client : null),
    saveClient: async (id, p) => { saved.push([id, p]); Object.assign(client, p); },
    fetchImpl: async (url, opt) => { calls.push({ url, opt }); const path = url.replace('https://api.stripe.com/v1', '');
      const data = path === '/accounts' ? { id: 'acct_TEST123456' } : path === '/account_links' ? { url: 'https://connect.stripe.com/setup/s/test' } : path.startsWith('/accounts/') ? { charges_enabled: true } : { url: 'https://checkout.stripe.com/c/test' };
      return { ok: true, json: async () => data }; },
  });
  const call = (body, auth = 'Bearer owner') => h(new Request('https://x/fn', { method: 'POST', headers: { Authorization: auth }, body: JSON.stringify(body) }));
  return { call, calls, saved, client };
}

test('switched off by default: answers enabled false and never calls Stripe', async () => {
  for (const env of [{}, { STRIPE_SECRET_KEY: 'sk_test_x' }, { STRIPE_CONNECT_ENABLED: 'true' }, { STRIPE_CONNECT_ENABLED: 'yes', STRIPE_SECRET_KEY: 'sk_test_x' }]) {
    const t = setup(env);
    const r = await t.call({ action: 'onboard', client_id: 'c1' });
    assert.deepEqual(await r.json(), { enabled: false, message: 'Stripe Connect is switched off.' });
    assert.equal(t.calls.length, 0); assert.equal(t.saved.length, 0);
  }
});

test('when on: owner only, Standard account, no platform fee', async () => {
  const t = setup({ STRIPE_CONNECT_ENABLED: 'true', STRIPE_SECRET_KEY: 'sk_test_x' });
  assert.equal((await t.call({ action: 'onboard', client_id: 'c1' }, 'Bearer other')).status, 403);
  assert.equal(t.calls.length, 0);
  const r = await (await t.call({ action: 'onboard', client_id: 'c1' })).json();
  assert.equal(r.url, 'https://connect.stripe.com/setup/s/test');
  assert.match(t.calls[0].opt.body, /type=standard/);
  assert.deepEqual(t.saved[0], ['c1', { stripe_account_id: 'acct_TEST123456' }]);
  assert.equal((await t.call({ action: 'checkout', client_id: 'c1', amount_cents: 5000 })).status, 409, 'no checkout before sign-up finishes');
  await t.call({ action: 'status', client_id: 'c1' });
  const c = await (await t.call({ action: 'checkout', client_id: 'c1', amount_cents: 5000, description: 'Deposit' })).json();
  assert.equal(c.url, 'https://checkout.stripe.com/c/test');
  const co = t.calls.at(-1);
  assert.equal(co.opt.headers['Stripe-Account'], 'acct_TEST123456', 'charge lands on the client account');
  for (const k of t.calls) assert.doesNotMatch(String(k.opt.body || ''), /application_fee/, 'no platform fee');
});
