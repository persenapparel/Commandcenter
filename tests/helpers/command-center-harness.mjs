// Test harness: serves this repository locally and opens the Command Center in Chromium with a
// FAKE Supabase client injected in place of the CDN library. It never contacts Supabase,
// Cloudflare or any other real service. Requests to other hosts are refused.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const OWNER_ID = '11111111-1111-4111-8111-111111111111';

const today = new Date().toISOString().slice(0, 10);
export function sampleData() {
  const now = new Date().toISOString();
  return {
    products: [{ id: 'p1', name: 'Classic Tee', category: 'Tees', kind: 'tee', colors: ['Black'], description: 'Soft tee', sort_order: 1, active: true }],
    site_content: [{ key: 'hero_title', value: 'Custom apparel' }, { key: 'seasonal_campaigns_v1', value: '[]' }],
    quote_requests: [{ id: 'q1', user_id: OWNER_ID, name: 'Sam Rivera', email: 'sam@example.com', category: 'Team jerseys', quantity: 24, details: 'Need 24 jerseys', status: 'New', created_at: '2026-12-01T10:00:00Z', contact_phone: '5555550100' }],
    customer_orders: [{ id: 'o1', user_id: OWNER_ID, title: 'Holiday hoodie', status: 'In production', order_source: 'limited', fulfillment: 'Local pickup', created_at: '2026-12-02T10:00:00Z', updated_at: now, item_quantity: 2, item_subtotal: 480, payment_status: 'Unpaid' }],
    customer_contacts: [{ id: 'c1', full_name: 'Sam Rivera', email: 'Sam@Example.com', phone: '(555) 555-0100', organization: 'Rivera FC', internal_notes: 'Coach', tags: 'team', created_at: '2026-11-01T10:00:00Z', updated_at: now }],
    customer_account_directory: [{ user_id: OWNER_ID, email: 'sam@example.com', created_at: '2026-11-01T10:00:00Z', last_sign_in_at: now, email_confirmed_at: now }],
    stock_items: [{ id: 's1', sku: 'TEE-BLK-M', product_name: 'Classic Tee', color: 'Black', size: 'M', quantity: 2, reorder_at: 5 }],
    business_invoices: [{ id: 'i1', invoice_number: 'PA-2026-000000001', document_type: 'Invoice', status: 'Sent', total: 480, due_date: '2026-11-20', customer_name: 'Sam Rivera', customer_email: 'sam@example.com', line_items: [{ description: 'Jersey', quantity: 24, unit_price: 20 }], created_at: '2026-11-10T10:00:00Z' }],
    support_messages: [{ id: 'm1', name: 'Sam Rivera', email: 'sam@example.com', message: 'Hello', status: 'New', created_at: now }],
    business_tasks: [{ id: 't1', title: 'Call Sam', status: 'Open', priority: 'High', due_date: today, created_at: now }],
    invoice_payments: [{ id: 'pay1', invoice_id: 'i1', amount: 100, received_on: '2026-11-15', method: 'Cash' }],
    customer_order_payments: [],
    payment_receipts: [],
    customer_activities: [{ id: 'a1', contact_id: 'c1', channel: 'Phone', summary: 'Discussed order', occurred_at: now }],
    manual_business_orders: [],
  };
}

