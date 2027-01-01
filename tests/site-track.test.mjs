// The website traffic snippet (website-handoff/soundside-track.js) in a fake browser. Nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src = fs.readFileSync(new URL('../website-handoff/soundside-track.js', import.meta.url), 'utf8');
function run({ path = '/areas/port-jefferson', search = '?utm_source=flyer&utm_medium=print&email=a@b.com', referrer = 'https://www.google.com/search?q=shirts', detail = true, dnt = '0' } = {}) {
  const sent = [], store = {};
  const ctx = { console, setTimeout, URL, URLSearchParams, JSON, Math, Date, String, Number,
    crypto: { randomUUID: () => '11111111-2222-4333-8444-555555555555' },
    navigator: { doNotTrack: dnt }, screen: { width: 390, height: 844 }, innerWidth: 390,
    location: { pathname: path, search }, history: { pushState() {}, replaceState() {} },
    sessionStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; } },
    document: { referrer, readyState: 'complete', documentElement: { lang: 'en' }, addEventListener() {}, createElement() { return { setAttribute() {} }; }, head: { appendChild() {} } },
    addEventListener() {}, fetch: (url, o) => { sent.push({ url, body: JSON.parse(o.body), headers: o.headers }); return Promise.resolve(); } };
  ctx.window = ctx; ctx.window.SOUNDSIDE_TRACK = { url: 'https://example.supabase.co', key: 'pk_test', detail };
  vm.runInNewContext(src, ctx);
  return { sent, T: ctx.window.SoundsideTrack };
}
test('page view with source, campaign and phone, no query string or email', () => {
  const { sent, T } = run();
  assert.equal(sent.length, 1);
  const r = sent[0].body;
  assert.equal(sent[0].url, 'https://example.supabase.co/rest/v1/site_analytics_events');
  assert.deepEqual([r.event_type, r.page_path, r.referrer_host, r.utm_source, r.utm_medium, r.device, r.lang], ['page_view', '/areas/port-jefferson', 'www.google.com', 'flyer', 'print', 'phone', 'en']);
  assert.doesNotMatch(JSON.stringify(r), /@|email|q=shirts/);
  assert.equal(T.attribution().landing, '/areas/port-jefferson');
  T.event('add_to_cart', { label: 'Hoodie <b>', value_cents: 2900.4 });
  assert.deepEqual([sent[1].body.event_label, sent[1].body.value_cents], ['Hoodie b', 2900]);
  T.event('not_a_thing'); assert.equal(sent.length, 2, 'unknown events are not sent');
});
test('private links and codes are cut from paths', () => {
  const { T } = run();
  assert.equal(T._cleanPath('/team/8f2k4m9q1z7x3c?x=1'), '/team/_');
  assert.equal(T._cleanPath('/approve/0b0c7e2a-1111-4222-8333-444444444444'), '/approve/_');
  assert.equal(T._cleanPath('/custom-hoodies/'), '/custom-hoodies/');
});
test('before the database update only the old columns and events go out', () => {
  const { sent, T } = run({ detail: false });
  assert.deepEqual(Object.keys(sent[0].body).sort(), ['event_type', 'page_path', 'session_id']);
  T.event('add_to_cart'); assert.equal(sent.length, 1);
  T.event('quote_started'); assert.equal(sent.length, 2);
});
test('Do Not Track sends nothing', () => {
  const { sent, T } = run({ dnt: '1' });
  T.event('quote_started');
  assert.equal(sent.length, 0); assert.equal(T.attribution(), null);
});
test('visits from our own site do not count as a referrer', () => {
  const { sent } = run({ referrer: 'https://soundsideprintco.com/', search: '' });
  assert.equal(sent[0].body.referrer_host, null);
});
