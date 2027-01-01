// Web shop prices page and website shop orders in the quote inbox.
// Run: node --test tests/shop-prices.test.mjs   (needs Playwright + Chromium)
// Uses the FAKE Supabase client from tests/helpers/command-center-harness.mjs; no real data is read or written.
// Set SHOP_SHOTS_LOG=1 to print screenshots to the log as "SHOT name base64" lines.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, sampleData, OWNER_ID } from './helpers/command-center-harness.mjs';

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });

async function shot(page, name) {
  if (!process.env.SHOP_SHOTS_LOG) return;
  const buf = await page.screenshot({ fullPage: false });
  console.log(`SHOT ${name} ${buf.toString('base64')}`);
}

function tables() {
  const t = sampleData();
  t.cc_pricing = [{ key: 'settings', value: { inhouse: { labor: 2.25, supplies: 0.25 }, minProfit: 6, roundTo: 0.5 } }];
  t.quote_requests = [{
    id: 'shop-1111-2222', user_id: OWNER_ID, name: 'Sample Customer', email: 'sam@example.com', category: 'Shop order', quantity: 13, status: 'New', created_at: '2026-12-31T15:00:00Z', contact_phone: '5555550100', sms_consent: true,
    details: 'Shop order from the website (estimated prices, not charged).\n1. Heavy Blend Hoodie (premium) | Navy | S×2, M×10, 2XL×1',
    design_summary: {
      kind: 'shop_order', estimated_total: 416.9, all_priced: true, pricing_version: 'placeholder-2026-12-31', fulfillment: 'Local pickup', needed_by: '2027-01-20',
      items: [{ product: 'Heavy Blend Hoodie', option: 'premium', color: '#14284b', color_name: 'Navy', sizes: { S: 2, M: 10, '2XL': 1 }, print_locations: ['Front', 'Back'],
        estimate: { each_before_size_fees: 31.88, quantity_savings_pct: 5, size_fees: 2.5, line_total: 416.94, prints: [{ side: 'front', size: 'small', add_on: 0 }, { side: 'back', size: 'full', add_on: 5 }] }, files: [] }],
    },
  }];
  t.quote_requests.push({
    id: 'grp-3333-4444', user_id: OWNER_ID, name: 'Coach Sam', email: 'coach@example.com', category: 'Group order', quantity: 3, status: 'New', created_at: '2026-12-31T16:00:00Z',
    details: 'Group order "Rocky Tigers 12U" from the website (estimated prices, not charged).',
    design_summary: { kind: 'group_order', group_title: 'Rocky Tigers 12U', estimated_total: 52.5, all_priced: true, items: [{ product: 'Essential T-Shirt', decoration: 'embroidery', color_name: 'Navy', sizes: { M: 1, L: 2 }, print_locations: ['Front'], estimate: { each_before_size_fees: 17.5, line_total: 52.5, prints: [] }, files: [] }],
      roster: [{ name: 'Jamie R', size: 'M', quantity: 1, number: '7', name_on_back: '' }, { name: 'Alex P', size: 'L', quantity: 2, number: '12', name_on_back: '' }] },
  });
  t.group_orders = [{ id: 'team-1', title: 'Rocky Tigers 12U', organizer_name: 'Coach Sam', status: 'Open', closes_on: '2027-01-15', price_each: 15, size_fees: { '2XL': 2.5 }, fundraiser: true, fundraiser_goal: 500, fundraiser_each: 3, design: { product: 'Essential T-Shirt', color_name: 'Navy' }, created_at: '2026-12-31T16:00:00Z' }];
  t.group_order_entries = [
    { id: 'te-1', group_order_id: 'team-1', person_name: 'Jamie R', size: 'M', quantity: 1, player_number: '7', pay_method: 'Venmo', paid: true },
    { id: 'te-2', group_order_id: 'team-1', person_name: 'Alex P', size: '2XL', quantity: 2, player_number: '12', pay_method: 'Cash', paid: false }];
  return t;
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';

  test(`web shop prices: cheapest blank, calculator price and publish (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport });
    try {
      await t.go('shop-prices');
      await t.page.waitForSelector('#sp-form');
      const rows = await t.page.$$eval('#sp-form tr[data-sp-row]', (r) => r.map((x) => x.dataset.spRow));
      assert.equal(rows.length, 14, 'one row per website garment');
      const teeBlank = await t.page.$eval('select[name="blank_tee"]', (s) => s.options[s.selectedIndex].text);
      assert.match(teeBlank, /cheapest/, 'cheapest blank picked first');
      assert.match(teeBlank, /Gildan 5000/, 'cheapest tee in the starting list');
      assert.equal(await t.page.inputValue('input[name="base_tee"]'), '15', 'starts from the website starting price');
      assert.equal(await t.page.inputValue('select[name="blank_premium-tee"]'), 'bc3001', 'premium tee keeps its premium blank, not the cheapest tee');
      assert.equal(await t.page.inputValue('select[name="blank_hoodie-heavy"]'), 'g18500', 'premium hoodie starts on Gildan 18500');
      assert.equal(await t.page.inputValue('select[name="blank_hoodie"]'), 'j996m', 'standard hoodie is the cheapest hoodie');
      await shot(t.page, `cc-${tag}-shop-prices`);
      await t.page.click('button[data-sp="use-calc"]');
      const filled = Number(await t.page.inputValue('input[name="base_tee"]'));
      assert.ok(filled > 5 && filled < 40, `calculator price filled in (${filled})`);
      await t.page.selectOption('select[name="blank_hoodie"]', 'g18500');
      assert.equal(await t.page.inputValue('select[name="blank_hoodie"]'), 'g18500', 'blank choice kept after redraw');
      await t.page.fill('input[name="z_2XL"]', '3');
      await t.page.fill('input[name="e_large"]', '16');
      await t.page.click('.sp-products > summary');
      await t.page.fill('input[name="prod_banner-vinyl"]', '55');
      await t.page.fill('input[name="t_e1"]', '15');
      await t.page.fill('input[name="bd_0"]', '6');
      await t.page.fill('textarea[name="pickup"]', 'Fridays 3 to 6 PM\nSaturday mornings');
      await t.page.click('button[data-sp="publish"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.table === 'site_content'));
      const [w] = await t.writes('upsert', 'site_content');
      const row = w.payload[0];
      assert.equal(row.key, 'shop_pricing_v1');
      const v = JSON.parse(row.value);
      assert.equal(v.base.tee, filled);
      assert.equal(v.sizeFee['2XL'], 3);
      assert.equal(v.emb.large, 16);
      assert.equal(v.products['banner-vinyl'], 55);
      assert.deepEqual(v.turnaround.emb, [10, 15]);
      assert.equal(v.bundles[0].pct, 6);
      assert.deepEqual(v.pickup, ['Fridays 3 to 6 PM', 'Saturday mornings']);
      assert.equal(v.blanks.hoodie, 'Gildan 18500 Heavy Blend Hoodie');
      assert.deepEqual(v.options, [['tee', 'premium-tee'], ['hoodie', 'hoodie-heavy']]);
      assert.ok(t.dialogs.some((d) => /Nobody is charged online/.test(d)), 'asks before publishing');
      const overflow = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `page is ${overflow}px wider than the screen`);
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });

  test(`team stores: who paid, collected vs owed, price and Venmo name (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport });
    try {
      await t.go('quotes');
      await t.page.waitForSelector('.sp-team');
      const text = await t.page.locator('.sp-team').innerText();
      assert.match(text, /Collected \$18\.00/);
      assert.match(text, /Still owed \$41\.00/);
      assert.match(text, /\$3\.00 raised for the team of \$500\.00 goal/);
      assert.match(text, /Venmo/);
      await t.page.locator('.sp-team').evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(t.page, `cc-${tag}-team-store`);
      await t.page.click('input[data-team-paid="te-2"]'); // the fake database does not change, so the box redraws unticked; the call is what matters
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'rpc' && c.table === 'group_order_mark_paid'));
      const paid = await t.page.evaluate(() => window.__fake.calls.find((c) => c.op === 'rpc' && c.table === 'group_order_mark_paid').payload);
      assert.deepEqual(paid, { p_entry: 'te-2', p_paid: true, p_method: null });
      await t.page.fill('input[data-team-price="team-1"]', '17.5');
      await t.page.click('button[data-sp="team-price"][data-id="team-1"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'rpc' && c.table === 'group_order_set_price'));
      const price = await t.page.evaluate(() => window.__fake.calls.find((c) => c.op === 'rpc' && c.table === 'group_order_set_price').payload);
      assert.equal(price.p_price, 17.5);
      assert.equal(price.p_fundraiser_each, 3);
      await t.go('shop-prices');
      await t.page.waitForSelector('#sp-venmo');
      await t.page.fill('#sp-venmo input[name="venmo"]', '@Sample-Venmo-Name');
      await t.page.click('button[data-sp="save-venmo"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.table === 'site_content' && c.payload[0].key === 'venmo_username'));
      const v = await t.page.evaluate(() => window.__fake.calls.find((c) => c.op === 'upsert' && c.payload[0].key === 'venmo_username').payload[0].value);
      assert.equal(v, 'Sample-Venmo-Name');
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });

  test(`send a proof from a quote request (${tag})`, async () => {
    const t = await harness.open({ tables: { ...tables(), proofs: [{ id: 'pf-old', user_id: OWNER_ID, quote_id: 'shop-1111-2222', title: 'First try', status: 'Changes requested', customer_note: 'Bigger logo please', created_at: '2026-12-31T17:00:00Z' }] }, viewport });
    try {
      await t.go('quotes');
      const slot = t.page.locator('[data-proofs-for="shop-1111-2222"]');
      await slot.locator('.sp-proof').waitFor();
      assert.match(await slot.innerText(), /Bigger logo please/);
      await slot.locator('summary').click();
      await slot.locator('input[name="title"]').fill('Front logo v2');
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
      await slot.locator('input[type="file"]').setInputFiles({ name: 'mockup.png', mimeType: 'image/png', buffer: png });
      await slot.locator('button[type="submit"]').click();
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'proofs'));
      const [w] = await t.writes('insert', 'proofs');
      assert.equal(w.payload.user_id, OWNER_ID);
      assert.equal(w.payload.quote_id, 'shop-1111-2222');
      assert.equal(w.payload.title, 'Front logo v2');
      assert.match(w.payload.image_data, /^data:image\/jpeg;base64,/);
      assert.ok(t.dialogs.some((d) => /approve it or ask for changes/.test(d)), 'asks before sending');
      await slot.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(t.page, `cc-${tag}-proofs`);
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });

  test(`group order in the quote inbox shows who's in and makes a draft invoice (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport });
    try {
      await t.go('quotes');
      const panel = t.page.locator('.sp-order', { hasText: 'GROUP ORDER' });
      await panel.waitFor();
      const text = await panel.innerText();
      assert.match(text, /Rocky Tigers 12U/);
      assert.match(text, /2 people/);
      await panel.locator('select[data-emb-by]').selectOption('Nick (local)');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'quote_requests' && c.payload.design_summary?.embroidery_by === 'Nick (local)'));
      await panel.locator('.sp-roster > summary').click();
      assert.match(await panel.innerText(), /Jamie R/);
      await panel.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(t.page, `cc-${tag}-group-order`);
      await panel.locator('button[data-sp="invoice"]').click();
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'business_invoices'));
      const [w] = await t.writes('insert', 'business_invoices');
      assert.deepEqual(w.payload.line_items.map((l) => [l.size, l.quantity, l.unit_price]), [['M', 1, 17.5], ['L', 2, 17.5]]);
      assert.match(w.payload.public_notes, /Website group order grp-3333/);
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });

  test(`shop order in the quote inbox makes a draft invoice (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport });
    try {
      await t.go('quotes');
      const shop = t.page.locator('.sp-order', { hasText: 'SHOP ORDER' });
      await shop.waitFor();
      const text = await shop.innerText();
      assert.match(text, /SHOP ORDER/);
      assert.match(text, /\$416\.90/);
      assert.match(text, /Not charged/);
      assert.match(await t.page.locator('.sp-sms').first().innerText(), /TEXT WHEN READY/);
      assert.match(text, /M × 10/);
      await shop.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await shot(t.page, `cc-${tag}-shop-order`);
      await shop.locator('button[data-sp="invoice"]').click();
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'business_invoices'));
      const [w] = await t.writes('insert', 'business_invoices');
      const inv = w.payload;
      assert.equal(inv.status, 'Draft');
      assert.equal(inv.customer_email, 'sam@example.com');
      assert.equal(inv.contact_id, 'c1', 'matched to the saved customer');
      assert.deepEqual(inv.line_items.map((l) => [l.size, l.quantity, l.unit_price]), [['S', 2, 31.88], ['M', 10, 31.88], ['XXL', 1, 34.38]]);
      assert.equal(inv.total, 416.94);
      assert.match(inv.public_notes, /Website shop order shop-111/);
      assert.ok(t.dialogs.some((d) => /Nothing is sent or charged/.test(d)), 'asks before making the draft');
      assert.deepEqual(t.errors, []);
    } finally { await t.close(); }
  });
}