// Browser-side fake. window.__fake.tables / .fail / .emptyWrites can be changed by a test after the page loads.
//  - fail[table]: a message string, or { message, code }; every read and write on that table returns that error.
//  - emptyWrites[table]: writes succeed but return no rows (what Supabase does when a row-level policy refuses).
//  - insert adds the rows to tables[table]; delete with .eq('id', x) removes that row. Reads ignore filters.
//  - failColumns: column names that don't exist yet; a write that sends one fails the way PostgREST does.
function fakeSupabaseSource(options) {
  return `(() => {
  const fake = window.__fake = { tables: ${JSON.stringify(options.tables || {})}, fail: ${JSON.stringify(options.fail || {})}, emptyWrites: {}, calls: [], rpc: ${JSON.stringify(options.rpc || {})}, functions: ${JSON.stringify(options.functions || {})}, storageFail: null, failColumns: ${JSON.stringify(options.failColumns || [])} };
  let nextId = 1;
  const USER = { id: '${OWNER_ID}', email: 'owner@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' };
  function builder(table) {
    const state = { single: false, maybe: false, write: null, payload: null, eq: [] };
    const result = () => {
      const failure = fake.fail[table];
      if (failure) return { data: null, error: typeof failure === 'string' ? { message: failure, code: '42501' } : failure };
      if (state.write) {
        const sent = state.payload && typeof state.payload === 'object' ? (Array.isArray(state.payload) ? state.payload : [state.payload]) : [];
        const missing = fake.failColumns.find((c) => sent.some((r) => r && Object.prototype.hasOwnProperty.call(r, c)));
        if (missing) return { data: null, error: { message: "Could not find the '" + missing + "' column of '" + table + "' in the schema cache", code: 'PGRST204' } };
        if (fake.emptyWrites[table]) return { data: state.single || state.maybe ? null : [], error: null };
        let rows = [{ id: 'new-1' }];
        if (state.write === 'insert') {
          rows = (Array.isArray(state.payload) ? state.payload : [state.payload]).map((r) => ({ id: 'new-' + nextId++, created_at: new Date().toISOString(), ...r }));
          fake.tables[table] = [...rows, ...(fake.tables[table] || [])];
        } else if (state.write === 'delete') {
          const id = state.eq.find(([c]) => c === 'id')?.[1];
          rows = (fake.tables[table] || []).filter((r) => r.id === id);
          fake.tables[table] = (fake.tables[table] || []).filter((r) => r.id !== id);
        }
        return { data: state.single || state.maybe ? (rows[0] || null) : rows, error: null };
      }
      const rows = table === 'admin_users' ? (${options.notAdmin ? 'true' : 'false'} ? [] : [{ user_id: USER.id }]) : (fake.tables[table] || []);
      return { data: state.single || state.maybe ? (rows[0] || null) : rows, error: null };
    };
    const proxy = new Proxy(function () {}, {
      get(_, prop) {
        if (prop === 'then') return (res, rej) => Promise.resolve(result()).then(res, rej);
        if (prop === 'single') return () => { state.single = true; return proxy; };
        if (prop === 'maybeSingle') return () => { state.maybe = true; return proxy; };
        if (['insert', 'update', 'upsert', 'delete'].includes(prop)) return (payload) => { state.write = prop; state.payload = payload; const call = { op: prop, table, payload }; fake.calls.push(call); state.call = call; return proxy; };
        if (prop === 'eq') return (col, val) => { state.eq.push([col, val]); if (state.call) state.call.eq = [...state.eq]; return proxy; };
        return () => proxy;
      },
    });
    return proxy;
  }
  const client = {
    from: (table) => builder(table),
    rpc: async (name, args) => { fake.calls.push({ op: 'rpc', table: name, payload: args }); const r = fake.rpc && fake.rpc[name]; if (r) return typeof r === 'function' ? r(args) : r; return { data: null, error: null }; },
    auth: {
      getUser: async () => ({ data: { user: USER }, error: null }),
      getSession: async () => ({ data: { session: { access_token: 'fake.jwt.token', user: USER } }, error: null }),
      signInWithPassword: async () => ({ data: { user: USER }, error: null }),
      signOut: async () => ({ error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    storage: { from: (bucket) => ({ upload: async (p, body, o) => { fake.calls.push({ op: 'upload', table: bucket, payload: { path: p, contentType: o && o.contentType, size: body && body.size } }); return fake.storageFail ? { data: null, error: { message: fake.storageFail } } : { data: { path: p }, error: null }; }, getPublicUrl: () => ({ data: { publicUrl: 'https://example.invalid/x.png' } }), createSignedUrl: async (p) => { fake.calls.push({ op: 'signed-url', table: bucket, payload: { path: p } }); return { data: { signedUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' }, error: null }; }, list: async () => ({ data: [], error: null }), remove: async (paths) => { fake.calls.push({ op: 'remove', table: bucket, payload: paths }); return { data: [], error: null }; } }) },
    // fake.functions[name]: what invoke answers, e.g. { data: {...}, error: null }. Unset functions answer with an error.
    functions: { invoke: async (name, o) => { fake.calls.push({ op: 'invoke', table: name, payload: o && o.body }); const r = fake.functions[name]; return r ? r : { data: null, error: { message: 'Edge functions are disabled in tests' } }; } },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    removeChannel() {},
  };
  window.supabase = { createClient: () => client };
})();`;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp' };

export async function startHarness() {
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://local').pathname);
    if (p === '/') p = '/index.html';
    const file = path.join(repoRoot, p);
    if (!file.startsWith(repoRoot + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();

  async function open({ tables = sampleData(), fail = {}, viewport = { width: 1366, height: 900 }, notAdmin = false, rpc = {}, functions = {}, realFonts = false, failColumns = [], query = '', waitFor = '[data-click="view"][data-id="overview"]:visible' } = {}) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = [];
    const dialogs = [];
    page.dialogAnswer = true;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      // The static test server has no Pages Functions and real services are refused,
      // so "Failed to load resource" for those requests is expected.
      if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
    });
    page.on('dialog', async (d) => { dialogs.push(d.message()); await (page.dialogAnswer ? d.accept() : d.dismiss()); });
    await page.route('**/*', (route) => {
      const url = route.request().url();
      if (url.startsWith(base)) return route.continue();
      if (url.includes('supabase-js')) return route.fulfill({ contentType: 'text/javascript', body: fakeSupabaseSource({ tables, fail, notAdmin, rpc, functions, failColumns }) });
      if (/fonts\.(googleapis|gstatic)\.com/.test(url)) return realFonts ? route.continue() : route.fulfill({ contentType: 'text/css', body: '' }); // screenshots may load the real web fonts
      return route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"external requests are refused in tests"}' });
    });
    await page.goto(base + '/index.html' + query);
    await page.locator(waitFor).first().waitFor({ timeout: 20000 });
    return {
      page, errors, dialogs,
      close: () => context.close(),
      go: async (view) => {
        const btn = page.locator(`.owner-nav button[data-id="${view}"]`);
        if (!(await btn.count())) { await page.evaluate((v) => window.PersenCC.go(v), view); await page.waitForTimeout(250); return; } // pages reached from links, not the menu
        if (!(await btn.isVisible()) && await page.isVisible('.cc-more')) await page.click('.cc-more'); // phone layout: open the menu first
        if (!(await btn.isVisible())) await page.evaluate((v) => document.querySelector(`.owner-nav button[data-id="${v}"]`)?.closest('.cc-group')?.classList.add('open'), view); // open its section
        await btn.click(); await page.waitForTimeout(250);
      },
      mainText: () => page.evaluate(() => document.querySelector('.owner-main')?.innerText || ''),
      toast: () => page.evaluate(() => document.getElementById('owner-toast')?.textContent || ''),
      writes: (op, table) => page.evaluate(([o, t]) => window.__fake.calls.filter((c) => c.op === o && c.table === t), [op, table]),
    };
  }

  return { base, open, close: async () => { await browser.close(); server.close(); } };
}
