// POS Settings (owner only). The signed-in POS admin account can read the Quick Quote price list
// from Command Center and save register settings and prices. Every save needs the owner approval
// PIN, which Command Center checks (5 wrong tries locks it for 15 minutes). The browser never gets
// a service key or the signing key.
import '../_shared/pos-settings-model.js';
import { destinationHeaders, destinationKey } from '../_shared/pos-estimate-destination.mjs';

const M = (globalThis as any).PersenPOSSettingsModel;
const POS = 'https://naaqcspvbntzdtwuchrr.supabase.co';
const LIVE_CC = 'https://icxeuhkqxxhdkfdappio.supabase.co';
const LIVE_REGISTER = 'https://pos.persenapparel.com';
const env = (name: string) => Deno.env.get(name) || '';

async function call(url: string, opts: RequestInit) {
 const res = await fetch(url, {...opts, redirect: 'error', signal: AbortSignal.timeout(12000)});
 if (!res.ok) throw new Error('Remote request rejected');
 return await res.json();
}

Deno.serve(async req => {
 const origin = req.headers.get('origin') || '';
 const allowed = origin === LIVE_REGISTER || (!!env('POS_SETTINGS_ALLOWED_ORIGIN') && origin === env('POS_SETTINGS_ALLOWED_ORIGIN'));
 const headers: Record<string, string> = {'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Vary': 'Origin'};
 if (allowed) {
  headers['Access-Control-Allow-Origin'] = origin;
  headers['Access-Control-Allow-Headers'] = 'authorization, apikey, content-type, x-client-info';
  headers['Access-Control-Allow-Methods'] = 'POST, OPTIONS';
 }
 const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), {status, headers});
 if (!allowed) return reply(403, {error: 'Origin denied'});
 if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers});
 if (req.method !== 'POST') return reply(405, {error: 'Method denied'});
 const anon = env('SUPABASE_ANON_KEY'), service = env('SUPABASE_SERVICE_ROLE_KEY');
 if (env('SUPABASE_URL') !== POS || !anon || !service || !M) return reply(503, {error: 'Settings are unavailable'});
 const auth = req.headers.get('authorization') || '';
 if (!/^Bearer [A-Za-z0-9._-]+$/.test(auth)) return reply(401, {error: 'Sign in first'});
 let body;
 try { const raw = await req.text(); if (raw.length > 120000) return reply(413, {error: 'Too large'}); body = JSON.parse(raw); } catch { return reply(400, {error: 'Invalid request'}); }
 if (!body || typeof body !== 'object') return reply(400, {error: 'Invalid request'});

 // Only the POS owner account (admin_users) may use Settings.
 try {
  const admin = await call(POS + '/rest/v1/rpc/is_persen_admin', {method: 'POST', headers: {apikey: anon, Authorization: auth, 'Content-Type': 'application/json'}, body: '{}'});
  if (admin !== true) return reply(403, {error: 'Only the owner account can change POS settings'});
 } catch { return reply(401, {error: 'Sign in again'}); }

 const source = async (payload: Record<string, unknown>) => {
  const text = JSON.stringify({purpose: 'pos-pricing-v1', ...payload});
  const key = await destinationKey(POS, service);
  return call(LIVE_CC + '/functions/v1/pos-pricing-source', {method: 'POST', headers: await destinationHeaders(key, text), body: text});
 };

 if (body.action === 'pricing') {
  try {
   const r = await source({action: 'get'});
   if (!r?.ok) throw new Error('bad');
   return reply(200, {ok: true, settings: r.settings ?? null, updated_at: r.updated_at ?? null});
  } catch { return reply(503, {error: 'Could not reach Command Center prices'}); }
 }

 if (body.action === 'save') {
  if (typeof body.pin !== 'string' || !M.PIN.test(body.pin)) return reply(400, {error: 'Enter your 4 to 8 number PIN.'});
  let register = null, pricing = null;
  try {
   if (body.register !== undefined) register = M.validateSettings(body.register);
   if (body.pricing !== undefined) pricing = M.validatePricing(body.pricing);
  } catch (e) { return reply(400, {error: (e as Error).message}); }
  if (!register && !pricing) return reply(400, {error: 'Nothing to save'});
  let check;
  try {
   check = pricing ? await source({action: 'save-pricing', pin: body.pin, pricing}) : await source({action: 'verify-pin', pin: body.pin});
  } catch { return reply(503, {error: 'Could not reach Command Center to check your PIN. Nothing was saved.'}); }
  if (!check?.ok) return reply(403, {error: check?.error || 'Wrong PIN.'});
  if (register) {
   try {
    const res = await fetch(POS + '/rest/v1/site_content?on_conflict=key', {
     method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
     headers: {apikey: service, Authorization: 'Bearer ' + service, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal'},
     body: JSON.stringify({key: M.SETTINGS_KEY, value: JSON.stringify(register), updated_at: new Date().toISOString()}),
    });
    if (!res.ok) throw new Error('write');
   } catch {
    return reply(503, {error: pricing ? 'Prices were saved, but the register settings were not. Try again.' : 'Could not save the register settings. Try again.'});
   }
  }
  return reply(200, {ok: true, register, pricing_saved: !!pricing});
 }
 return reply(400, {error: 'Invalid request'});
});
