import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

// Offline: fake network and fake databases. Checks the POS Settings bridge end to end.
const require = createRequire(import.meta.url);
globalThis.PersenPOSSettingsModel = require('../pos-settings-model.js');
const POS = 'https://naaqcspvbntzdtwuchrr.supabase.co';
const CC = 'https://icxeuhkqxxhdkfdappio.supabase.co';
const origin = 'https://pos.persenapparel.com';
const shared = 'b2'.repeat(32);
const env = {SUPABASE_URL: POS, SUPABASE_ANON_KEY: 'mock-pos-anon', SUPABASE_SERVICE_ROLE_KEY: 'mock-pos-service'};
let handler;
globalThis.Deno = {env: {get: name => env[name]}, serve: h => {handler = h;}};
await import('../../supabase/functions/pos-settings/index.ts');
const settingsFn = handler;
await import('../../supabase/functions/pos-pricing-source/index.ts');
const sourceFn = handler;

const db = {pricing: null, site: new Map(), pinTries: 0, locked: false, admin: true, writes: 0};
const GOOD = '24680';
globalThis.fetch = async (input, options = {}) => {
 const url = new URL(input);
 const {pathname} = url, project = url.origin;
 const h = options.headers || {};
 const bearer = h.Authorization;
 const body = options.body ? JSON.parse(options.body) : undefined;
 if (pathname === '/rest/v1/rpc/pos_estimate_destination_key') {
  assert.equal(bearer, 'Bearer mock-' + (project === POS ? 'pos' : 'cc') + '-service');
  return Response.json(shared);
 }
 if (project === POS && pathname === '/rest/v1/rpc/is_persen_admin') {
  assert.equal(h.apikey, 'mock-pos-anon');
  return bearer === 'Bearer owner-token' ? Response.json(db.admin) : Response.json({message: 'JWT expired'}, {status: 401});
 }
 if (project === CC && pathname === '/functions/v1/pos-pricing-source') {
  assert.ok(h['X-Persen-Signature']); assert.equal(bearer, undefined);
  env.SUPABASE_URL = CC; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-cc-service';
  try { return await sourceFn(new Request(url, options)); }
  finally { env.SUPABASE_URL = POS; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-pos-service'; }
 }
 if (project === CC && pathname === '/rest/v1/rpc/cc_pin_check') {
  assert.equal(bearer, 'Bearer mock-cc-service');
  if (db.locked) return Response.json('Too many wrong PINs. Try again in 15 min.');
  if (body.p_pin === GOOD) { db.pinTries = 0; return Response.json(null); }
  if (++db.pinTries >= 5) { db.locked = true; return Response.json('Wrong PIN. Locked for 15 minutes.'); }
  return Response.json('Wrong PIN.');
 }
 if (project === CC && pathname === '/rest/v1/cc_pricing') {
  assert.equal(bearer, 'Bearer mock-cc-service');
  if (options.method === 'POST') { assert.equal(body.key, 'settings'); db.pricing = body.value; db.writes++; return new Response(null, {status: 201}); }
  return Response.json(db.pricing ? [{value: db.pricing, updated_at: '2026-12-10T00:00:00Z'}] : []);
 }
 if (project === POS && pathname === '/rest/v1/site_content') {
  assert.equal(bearer, 'Bearer mock-pos-service');
  assert.equal(options.method, 'POST'); db.site.set(body.key, body.value); db.writes++;
  return new Response(null, {status: 201});
 }
 throw new Error('Unexpected request ' + url);
};

const call = async (payload, {token = 'owner-token', from = origin, method = 'POST'} = {}) => {
 const res = await settingsFn(new Request(POS + '/functions/v1/pos-settings', {method, headers: {origin: from, 'content-type': 'application/json', ...(token ? {authorization: 'Bearer ' + token} : {})}, body: method === 'POST' ? JSON.stringify(payload) : undefined}));
 return {status: res.status, body: res.status === 204 ? null : await res.json(), headers: res.headers};
};

test('refuses other websites, missing sign-in and non-owner accounts', async () => {
 assert.equal((await call({action: 'pricing'}, {from: 'https://evil.example'})).status, 403);
 assert.equal((await call({action: 'pricing'}, {token: ''})).status, 401);
 assert.equal((await call({action: 'pricing'}, {token: 'expired-token'})).status, 401);
 db.admin = false;
 assert.equal((await call({action: 'pricing'})).status, 403);
 db.admin = true;
 const pre = await call(null, {method: 'OPTIONS'});
 assert.equal(pre.status, 204); assert.equal(pre.headers.get('access-control-allow-origin'), origin);
});

test('reads the Command Center price list (empty means starting prices)', async () => {
 const r = await call({action: 'pricing'});
 assert.deepEqual(r, {status: 200, body: {ok: true, settings: null, updated_at: null}, headers: r.headers});
});

test('wrong PIN saves nothing; lock after 5 tries is reported', async () => {
 const before = db.writes;
 let r = await call({action: 'save', pin: '1111', register: {quickAmounts: [5]}});
 assert.equal(r.status, 403); assert.equal(r.body.error, 'Wrong PIN.');
 r = await call({action: 'save', pin: '1111', pricing: {garments: [{name: 'Tee', cost: 4}]}});
 assert.equal(r.status, 403);
 assert.equal(db.writes, before); assert.equal(db.site.size, 0); assert.equal(db.pricing, null);
 for (let i = 0; i < 3; i++) r = await call({action: 'save', pin: '1111', register: {}});
 assert.match(r.body.error, /Locked for 15 minutes/);
 r = await call({action: 'save', pin: GOOD, register: {}});
 assert.match(r.body.error, /Too many wrong PINs/);
 db.locked = false; db.pinTries = 0;
});

test('bad input is refused before the PIN is tried', async () => {
 const tries = db.pinTries;
 assert.equal((await call({action: 'save', pin: '12', register: {}})).status, 400);
 assert.equal((await call({action: 'save', pin: GOOD})).status, 400);
 assert.equal((await call({action: 'save', pin: GOOD, register: 'x'})).status, 400);
 assert.equal((await call({action: 'save', pin: GOOD, pricing: {garments: [{cost: 1}]}})).status, 400);
 assert.equal((await call({action: 'nope'})).status, 400);
 assert.equal(db.pinTries, tries);
});

test('right PIN saves register settings and the price list', async () => {
 let r = await call({action: 'save', pin: GOOD, register: {quickAmounts: ['12.50', 5], autoLockMinutes: 4, features: {preorders: false}}});
 assert.equal(r.status, 200); assert.equal(r.body.ok, true);
 const saved = JSON.parse(db.site.get('pos_settings_v1'));
 assert.deepEqual(saved.quickAmounts, [5, 12.5]); assert.equal(saved.autoLockMinutes, 4); assert.equal(saved.features.preorders, false);
 assert.deepEqual(r.body.register, saved);
 r = await call({action: 'save', pin: GOOD, pricing: {garments: [{id: 'tee', name: 'T-shirt', cost: 4.25}]}});
 assert.equal(r.status, 200); assert.equal(r.body.pricing_saved, true);
 assert.equal(db.pricing.garments[0].cost, 4.25);
 r = await call({action: 'pricing'});
 assert.equal(r.body.settings.garments[0].cost, 4.25);
});

test('the Command Center side refuses unsigned, wrong-purpose and stale requests', async () => {
 env.SUPABASE_URL = CC; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-cc-service';
 try {
  const {destinationHeaders, destinationKey} = await import('../../supabase/functions/_shared/pos-estimate-destination.mjs');
  const send = async (payload, headers) => (await sourceFn(new Request(CC + '/functions/v1/pos-pricing-source', {method: 'POST', headers, body: JSON.stringify(payload)}))).status;
  assert.equal(await send({purpose: 'pos-pricing-v1', action: 'get'}, {'content-type': 'application/json'}), 403);
  const key = await destinationKey(CC, 'mock-cc-service');
  const sign = async (p, ts) => destinationHeaders(key, JSON.stringify(p), ts);
  assert.equal(await send({action: 'get'}, await sign({action: 'get'})), 400, 'purpose required');
  const old = String(Date.now() - 5 * 60000);
  assert.equal(await send({purpose: 'pos-pricing-v1', action: 'get'}, await sign({purpose: 'pos-pricing-v1', action: 'get'}, old)), 403);
  const p = {purpose: 'pos-pricing-v1', action: 'get'};
  const hd = await sign(p);
  assert.equal(await send({...p, action: 'verify-pin', pin: GOOD}, hd), 403, 'signature covers the body');
  assert.equal(await send(p, hd), 200);
 } finally { env.SUPABASE_URL = POS; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-pos-service'; }
});
