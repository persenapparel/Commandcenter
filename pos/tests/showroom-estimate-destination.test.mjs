import test from 'node:test';
import assert from 'node:assert/strict';
import {destinationHeaders} from '../../supabase/functions/_shared/pos-estimate-destination.mjs';

const POS = 'https://naaqcspvbntzdtwuchrr.supabase.co';
const CC = 'https://icxeuhkqxxhdkfdappio.supabase.co';
const origin = 'https://pos.persenapparel.com';
const fixtures = Array.from({length: 6}, (_, i) => '00000000-0000-4000-8000-00000000000' + (i + 1));
const [register, staff, owner, shift, requestId, documentId] = fixtures;
const shared = 'a1'.repeat(32);
const records = new Map();
const env = {SUPABASE_URL: POS, SUPABASE_ANON_KEY: 'mock-pos-anon', SUPABASE_SERVICE_ROLE_KEY: 'mock-pos-service'};
let capturedHandler, gate = true, approvals = 0, confirmed = 0, writes = 0;
globalThis.Deno = {env: {get: name => env[name]}, serve: handler => {capturedHandler = handler;}};
await import('../../supabase/functions/pos-showroom-estimate/index.ts');
const cashier = capturedHandler;
await import('../../supabase/functions/pos-estimate-destination/index.ts');
const destination = capturedHandler;

