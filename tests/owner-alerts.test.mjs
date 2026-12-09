// POS-project owner-alerts edge function against fake databases, a fake email service and a fake
// phone-alert (ntfy) service. Nothing real is contacted.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const src = readFileSync(new URL('../supabase/functions/owner-alerts/index.ts', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'oa-')); writeFileSync(join(dir, 'f.mjs'), src);
const { handle, buildMessage } = await import(join(dir, 'f.mjs'));
const SECRET = 'a'.repeat(64), TOKEN = 't'.repeat(64);
const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const world = () => ({ christmas: [], quotes: [], orders: [], log: [], mails: [], pushes: [], mailFail: 0, pushFail: 0,
  storefrontDown: false, token: TOKEN, topic: 'persen-orders-0123456789abcdef', calls: [] });
const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
function fake(w) {
  return async (url, init = {}) => {
    const u = new URL(url), m = init.method || 'GET'; w.calls.push(m + ' ' + u.host + u.pathname);
    if (u.host === 'api.resend.com') { if (w.mailFail > 0) { w.mailFail--; return json({}, 500); } w.mails.push(JSON.parse(init.body)); return json({ id: 'em_' + w.mails.length }); }
    if (u.host === 'ntfy.sh') { assert.equal(u.pathname, '/' + w.topic); if (w.pushFail > 0) { w.pushFail--; return json({}, 500); } w.pushes.push({ title: init.headers.Title, body: init.body }); return json({ id: 'n' }); }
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
    if (p === '/rpc/owner_alert_push_topic') return json(w.topic);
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

{ const w = world(); assert.equal((await call(w, { secret: 'b'.repeat(64) })).status, 403); assert.equal((await call(w, { method: 'GET' })).status, 405); assert.equal(w.mails.length + w.pushes.length, 0); ok('wrong secret or method is refused'); }
{ const w = world(); w.christmas.push(xmas(1)); const r = await call(w, { env: { ...env, RESEND_TRANSACTIONAL_API_KEY: '' } }); assert.equal(r.status, 503); assert.equal(w.log.length, 0); ok('without the email key nothing is claimed'); }
{ const w = world(); w.christmas.push(xmas(1)); let r = await call(w);
  assert.deepEqual([r.body.attempted, r.body.sent, r.body.failed], [1, 1, 0]); assert.equal(w.mails.length, 0); assert.equal(w.pushes.length, 1);
  assert.equal(w.pushes[0].title, 'New Christmas order');
  assert.equal(w.pushes[0].body, 'Persen: new Christmas order 00000000 - Jo, $45.00 Venmo, pickup. Snow Hoodie M x1');
  ok('a new Christmas order sends one phone alert (no customer phone number), no extra email');
  r = await call(w); assert.equal(w.pushes.length, 1); ok('it is not sent again'); }
{ const w = world(); w.christmas.push(xmas(2)); w.log.push({ source: 'christmas', source_id: uid(2), status: 'existing', attempts: 0 }); await call(w); assert.equal(w.mails.length + w.pushes.length, 0); ok('orders from before install are never alerted'); }
{ const w = world(); w.quotes.push({ id: uid(3), name: 'Ann', email: 'ann@example.com', category: 'Hoodies', quantity: 20 });
  w.orders.push({ id: uid(4), customer_name: 'Bo', customer_email: 'x', limited_item_title: 'Tee', item_subtotal: 50 });
  await call(w); assert.deepEqual(w.mails.map((m) => m.to[0]), ['service@persenapparel.com', 'service@persenapparel.com']);
  assert.deepEqual(w.pushes.map((p) => p.title), ['New quote request', 'New order']);
  assert.equal(w.mails[0].reply_to, 'ann@example.com'); assert.equal(w.mails[1].reply_to, undefined);
  ok('a website quote and order each email service@ and alert the phone'); }
{ const w = world(); w.christmas.push(xmas(5)); w.pushFail = 99; for (let i = 0; i < 7; i++) await call(w);
  assert.equal(w.log[0].status, 'failed'); assert.equal(w.log[0].attempts, 5); ok('a failing phone alert is retried, then stops after 5 tries');
  const w2 = world(); w2.christmas.push(xmas(6)); w2.pushFail = 1; await call(w2); await call(w2); assert.equal(w2.pushes.length, 1); assert.equal(w2.log[0].status, 'sent'); ok('a temporary failure succeeds next run'); }
{ const w = world(); w.quotes.push({ id: uid(7), name: 'Cy', category: 'Tees' }); w.pushFail = 1;
  await call(w); assert.equal(w.log[0].status, 'sent'); assert.equal(w.mails.length, 1); await call(w); assert.equal(w.mails.length, 1);
  ok('for website orders a failed phone alert never blocks or repeats the email'); }
{ const w = world(); w.quotes.push({ id: uid(8), name: 'Dee' }); w.mailFail = 1; await call(w); assert.equal(w.log[0].status, 'failed'); await call(w); assert.equal(w.log[0].status, 'sent'); ok('a failed website email is retried'); }
{ const w = world(); w.christmas.push(xmas(9)); w.storefrontDown = true; const r = await call(w);
  assert.equal(r.body.sent, 1); assert.match(r.body.problems.join(), /storefront/); ok('if the storefront is unreachable, Christmas alerts still go out'); }
{ const w = world(); w.quotes.push({ id: uid(10), name: 'Eve' }); w.token = 'wrong'.repeat(10); const r = await call(w);
  assert.equal(w.mails.length, 0); assert.match(r.body.problems.join(), /storefront feed 401/); ok('a wrong storefront link token gets nothing'); }
{ const m = buildMessage('quote', { id: uid(11), name: '<script>x</script>\r\nBcc: a@b.c', category: 'Hats', details: '<img onerror=1>' });
  assert.ok(!m.html.includes('<script>') && !m.html.includes('<img')); assert.ok(!/[\r\n]/.test(m.subject + m.sms));
  assert.ok(!/@|6315550000/.test(buildMessage('quote', { id: uid(12), name: 'A', email: 'a@b.co', contact_phone: '6315550000' }).sms));
  ok('customer text is escaped; phone alerts carry no customer email or phone'); }
{ const w = world(); w.christmas.push(xmas(13)); w.quotes.push({ id: uid(14), name: 'F' }); await call(w);
  assert.ok(w.calls.every((c) => !/holiday_shop|\/orders|quote_requests|customer_orders/.test(c) || c.includes('rpc'))); ok('it never touches order tables directly'); }
{ const w = world(); w.christmas.push(xmas(15)); const r = await call(w, { body: '{"test":true}' });
  assert.equal(r.body.test, 'sent'); assert.equal(w.pushes.length, 1); assert.match(w.pushes[0].title, /test alert/); assert.equal(w.log.length, 0);
  const w2 = world(); assert.equal((await call(w2, { secret: 'b'.repeat(64), body: '{"test":true}' })).status, 403); assert.equal(w2.pushes.length, 0);
  ok('a test alert needs the secret and sends exactly one alert'); }
{ const w = world(); w.topic = null; w.christmas.push(xmas(16)); await call(w); assert.equal(w.log[0].status, 'failed'); assert.match(w.log[0].last_error, /No phone alert/);
  const w2 = world(); w2.topic = null; w2.christmas.push(xmas(17)); await call(w2, { env: { ...env, OWNER_ALERT_TEXT_TO: '6316440633@vtext.com' } }); assert.equal(w2.mails[0].to[0], '6316440633@vtext.com');
  ok('with no phone app set, it falls back to email-to-text if set, else waits and retries'); }
console.log(`owner-alerts: ${n} checks passed`);
