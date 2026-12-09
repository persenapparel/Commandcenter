// POS-project owner-alerts edge function against fake databases and a fake email service. Nothing real is contacted.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const src = readFileSync(new URL('../supabase/functions/owner-alerts/index.ts', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'oa-')); writeFileSync(join(dir, 'f.mjs'), src);
const { handle, buildMessage } = await import(join(dir, 'f.mjs'));
const SECRET = 'a'.repeat(64), TOKEN = 't'.repeat(64);
const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const world = () => ({ christmas: [], quotes: [], orders: [], log: [], mails: [], fail: 0, failTo: null, storefrontDown: false, token: TOKEN, calls: [] });
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
function fake(w) {
  return async (url, init = {}) => {
    const u = new URL(url), m = init.method || 'GET'; w.calls.push(m + ' ' + u.host + u.pathname);
    if (u.host === 'api.resend.com') {
      const b = JSON.parse(init.body);
      if (w.fail > 0 && (!w.failTo || b.to[0] === w.failTo)) { w.fail--; return json({}, 500); }
      w.mails.push(b); return json({ id: 'em_' + w.mails.length });
    }
    if (u.host === 'icxeuhkqxxhdkfdappio.supabase.co') {
      assert.match(init.headers.apikey, /^sb_publishable_/, 'only the public key goes to the storefront');
      if (w.storefrontDown) return json({}, 500);
      if (JSON.parse(init.body).p_token !== TOKEN) return json({ message: 'forbidden' }, 401);
      return json({ quotes: w.quotes, orders: w.orders });
    }
    const p = u.pathname.replace('/rest/v1', ''), q = u.searchParams;
    if (p === '/rpc/owner_alert_check_secret') return json(JSON.parse(init.body).p_secret === SECRET);
    if (p === '/rpc/owner_alerts_recent_christmas') return json(w.christmas);
    if (p === '/rpc/owner_alert_storefront_token') return json(w.token);
    if (p === '/owner_alerts_log') {
      if (m === 'GET') { const ids = q.get('source_id').slice(4, -1).split(','); return json(w.log.filter((a) => ids.includes(a.source_id))); }
      if (m === 'POST') { const b = JSON.parse(init.body); if (w.log.some((a) => a.source === b.source && a.source_id === b.source_id)) return json([], 201); w.log.push({ ...b }); return json([b], 201); }
      if (m === 'PATCH') { const f = (k) => q.get(k)?.replace('eq.', ''); const hit = w.log.filter((a) => a.source === f('source') && a.source_id === f('source_id') && a.status === f('status') && (q.get('attempts') == null || String(a.attempts) === f('attempts'))); hit.forEach((a) => Object.assign(a, JSON.parse(init.body))); return json(hit); }
    }
    throw Error('unexpected ' + m + ' ' + url);
  };
}
const env = { SUPABASE_URL: 'https://naaqcspvbntzdtwuchrr.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'svc', RESEND_TRANSACTIONAL_API_KEY: 're_x', RESEND_RECEIPTS_FROM: 'Persen <orders@send.persenapparel.com>' };
const call = async (w, o = {}) => { const r = await handle(new Request('https://x/', { method: o.method || 'POST', headers: { 'x-owner-alert-secret': o.secret ?? SECRET }, body: o.body }), o.env || env, fake(w)); return { status: r.status, body: await r.json() }; };
let n = 0; const ok = (s) => console.log('  ✓', ++n, s);
const xmas = (i) => ({ id: uid(i), name: 'Jo', phone: '6315551234', total: 4500, method: 'venmo', fulfillment: 'pickup', items: 'Snow Hoodie M x1' });

{ const w = world(); assert.equal((await call(w, { secret: 'b'.repeat(64) })).status, 403); assert.equal((await call(w, { method: 'GET' })).status, 405); assert.equal(w.mails.length, 0); ok('wrong secret or method is refused'); }
{ const w = world(); w.christmas.push(xmas(1)); const r = await call(w, { env: { ...env, RESEND_TRANSACTIONAL_API_KEY: '' } }); assert.equal(r.status, 503); assert.equal(w.log.length, 0); ok('without the email key nothing is claimed'); }
{ const w = world(); w.christmas.push(xmas(1)); let r = await call(w);
  assert.deepEqual([r.body.attempted, r.body.sent, r.body.failed], [1, 1, 0]); assert.equal(w.mails.length, 1);
  assert.equal(w.mails[0].to[0], '6316440633@vtext.com'); assert.ok(w.mails[0].text.length <= 155);
  assert.match(w.mails[0].text, /^Persen: new Christmas order 00000000 - Jo, \$45\.00 Venmo, pickup\. Snow Hoodie M x1\. 6315551234$/);
  ok('a new Christmas order texts (631) 644-0633 once, no extra email');
  r = await call(w); assert.equal(w.mails.length, 1); ok('it is not texted again'); }
{ const w = world(); w.christmas.push(xmas(2)); w.log.push({ source: 'christmas', source_id: uid(2), status: 'existing', attempts: 0 }); await call(w); assert.equal(w.mails.length, 0); ok('orders from before install are never texted'); }
{ const w = world(); w.quotes.push({ id: uid(3), name: 'Ann', email: 'ann@example.com', category: 'Hoodies', quantity: 20 });
  w.orders.push({ id: uid(4), customer_name: 'Bo', customer_email: 'x', limited_item_title: 'Tee', item_subtotal: 50 });
  await call(w); const to = w.mails.map((m) => m.to[0]);
  assert.deepEqual(to, ['service@persenapparel.com', '6316440633@vtext.com', 'service@persenapparel.com', '6316440633@vtext.com']);
  assert.equal(w.mails[0].reply_to, 'ann@example.com'); assert.equal(w.mails[2].reply_to, undefined);
  ok('a website quote and order each email service@ and text the phone'); }
{ const w = world(); w.christmas.push(xmas(5)); w.fail = 99;
  for (let i = 0; i < 7; i++) await call(w);
  assert.equal(w.log[0].status, 'failed'); assert.equal(w.log[0].attempts, 5); ok('a failing text is retried, then stops after 5 tries');
  const w2 = world(); w2.christmas.push(xmas(6)); w2.fail = 1; await call(w2); await call(w2); assert.equal(w2.mails.length, 1); assert.equal(w2.log[0].status, 'sent'); ok('a temporary failure succeeds next run'); }
{ const w = world(); w.quotes.push({ id: uid(7), name: 'Cy', category: 'Tees' }); w.fail = 1; w.failTo = '6316440633@vtext.com';
  await call(w); assert.equal(w.log[0].status, 'sent'); assert.equal(w.mails.length, 1); ok('for website orders a failed text never blocks or repeats the email'); }
{ const w = world(); w.christmas.push(xmas(8)); w.storefrontDown = true; const r = await call(w);
  assert.equal(r.body.sent, 1); assert.match(r.body.problems.join(), /storefront/); ok('if the storefront is unreachable, Christmas texts still go out'); }
{ const w = world(); w.quotes.push({ id: uid(9), name: 'Dee' }); w.token = 'wrong'.repeat(10); const r = await call(w);
  assert.equal(w.mails.length, 0); assert.match(r.body.problems.join(), /storefront feed 401/); ok('a wrong storefront link token gets nothing'); }
{ const m = buildMessage('quote', { id: uid(10), name: '<script>x</script>\r\nBcc: a@b.c', category: 'Hats', details: '<img onerror=1>' });
  assert.ok(!m.html.includes('<script>') && !m.html.includes('<img')); assert.ok(!/[\r\n]/.test(m.subject + m.sms)); ok('customer text is escaped and cannot break subject or text'); }
{ const w = world(); w.christmas.push(xmas(11)); w.quotes.push({ id: uid(12), name: 'E' }); await call(w);
  assert.ok(w.calls.every((c) => !/holiday_shop|\/orders|quote_requests|customer_orders/.test(c) || c.includes('rpc'))); ok('it never touches order tables directly (read-only functions only)'); }
{ const w = world(); w.christmas.push(xmas(13)); const r = await call(w, { body: '{"test":true}' });
  assert.equal(r.body.test, 'sent'); assert.equal(w.mails.length, 1); assert.match(w.mails[0].text, /test alert/); assert.equal(w.log.length, 0, 'test does not touch orders');
  const w2 = world(); assert.equal((await call(w2, { secret: 'b'.repeat(64), body: '{"test":true}' })).status, 403); assert.equal(w2.mails.length, 0);
  ok('a test text needs the secret and sends exactly one text'); }
console.log(`owner-alerts: ${n} checks passed`);
