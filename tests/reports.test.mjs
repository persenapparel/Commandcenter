// Reports page and Website hub in a real browser with the FAKE Supabase client and the stand-in data
// in tests/helpers/reports-sample.mjs. Nothing contacts Supabase. With SHOT_DIR set, it also saves pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startHarness } from './helpers/command-center-harness.mjs';
import { reportsSample, trafficDetail } from './helpers/reports-sample.mjs';

const SHOTS = process.env.SHOT_DIR || '';
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let harness;
test.before(async () => { harness = await startHarness(); });
test.after(async () => { await harness?.close(); });
const DEC = { preset: 'custom', from: '2026-12-01', to: '2026-12-31', group: 'auto', drafts: true };
async function openReports(opts = {}) {
  const t = await harness.open({ tables: reportsSample(), realFonts: !!SHOTS, ...opts });
  await t.go('reports');
  await t.page.waitForSelector('#rp-root .rp-filters');
  await t.page.evaluate(s => window.PersenReports._set(s), DEC);
  await t.page.waitForSelector('#rp-root .rp-tiles');
  return t;
}
async function tab(t, k) { await t.page.click(`.rp-tabs [data-rp-tab="${k}"]`); await t.page.waitForTimeout(150); }
async function snap(t, name, full = true) { if (!SHOTS) return; await t.page.evaluate(() => document.fonts?.ready); await t.page.waitForTimeout(300); await t.page.screenshot({ path: path.join(SHOTS, name.replace(/\.png$/, '.jpg')), fullPage: full, type: 'jpeg', quality: 72 }); }
const noOverflow = async (t, label) => { const o = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth); assert.ok(o <= 1, `${label}: ${o}px wider than the screen`); };
const TABS = ['summary', 'sales', 'products', 'customers', 'towns', 'quotes', 'traffic', 'owed'];

