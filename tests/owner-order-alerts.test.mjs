// Runs the owner-order-alerts edge function against an in-memory fake database and a fake email
// service. Nothing real is contacted.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const src = readFileSync(new URL('../supabase/functions/owner-order-alerts/index.ts', import.meta.url), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'ooa-')); writeFileSync(join(dir, 'f.mjs'), src);
const { handle, buildEmail, textTargets } = await import(join(dir, 'f.mjs'));

const SECRET = 'a'.repeat(64);
const NOW = new Date('2026-12-09T20:00:00Z');
const uid = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
function world() {
  return {
    quotes: [], orders: [], alerts: [], mails: [], resendFails: 0, dbDown: false, calls: [],
  };
}
function fakeFetch(w) {
  const json = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  return async (url, init = {}) => {
    const u = new URL(url); const m = init.method || 'GET'; w.calls.push(m + ' ' + u.pathname);
    if (u.host === 'api.resend.com') {
      if (w.resendFails > 0) { w.resendFails--; return json({ message: 'nope' }, 500); }
      const b = JSON.parse(init.body); w.mails.push({ ...b, idem: init.headers['Idempotency-Key'] }); return json({ id: 'em_' + w.mails.length });
    }
    assert.equal(init.headers.authorization, 'Bearer service-key');
    if (w.dbDown) return json({}, 500);
    const p = u.pathname.replace('/rest/v1', ''); const q = u.searchParams;
    if (p === '/rpc/owner_alert_check_secret') return json(JSON.parse(init.body).p_secret === SECRET);
    const since = q.get('created_at')?.replace('gte.', '');
    if (p === '/quote_requests') { assert.equal(m, 'GET', 'never writes quotes'); return json(w.quotes.filter((r) => r.created_at >= since)); }
    if (p === '/customer_orders') { assert.equal(m, 'GET', 'never writes orders'); return json(w.orders.filter((r) => r.created_at >= since)); }
    if (p === '/owner_order_alerts') {
      if (m === 'GET') { const ids = q.get('source_id').slice(4, -1).split(','); return json(w.alerts.filter((a) => ids.includes(a.source_id))); }
      if (m === 'POST') { const b = JSON.parse(init.body); if (w.alerts.some((a) => a.source === b.source && a.source_id === b.source_id)) return json([], 201); w.alerts.push({ ...b }); return json([b], 201); }
      if (m === 'PATCH') {
        const f = (k) => q.get(k)?.replace('eq.', '');
        const hit = w.alerts.filter((a) => a.source === f('source') && a.source_id === f('source_id') && a.status === f('status') && (q.get('attempts') == null || String(a.attempts) === f('attempts')));
        hit.forEach((a) => Object.assign(a, JSON.parse(init.body))); return json(hit);
      }
    }
    throw Error('unexpected ' + m + ' ' + url);
  };
}
const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key', RESEND_TRANSACTIONAL_API_KEY: 're_x', RESEND_RECEIPTS_FROM: 'Persen <orders@persenapparel.com>' };
const call = async (w, opts = {}) => {
  const r = await handle(new Request('https://x/functions/v1/owner-order-alerts', { method: opts.method || 'POST', headers: { 'x-owner-alert-secret': opts.secret ?? SECRET } }), opts.env || env, fakeFetch(w), NOW);
  return { status: r.status, body: await r.json() };
};
let n = 0; const ok = (name) => console.log('  ✓', ++n, name);

