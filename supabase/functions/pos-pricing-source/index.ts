// Command Center side of POS Settings. Reached only by the POS pos-settings function with a signed
// request (same signing key as the estimate bridge, separate "purpose"). Reads and saves the
// Quick Quote price list (cc_pricing 'settings') and checks the owner approval PIN (cc_pin_check,
// which locks for 15 minutes after 5 wrong tries). No browser ever calls this directly.
import { destinationKey, verifyDestinationRequest } from '../_shared/pos-estimate-destination.mjs';
import '../_shared/pos-settings-model.js';

const M = (globalThis as any).PersenPOSSettingsModel;
const project = 'https://icxeuhkqxxhdkfdappio.supabase.co';

Deno.serve(async req => {
 const reply = (status: number, body: unknown) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
 if (req.method !== 'POST' || !req.headers.has('X-Persen-Signature') || !req.headers.has('X-Persen-Timestamp')) {
  return reply(403, {error: 'Request denied'});
 }
 const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if (Deno.env.get('SUPABASE_URL') !== project || !serviceKey || !M) return reply(503, {error: 'Price list unavailable'});
 try {
  const raw = await req.text();
  if (raw.length > 120000) return reply(413, {error: 'Request too large'});
  const key = await destinationKey(project, serviceKey);
  if (!await verifyDestinationRequest(key, raw, req.headers)) return reply(403, {error: 'Request denied'});
  const body = JSON.parse(raw);
  if (body?.purpose !== 'pos-pricing-v1') return reply(400, {error: 'Invalid request'});
  const headers = {apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json'};
  const db = (path: string, options: RequestInit = {}) => fetch(project + '/rest/v1/' + path, {...options, headers: {...headers, ...(options.headers || {})}, redirect: 'error', signal: AbortSignal.timeout(8000)});
  const pinProblem = async (pin: unknown): Promise<string | null> => {
   if (typeof pin !== 'string' || !M.PIN.test(pin)) return 'Enter your 4 to 8 number PIN.';
   const res = await db('rpc/cc_pin_check', {method: 'POST', body: JSON.stringify({p_pin: pin})});
   if (!res.ok) throw new Error('PIN check failed');
   const msg = await res.json();
   return msg === null ? null : String(msg).slice(0, 120);
  };
  if (body.action === 'get') {
   const res = await db('cc_pricing?key=eq.settings&select=value,updated_at');
   if (!res.ok) throw new Error('Read failed');
   const rows = await res.json();
   const row = Array.isArray(rows) ? rows[0] : null;
   return reply(200, {ok: true, settings: row?.value ?? null, updated_at: row?.updated_at ?? null});
  }
  if (body.action === 'verify-pin') {
   const problem = await pinProblem(body.pin);
   return reply(200, problem ? {ok: false, error: problem} : {ok: true});
  }
  if (body.action === 'save-pricing') {
   let pricing;
   try { pricing = M.validatePricing(body.pricing); } catch (e) { return reply(400, {ok: false, error: (e as Error).message}); }
   const problem = await pinProblem(body.pin);
   if (problem) return reply(200, {ok: false, error: problem});
   const updated_at = new Date().toISOString();
   const res = await db('cc_pricing?on_conflict=key', {method: 'POST', headers: {Prefer: 'resolution=merge-duplicates,return=minimal'}, body: JSON.stringify({key: 'settings', value: pricing, updated_at})});
   if (!res.ok) throw new Error('Save failed');
   return reply(200, {ok: true, updated_at});
  }
  return reply(400, {error: 'Invalid request'});
 } catch {
  return reply(503, {error: 'Price list unavailable'});
 }
});
