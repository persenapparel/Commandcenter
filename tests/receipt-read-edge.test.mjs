// Receipt reader server function (supabase/functions/cc-receipt-read/handler.js), with fake services.
// Nothing here contacts Supabase, Anthropic or any other real service. Run: node --test tests/receipt-read-edge.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../supabase/functions/cc-receipt-read/handler.js';

const OWNER = '11111111-1111-4111-8111-111111111111';
const RUTH = '22222222-2222-4222-8222-222222222222';
const STRANGER = '33333333-3333-4333-8333-333333333333';
const PATH = RUTH + '/20261218-ab12cd.jpg';

function fixture({ key = 'test-key', answer, throws, bytes = new Uint8Array([255, 216, 255, 1, 2, 3]) } = {}) {
  const calls = [];
  const handler = R.makeHandler({
    env: (k) => ({ ANTHROPIC_API_KEY: key })[k],
    today: () => '2026-12-20',
    userFromAuth: async (auth) => ({ 'Bearer owner': { id: OWNER }, 'Bearer ruth': { id: RUTH }, 'Bearer stranger': { id: STRANGER } })[auth] || null,
    mayKeepBooks: async (id) => id === OWNER || id === RUTH,
    download: async (p) => (p === PATH || p.endsWith('.pdf') ? bytes : null),
    callClaude: async (req) => {
      calls.push(req);
      if (throws) throw Object.assign(new Error('overloaded'), { status: 529 });
      return answer ?? { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(good()) }] };
    },
  });
  const call = (body, { auth = 'Bearer ruth', origin = 'https://admin.persenapparel.com', method = 'POST' } = {}) =>
    handler(new Request('https://fixture.invalid/cc-receipt-read', {
      method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}), ...(origin ? { Origin: origin } : {}) },
      ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
    }));
  return { call, calls };
}
const good = () => ({
  is_receipt: true, vendor: 'Ninja Transfers', date: '2026-12-18', total: 64.2, tax: 0, shipping: 8.99, category: 'transfers',
  lines: [{ description: '22x60 gang sheet', quantity: 2, unit_price: 27.6, line_total: 55.21 }], unsure: [],
});

test('only the Command Center website, signed-in owners and bookkeepers may call it', async () => {
  const f = fixture();
  assert.equal((await f.call({ path: PATH }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await f.call({ path: PATH }, { origin: null })).status, 403);
  assert.equal((await f.call({ path: PATH }, { auth: null })).status, 401);
  assert.equal((await f.call({ path: PATH }, { auth: 'Bearer nobody' })).status, 401);
  assert.equal((await f.call({ path: PATH }, { auth: 'Bearer stranger' })).status, 403);
  assert.equal((await f.call({ path: PATH }, { auth: 'Bearer owner' })).status, 200);
  assert.equal((await f.call({ path: PATH }, { auth: 'Bearer ruth', origin: 'https://abc123.commandcenter-4yg.pages.dev' })).status, 200);
  assert.equal(f.calls.length, 2, 'Claude is only called for allowed callers');
});

test('rejects paths outside the receipts folder pattern and unsupported files', async () => {
  const f = fixture();
  for (const path of ['../secret.jpg', RUTH + '/../../x.jpg', 'not-a-uuid/x.jpg', RUTH + '/receipt.heic', RUTH + '/receipt', '']) {
    assert.equal((await f.call({ path })).status, 400, path);
  }
  assert.equal((await f.call('not json')).status, 400);
  assert.equal(f.calls.length, 0);
});

test('with no AI key it says so and sends nothing anywhere', async () => {
  const f = fixture({ key: '' });
  const res = await f.call({ path: PATH });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, configured: false });
  assert.equal(f.calls.length, 0);
});

test('reads a photo: request shape, structured answer, and the cleaned-up fields', async () => {
  const f = fixture();
  const out = await (await f.call({ path: PATH })).json();
  assert.equal(out.configured, true);
  assert.equal(out.reading.vendor, 'Ninja Transfers');
  assert.equal(out.reading.total, 64.2);
  assert.equal(out.reading.category, 'transfers');
  assert.equal(out.reading.lines.length, 1);
  assert.deepEqual(out.reading.unsure, []);
  const req = f.calls[0];
  assert.equal(req.model, 'claude-opus-5-5');
  assert.equal(req.output_config.format.type, 'json_schema');
  assert.equal(req.output_config.effort, 'low');
  assert.equal(req.fallbacks, 'default');
  assert.ok(!('thinking' in req), 'thinking is left at the model default');
  assert.equal(req.messages[0].content[0].type, 'image');
  assert.equal(req.messages[0].content[0].source.media_type, 'image/jpeg');
  assert.equal(req.messages[0].content[0].source.data, Buffer.from([255, 216, 255, 1, 2, 3]).toString('base64'));
  assert.match(req.messages[0].content[1].text, /2026-12-20/);
});