for (const [vp, tag] of [[{ width: 1366, height: 900 }, 'desktop'], [{ width: 390, height: 844 }, 'phone']]) {
  test(`every report tab draws without errors (${tag}, basic traffic)`, async () => {
    const t = await openReports({ viewport: vp });
    try {
      for (const k of TABS) {
        await tab(t, k);
        assert.equal(await t.page.getAttribute(`.rp-tabs [data-rp-tab="${k}"]`, 'aria-selected'), 'true');
        await noOverflow(t, k + ' ' + tag);
        await snap(t, `rp-${tag}-${k}.png`, tag === 'desktop' || k === 'summary' || k === 'quotes');
      }
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });
}

test('numbers match the report math for December', async () => {
  const t = await openReports();
  try {
    const want = await t.page.evaluate(() => {
      const d = window.__fake.tables, R = window.PersenReportsCore, r = R.customRange('2026-12-01', '2026-12-31');
      const b = R.build({ invoices: d.business_invoices, payments: d.invoice_payments, orderPayments: [], quotes: d.quote_requests, contacts: d.customer_contacts, expenses: d.cc_expenses, jobCosts: d.cc_pricing[0].value }, r);
      return { invoiced: b.totals.invoiced, orders: b.totals.orders, types: b.types.length };
    });
    const tiles = await t.page.$$eval('.rp-tile', x => x.map(n => n.innerText));
    const money = '$' + Math.round(want.invoiced).toLocaleString('en-US');
    assert.ok(tiles[0].includes(money), `Sales tile ${tiles[0]} shows ${money}`);
    assert.ok(tiles[2].includes(String(want.orders)), 'Orders tile');
    await tab(t, 'products');
    assert.equal(await t.page.$$eval('[data-rp-csv="types"]', x => x.length), 1);
    assert.equal(await t.page.$$eval('.rp-table-wrap tbody tr', x => x.length) > 0, true);
    await tab(t, 'quotes');
    const steps = await t.page.$$eval('.rp-step strong', x => x.map(n => n.textContent));
    assert.equal(steps.length, 5);
    assert.notEqual(steps[0], '—', 'site visits counted from raw events');
    assert.match(await t.page.innerText('.rp-body'), /Search → town page|Town page/);
    await tab(t, 'traffic');
    assert.match(await t.page.innerText('.rp-body'), /Basic mode/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('CSV download has every row', async () => {
  const t = await openReports();
  try {
    await tab(t, 'products');
    const [dl] = await Promise.all([t.page.waitForEvent('download'), t.page.click('[data-rp-csv="items"]')]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    assert.match(dl.suggestedFilename(), /^soundside-every-item-sold-2026-12-01\.csv$/);
    assert.match(text.split('\r\n')[0], /^Item,Type,Pieces,Orders,Sales$/);
    const rows = await t.page.evaluate(() => window.PersenReportsCore.build({ invoices: window.__fake.tables.business_invoices }, window.PersenReportsCore.customRange('2026-12-01', '2026-12-31')).items.length);
    assert.equal(text.trim().split('\r\n').length, rows + 1);
  } finally { await t.close(); }
});

test('with the traffic update on, the detail shows (sources, phone vs computer, campaigns)', async () => {
  for (const [vp, tag] of [[{ width: 1366, height: 900 }, 'desktop'], [{ width: 390, height: 844 }, 'phone']]) {
    const t = await openReports({ viewport: vp, rpc: { cc_site_traffic: trafficDetail() } });
    try {
      await tab(t, 'traffic');
      const body = await t.page.innerText('.rp-body');
      assert.doesNotMatch(body, /Basic mode/);
      assert.match(body, /Search \(Google, Bing…\)/); assert.match(body, /Social media/); assert.match(body, /fall-teams/); assert.match(body, /phone/i);
      const call = (await t.writes('rpc', 'cc_site_traffic'))[0];
      assert.ok(call.payload.p_from.startsWith('2026-12-01') || call.payload.p_from.startsWith('2026-12-0'), 'asks for the chosen dates');
      await noOverflow(t, 'traffic detail ' + tag);
      await snap(t, `rp-${tag}-traffic-detail.png`);
      await tab(t, 'quotes');
      assert.equal(await t.page.$eval('.rp-step strong', n => n.textContent), '612');
      await tab(t, 'towns'); await snap(t, `rp-${tag}-towns-detail.png`);
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  }
});

test('reports only read: no writes of any kind', async () => {
  const t = await openReports();
  try {
    for (const k of TABS) await tab(t, k);
    // Home's order list notes when an order moved to a new step (cc_order_meta); that is Home's own bookkeeping, not Reports.
    const writes = await t.page.evaluate(() => window.__fake.calls.filter(c => ['insert', 'update', 'upsert', 'delete', 'upload', 'invoke'].includes(c.op) && c.table !== 'cc_order_meta'));
    assert.deepEqual(writes, []);
  } finally { await t.close(); }
});

test('a missing table shows a note, not a crash', async () => {
  const t = await openReports({ fail: { invoice_payments: 'permission denied for table invoice_payments' } });
  try {
    assert.match(await t.page.innerText('#rp-root'), /did not load: Invoice payments/);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

for (const [vp, tag] of [[{ width: 1366, height: 900 }, 'desktop'], [{ width: 390, height: 844 }, 'phone']]) {
  test(`Website hub shows each site feature and opens its page (${tag})`, async () => {
    const t = await harness.open({ tables: reportsSample(), viewport: vp, realFonts: !!SHOTS });
    try {
      await t.go('site-hub');
      await t.page.waitForSelector('.hub-card');
      const text = await t.page.innerText('#hub-root');
      for (const w of ['Shop orders', 'Quote requests', 'Web design requests', 'Group orders & team stores', 'Proofs', 'Design approvals', 'Gift cards', 'Referrals', 'Affiliates', 'Drop alert list', 'Site visits (7 days)']) assert.ok(text.includes(w), w);
      assert.match(text, /2 active/); assert.match(text, /\$75 left/); assert.match(text, /2 people/); assert.match(text, /1 to review/);
      assert.match(text, /Waiting on someone/); assert.match(text, /PTA fun run shirt/);
      await noOverflow(t, 'hub ' + tag);
      await snap(t, `hub-${tag}.png`);
      await t.page.click('.hub-card[data-id="rewards"] >> nth=0');
      await t.page.waitForTimeout(300);
      assert.equal(await t.page.textContent('.cc-page-head h1'), 'Gift cards & referrals');
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });
}

test('Quote requests can be narrowed by kind', async () => {
  const t = await harness.open({ tables: reportsSample() });
  try {
    await t.go('quotes');
    const chips = await t.page.$$eval('.qk-filter button', x => x.map(n => n.textContent));
    assert.match(chips[0], /^All \(26\)$/);
    const web = chips.find(c => c.startsWith('Web design'));
    assert.ok(web, 'web design chip');
    await t.page.click(`.qk-filter button:has-text("${web}")`);
    const n = Number(web.match(/\((\d+)\)/)[1]);
    assert.equal(await t.page.$$eval('.owner-list > article', x => x.length), n);
    await snap(t, 'quotes-kinds-desktop.png', false);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});

test('new menu: every section and page, Reports from Home', async () => {
  const t = await harness.open({ tables: reportsSample(), realFonts: !!SHOTS });
  try {
    const tops = await t.page.$$eval('.cc-side .cc-top', b => b.map(x => x.textContent.trim()));
    assert.deepEqual(tops, ['🏠 Home', '📦 Orders', '👥 Customers', '💵 Money', '👕 Products', '🏬 Website', '📈 Reports']);
    await snap(t, 'home-desktop.png', false);
    await t.page.click('.cc-head-actions [data-id="reports"]');
    await t.page.waitForSelector('#rp-root .rp-filters');
    assert.equal(await t.page.textContent('.cc-page-head h1'), 'Reports');
    await t.page.evaluate(() => document.querySelectorAll('.cc-group').forEach(g => g.classList.add('open')));
    await snap(t, 'menu-desktop.png', false);
    assert.deepEqual(t.errors, []);
  } finally { await t.close(); }
});