globalThis.fetch = async (input, options) => {
 const url = new URL(input);
 const {pathname, origin: project} = url;
 const bearer = options.headers.Authorization;
 const body = options.body ? JSON.parse(options.body) : undefined;
 if (pathname === '/rest/v1/rpc/pos_estimate_destination_key') {
  assert.equal(bearer, 'Bearer mock-' + (project === POS ? 'pos' : 'cc') + '-service');
  return Response.json(shared);
 }
 if (project === CC && pathname === '/functions/v1/pos-estimate-destination') {
  assert.ok(options.headers['X-Persen-Signature']);
  assert.equal(bearer, undefined);
  env.SUPABASE_URL = CC;
  env.SUPABASE_SERVICE_ROLE_KEY = 'mock-cc-service';
  try { return await destination(new Request(url, options)); }
  finally { env.SUPABASE_URL = POS; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-pos-service'; }
 }
 if (project === CC && pathname === '/rest/v1/business_invoices') {
  assert.equal(bearer, 'Bearer mock-cc-service');
  if (url.searchParams.has('limit')) return Response.json([]);
  if (options.method === 'POST') {
   writes++;
   assert.equal(body.document_type, body.invoice_number.startsWith('INV-') ? 'Invoice' : 'Estimate');
   assert.equal(body.status, 'Draft');
   if (!records.has(body.invoice_number)) records.set(body.invoice_number, {...body, id: documentId, created_at: '2026-12-06T14:00:00Z'});
   return new Response(null, {status: 201});
  }
  return Response.json([records.get(url.searchParams.get('invoice_number').slice(3))].filter(Boolean));
 }
 if (project === POS && pathname === '/rest/v1/rpc/pos_estimate_recovery_status') return Response.json({state: 'clear'});
 if (project === POS && pathname === '/rest/v1/rpc/pos_estimate_register_enabled') return Response.json(gate);
 if (project === POS && pathname === '/rest/v1/rpc/pos_estimate_approve') {
  approvals++;
  assert.equal(bearer, 'Bearer fixture.user.jwt');
  if (!gate || body.p_owner_badge !== 'owner-badge' || body.p_owner_pin !== 'owner-pin') return Response.json({approved: false});
  return Response.json({approved: true, request_id: body.p_request, register_id: register, owner_id: owner,
   staff_id: staff, role: 'owner', details_sha256: body.p_details_sha256, document_kind: body.p_document_kind ?? 'Estimate'});
 }
 if (project === POS && pathname === '/rest/v1/rpc/pos_estimate_mark_confirmed') {
  assert.equal(bearer, 'Bearer mock-pos-service');
  assert.ok(records.has(body.p_number));
  confirmed++;
  return Response.json(true);
 }
 throw new Error('Unexpected fetch to ' + pathname);
};

test('production estimate crosses projects only after fresh owner approval and saves once', async () => {
 const proof = {shift_id: shift, shift_secret: 'c'.repeat(64), register_id: register};
 const estimate = {customer_name: 'Synthetic customer', customer_email: 'fixture@example.invalid', customer_phone: '555-010-2200',
  items: [{name: 'Test item', qty: 2, unit_cents: 1300}]};
 const send = body => cashier(new Request(origin, {method: 'POST',
  headers: {Origin: origin, Authorization: 'Bearer fixture.user.jwt'}, body: JSON.stringify({...proof, ...body})}));
 gate = false;
 const disabled = await (await send({action: 'status'})).json();
 assert.equal(disabled.register_features.estimate, false);
 gate = true;
 const available = await (await send({action: 'status'})).json();
 assert.deepEqual(available.register_features, {estimate: true, invoice: true});
 const payload = {action: 'save', request_id: requestId, estimate, print: false, owner_badge: 'owner-badge', owner_pin: 'owner-pin'};
 assert.equal((await send({...payload, owner_pin: 'wrong-pin'})).status, 403);
 assert.equal((await send({...payload, document_kind: 'Invoice', print: true})).status, 403, 'register invoices are never printed for customers');
 assert.equal((await send({...payload, document_kind: 'Invoice', email: true})).status, 403, 'register invoices are never emailed to customers');
 assert.equal(records.size, 0);
 const first = await send(payload);
 assert.equal(first.status, 200);
 const result = await first.json();
 assert.equal(result.total_cents, 2600);
 assert.match(result.invoice_number, /^EST-POS-[A-F0-9]{48}$/);
 const retry = await send(payload);
 assert.equal(retry.status, 200);
 assert.deepEqual(await retry.json(), result);
 assert.equal(approvals, 3);
 assert.equal(confirmed, 2);
 assert.equal(records.size, 1);
 assert.equal(writes, 2);
});

test('production register invoice is saved to Command Center as a Draft invoice only', async () => {
 const proof = {shift_id: shift, shift_secret: 'c'.repeat(64), register_id: register};
 const estimate = {customer_name: 'Synthetic customer', customer_email: 'fixture@example.invalid', customer_phone: '555-010-2200',
  items: [{name: 'Custom tee', qty: 12, unit_cents: 2900}]};
 const send = body => cashier(new Request(origin, {method: 'POST',
  headers: {Origin: origin, Authorization: 'Bearer fixture.user.jwt'}, body: JSON.stringify({...proof, ...body})}));
 const invoiceRequest = '00000000-0000-4000-8000-0000000000aa';
 const payload = {action: 'save', request_id: invoiceRequest, document_kind: 'Invoice', estimate, print: false, owner_badge: 'owner-badge', owner_pin: 'owner-pin'};
 const res = await send(payload);
 assert.equal(res.status, 200);
 const out = await res.json();
 assert.equal(out.document_type, 'Invoice');
 assert.match(out.invoice_number, /^INV-POS-[A-F0-9]{48}$/);
 assert.equal(out.tracking_url, null);
 const row = records.get(out.invoice_number);
 assert.equal(row.document_type, 'Invoice'); assert.equal(row.status, 'Draft'); assert.equal(row.total, 348);
 const again = await send(payload);
 assert.deepEqual(await again.json(), out, 'retry returns the same invoice');
});

test('destination refuses a number that does not match the document kind', async () => {
 env.SUPABASE_URL = CC; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-cc-service';
 try {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(shared), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const post = async body => { const raw = JSON.stringify(body); return (await destination(new Request(CC + '/functions/v1/pos-estimate-destination', {method: 'POST', body: raw, headers: await destinationHeaders(key, raw)}))).status; };
  const estimate = {customer_name: 'X', customer_email: 'x@example.invalid', customer_phone: '555-010-0000', items: [{name: 'A', qty: 1, unit_cents: 100}]};
  assert.equal(await post({action: 'save', invoice_number: 'INV-POS-' + 'A'.repeat(48), estimate}), 400);
  assert.equal(await post({action: 'save', invoice_number: 'EST-POS-' + 'A'.repeat(48), document_kind: 'Invoice', estimate}), 400);
  assert.equal(await post({action: 'save', invoice_number: 'INV-' + 'A'.repeat(48), document_kind: 'Invoice', estimate}), 400);
 } finally { env.SUPABASE_URL = POS; env.SUPABASE_SERVICE_ROLE_KEY = 'mock-pos-service'; }
});

test('destination rejects requests with no signature, changed contents, or stale timestamps', async () => {
 env.SUPABASE_URL = CC;
 env.SUPABASE_SERVICE_ROLE_KEY = 'mock-cc-service';
 try {
  const endpoint = CC + '/functions/v1/pos-estimate-destination';
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(shared), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const known = '{"action":"status"}';
  const post = (body, headers) => destination(new Request(endpoint, {method: 'POST', body, headers}));
  assert.equal((await post(known)).status, 403);
  assert.equal((await post(known + ' ', await destinationHeaders(key, known))).status, 403);
  assert.equal((await post(known, await destinationHeaders(key, known, String(Date.now() - 70000)))).status, 403);
  assert.equal((await post(known, await destinationHeaders(key, known))).status, 200);
 } finally {
  env.SUPABASE_URL = POS;
  env.SUPABASE_SERVICE_ROLE_KEY = 'mock-pos-service';
 }
});