test('a PDF goes as a document block', async () => {
  const f = fixture();
  await f.call({ path: RUTH + '/invoice-ss.pdf' });
  assert.equal(f.calls[0].messages[0].content[0].type, 'document');
  assert.equal(f.calls[0].messages[0].content[0].source.media_type, 'application/pdf');
});

test('too-big photos, AI errors, refusals and non-receipts come back as "type it instead"', async () => {
  let f = fixture({ bytes: new Uint8Array(5 * 1024 * 1024 + 1) });
  let out = await (await f.call({ path: PATH })).json();
  assert.equal(out.reading, null); assert.match(out.error, /too big/); assert.equal(f.calls.length, 0);

  f = fixture({ throws: true });
  out = await (await f.call({ path: PATH })).json();
  assert.equal(out.ok, true); assert.equal(out.reading, null); assert.match(out.error, /Type the total/);

  f = fixture({ answer: { stop_reason: 'refusal', content: [] } });
  out = await (await f.call({ path: PATH })).json();
  assert.equal(out.reading, null);

  f = fixture({ answer: { stop_reason: 'end_turn', content: [{ type: 'text', text: '{not json' }] } });
  assert.equal((await (await f.call({ path: PATH })).json()).reading, null);

  f = fixture({ answer: { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...good(), is_receipt: false }) }] } });
  out = await (await f.call({ path: PATH })).json();
  assert.equal(out.reading, null); assert.match(out.error, /doesn't look like a receipt/);
});

test('normalizeReading: never trusts the answer, marks what to check', () => {
  const r = R.normalizeReading({
    vendor: '  S&S\u0000 Activewear <b>  ', date: '2019-01-01', total: -5, tax: 'abc', shipping: 1e9,
    category: 'groceries', lines: [{ description: 'x'.repeat(500), quantity: 3.7, unit_price: 4.333, line_total: 16.01 }, { description: '', line_total: 0 }],
    unsure: ['vendor', 'nonsense'],
  }, '2026-12-20');
  assert.equal(r.vendor, 'S&S Activewear <b>'); // stored as text; the dashboard always escapes it
  assert.equal(r.date, '');                     // older than ~13 months: not trusted
  assert.equal(r.total, 0);
  assert.equal(r.tax, 0);
  assert.equal(r.shipping, 0);
  assert.equal(r.category, 'other');
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].description.length, 160);
  assert.equal(r.lines[0].quantity, 4);
  assert.equal(r.lines[0].unit_price, 4.33);
  assert.deepEqual(r.unsure, ['vendor', 'date', 'total', 'category']);
  assert.deepEqual(R.normalizeReading(null, '2026-12-20').unsure, ['vendor', 'date', 'total', 'category']);
  assert.equal(R.normalizeReading({ date: '2026-12-21', total: 5, vendor: 'a', category: 'other' }, '2026-12-20').date, '2026-12-21'); // a day ahead is fine (time zones)
  assert.equal(R.normalizeReading({ date: '2027-01-05', total: 5 }, '2026-12-20').date, '');
});

test('the schema the model fills matches the dashboard categories', () => {
  assert.deepEqual(R.RECEIPT_SCHEMA.properties.category.enum, ['blanks', 'transfers', 'supplies', 'equipment', 'shipping', 'fees', 'other']);
  assert.equal(R.RECEIPT_SCHEMA.additionalProperties, false);
  assert.deepEqual([...R.RECEIPT_SCHEMA.required].sort(), Object.keys(R.RECEIPT_SCHEMA.properties).sort());
});

test('paid_with: only the fixed list comes back; anything else (or card digits) becomes empty', () => {
  assert.deepEqual(R.RECEIPT_SCHEMA.properties.paid_with.enum, [...R.PAID_WITH, '']);
  assert.ok(R.RECEIPT_SCHEMA.required.includes('paid_with'));
  assert.match(R.SYSTEM_PROMPT, /Never copy card numbers/);
  assert.equal(R.normalizeReading({ paid_with: 'venmo', total: 5, vendor: 'a', date: '2026-12-20', category: 'other' }, '2026-12-20').paid_with, 'venmo');
  assert.equal(R.normalizeReading({ paid_with: 'Visa 4242', total: 5 }, '2026-12-20').paid_with, '');
  assert.equal(R.normalizeReading({ total: 5 }, '2026-12-20').paid_with, '');
});