{ const w = world(); assert.equal((await call(w, { secret: 'b'.repeat(64) })).status, 403); assert.equal(w.mails.length, 0); ok('wrong secret is refused'); }
{ const w = world(); assert.equal((await call(w, { secret: '' })).status, 403); ok('missing secret is refused'); }
{ const w = world(); assert.equal((await call(w, { method: 'GET' })).status, 405); ok('only POST is accepted'); }
{ const w = world(); w.quotes.push({ id: uid(1), name: 'Ann', email: 'ann@example.com', category: 'Hoodies', quantity: 20, created_at: '2026-12-09T19:59:00Z' });
  const r = await call(w, { env: { ...env, RESEND_TRANSACTIONAL_API_KEY: '' } });
  assert.equal(r.status, 503); assert.equal(r.body.waiting, true); assert.equal(w.alerts.length, 0, 'nothing claimed without key');
  ok('without the email key nothing is claimed, so the alert waits'); }
{ const w = world();
  w.quotes.push({ id: uid(1), name: 'Ann', email: 'ann@example.com', contact_phone: '555', category: 'Hoodies', quantity: 20, details: 'Navy', created_at: '2026-12-09T19:59:00Z' });
  w.orders.push({ id: uid(2), customer_name: 'Bo', customer_email: 'not-an-email', limited_item_title: 'Snow Tee', item_size: 'L', item_quantity: 2, item_subtotal: 50, created_at: '2026-12-09T19:58:00Z' });
  let r = await call(w); assert.deepEqual(r.body, { attempted: 2, sent: 2, failed: 0 });
  assert.equal(w.mails.length, 2); assert.deepEqual(w.mails.map((m) => m.to[0]), ['service@persenapparel.com', 'service@persenapparel.com']);
  assert.match(w.mails[0].subject, /^New quote request: Hoodies from Ann #00000000$/); assert.equal(w.mails[0].reply_to, 'ann@example.com');
  assert.match(w.mails[1].subject, /^New order: Snow Tee from Bo/); assert.equal(w.mails[1].reply_to, undefined, 'bad email not used as reply-to');
  assert.match(w.mails[1].text, /Subtotal: \$50\.00/); assert.equal(w.mails[0].idem, 'owner-alert-quote-' + uid(1));
  assert.ok(w.alerts.every((a) => a.status === 'sent' && a.provider_id));
  ok('a new quote and a new order each send one email to the owner');
  r = await call(w); assert.deepEqual(r.body, { attempted: 0, sent: 0, failed: 0 }); assert.equal(w.mails.length, 2);
  ok('the next run does not email them again'); }
{ const w = world(); w.quotes.push({ id: uid(3), name: 'Old', created_at: '2026-12-09T10:00:00Z' }); w.alerts.push({ source: 'quote', source_id: uid(3), status: 'existing', attempts: 0 });
  await call(w); assert.equal(w.mails.length, 0); ok('orders that existed before install are never emailed'); }
{ const w = world(); w.quotes.push({ id: uid(4), name: 'Ancient', created_at: '2026-12-01T10:00:00Z' });
  await call(w); assert.equal(w.mails.length, 0); ok('nothing older than 3 days is emailed'); }
{ const w = world(); w.quotes.push({ id: uid(5), name: 'Cy', category: 'Tees', created_at: '2026-12-09T19:59:00Z' }); w.resendFails = 99;
  for (let i = 0; i < 7; i++) await call(w);
  assert.equal(w.alerts[0].status, 'failed'); assert.equal(w.alerts[0].attempts, 5); assert.match(w.alerts[0].last_error, /rejected/);
  ok('a failing email is retried, then stops after 5 tries');
  w.resendFails = 0; const w2 = world(); w2.quotes.push(w.quotes[0]); w2.resendFails = 1; await call(w2); await call(w2);
  assert.equal(w2.mails.length, 1); assert.equal(w2.alerts[0].status, 'sent'); ok('a temporary email failure succeeds on the next run'); }
{ const w = world(); w.quotes.push({ id: uid(6), created_at: '2026-12-09T19:59:00Z' }); w.dbDown = true;
  const r = await call(w); assert.equal(r.status, 403); ok('if the database is unreachable it does nothing'); }
{ const m = buildEmail('quote', { id: uid(7), name: '<script>x</script>', category: 'Hats "&"', details: '<img src=x onerror=1>' }, 'https://admin.persenapparel.com/');
  assert.ok(!m.html.includes('<script>') && !m.html.includes('<img')); assert.ok(m.html.includes('&lt;script&gt;'));
  const m2 = buildEmail('quote', { id: uid(8), name: 'A\r\nBcc: x@y.z', category: 'T' }, 'u'); assert.ok(!/[\r\n]/.test(m2.subject));
  ok('customer text is escaped in the email and cannot break the subject line'); }
{ const w = world(); w.quotes.push({ id: uid(9), name: 'Dee', created_at: '2026-12-09T19:59:00Z' });
  await call(w); assert.ok(!w.calls.some((c) => /^(POST|PATCH|DELETE) \/rest\/v1\/(quote_requests|customer_orders)/.test(c))); ok('it never writes to the quote or order tables'); }
{ const w = world(); w.orders.push({ id: uid(10), customer_name: 'Eve', customer_phone: '6315550000', limited_item_title: 'Snow Tee', created_at: '2026-12-09T19:59:00Z' });
  await call(w, { env: { ...env, OWNER_ALERT_TEXT_TO: '6315550123@vtext.com, bad@x, evil@x.com' } });
  assert.equal(w.mails.length, 2); assert.equal(w.mails[1].to[0], '6315550123@vtext.com');
  assert.ok(w.mails[1].text.length <= 150 && /^Persen: new order - Snow Tee from Eve 6315550000 #/.test(w.mails[1].text));
  assert.equal(w.alerts[0].status, 'sent'); ok('a short text also goes to the phone text address'); }
{ const w = world(); w.quotes.push({ id: uid(11), name: 'Fay', created_at: '2026-12-09T19:59:00Z' });
  const f = fakeFetch(w); let n2 = 0;
  const flaky = async (url, init) => (String(url).includes('resend') && ++n2 === 2 ? Promise.reject(Error('down')) : f(url, init));
  const r = await handle(new Request('https://x/', { method: 'POST', headers: { 'x-owner-alert-secret': SECRET } }), { ...env, OWNER_ALERT_TEXT_TO: '6315550123@vtext.com' }, flaky, NOW);
  assert.deepEqual(await r.json(), { attempted: 1, sent: 1, failed: 0 }); assert.equal(w.alerts[0].status, 'sent');
  assert.deepEqual(textTargets('x@y.com,12@a.com'), []);
  ok('a failed text never blocks or repeats the email'); }
console.log(`owner-order-alerts: ${n} checks passed`);
