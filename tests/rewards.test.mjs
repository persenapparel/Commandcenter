// Rewards & affiliates page: gift cards, friend referrals and affiliates. Fake Supabase only; nothing real is touched.
// Run: node --test tests/rewards.test.mjs   (needs Playwright + Chromium). SHOP_SHOTS_LOG=1 prints screenshots.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness, sampleData, OWNER_ID } from './helpers/command-center-harness.mjs';

let harness;
before(async () => { harness = await startHarness(); });
after(async () => { await harness?.close(); });
async function shot(page, name) { if (!process.env.SHOP_SHOTS_LOG) return; const buf = await page.screenshot({ fullPage: false }); console.log(`SHOT ${name} ${buf.toString('base64')}`); }
const calls = (page, op, table) => page.evaluate(([o, t]) => window.__fake.calls.filter((c) => c.op === o && c.table === t).map((c) => c.payload), [op, table]);

function tables() {
  const t = sampleData();
  t.gift_cards = [{ id: 'gc-1', code: 'SS-ABCD-2345', amount: 50, balance: 50, note: 'Venmo from Jane', active: true, created_at: '2026-12-31T12:00:00Z' }];
  t.affiliates = [
    { id: 'af-1', name: 'Sam Seller', phone: '555-0100', how_sell: 'Little league parents', payout_method: 'Venmo', status: 'Pending', code: null, rate_pct: 5, credit_rate_pct: 8, created_at: '2026-12-31T12:00:00Z' },
    { id: 'af-2', name: 'Pat Partner', phone: '', how_sell: 'Gyms', payout_method: 'Store credit', status: 'Approved', code: 'PAT', rate_pct: 5, credit_rate_pct: 8, created_at: '2026-12-30T12:00:00Z' }];
  t.affiliate_commissions = [{ id: 'cm-1', affiliate_id: 'af-2', quote_id: 'old-1', garment_subtotal: 300, rate_pct: 8, amount: 24, status: 'Earned', paid_at: null, created_at: '2026-12-30T12:00:00Z' }];
  t.referral_credits = [];
  t.site_content = [...(t.site_content || []), { key: 'referral_credit', value: '10' }];
  t.quote_requests = [
    { id: 'q-ref', user_id: OWNER_ID, contact_name: 'Friend Fran', status: 'Paid', created_at: '2026-12-31T14:00:00Z', design_summary: { kind: 'shop_order', referral_code: 'K7M2QX' } },
    { id: 'q-aff', user_id: OWNER_ID, contact_name: 'Gym Owner', status: 'Paid', created_at: '2026-12-31T15:00:00Z', design_summary: { kind: 'shop_order', affiliate_code: 'PAT', gift_card: { code: 'SS-ABCD-2345', credit: 50 } } }];
  return t;
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';
  test(`rewards: gift cards, friend credit, affiliates (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport, rpc: { referral_owner: { data: 'user-referrer', error: null } } });
    try {
      await t.go('rewards');
      await t.page.waitForSelector('#rw-gift');
      const text = await t.page.textContent('#rw-root');
      assert.match(text, /SS-ABCD-2345/, 'gift card listed');
      assert.match(text, /Owed to affiliates\s*\$24\.00/, 'owed total');
      assert.match(text, /Pat Partner.*8%/s, 'store-credit affiliate shows the 8% rate');
      await shot(t.page, `cc-rewards-${tag}`);
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 2, `no sideways scroll (${wide}px)`);

      await t.page.fill('#rw-gift input[name="amount"]', '40');
      await t.page.fill('#rw-gift input[name="note"]', 'Cash Dec 31');
      await t.page.click('#rw-gift button[type="submit"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'gift_cards'));
      const gc = (await calls(t.page, 'insert', 'gift_cards'))[0];
      assert.match(gc.code, /^SS-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, 'code format');
      assert.equal(gc.amount, 40); assert.equal(gc.balance, 40);

      await t.page.click('[data-rw="ref"][data-id="q-ref"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'referral_credits'));
      const rc = (await calls(t.page, 'insert', 'referral_credits'))[0];
      assert.deepEqual([rc.referrer_id, rc.quote_id, rc.amount], ['user-referrer', 'q-ref', 10]);

      await t.page.fill('.rw-sub[data-for="q-aff"]', '400');
      await t.page.click('[data-rw="comm"][data-id="q-aff"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'insert' && c.table === 'affiliate_commissions'));
      const cm = (await calls(t.page, 'insert', 'affiliate_commissions'))[0];
      assert.deepEqual([cm.affiliate_id, cm.garment_subtotal, cm.rate_pct, cm.amount], ['af-2', 400, 8, 32], '8% store-credit rate on garments only');

      await t.page.fill('.rw-code[data-for="af-1"]', 'sam12');
      await t.page.click('[data-rw="approve"][data-id="af-1"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'rpc' && c.table === 'affiliate_decide'));
      const ap = (await calls(t.page, 'rpc', 'affiliate_decide'))[0];
      assert.deepEqual([ap.p_id, ap.p_status, ap.p_code], ['af-1', 'Approved', 'SAM12']);

      await t.page.click('[data-rw="paid"][data-id="cm-1"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'update' && c.table === 'affiliate_commissions'));
      assert.equal((await calls(t.page, 'update', 'affiliate_commissions'))[0].status, 'Paid');
    } finally { await t.close(); }
  });

  test(`rewards: says it switches on after setup when tables are missing (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport, fail: { gift_cards: 'relation "public.gift_cards" does not exist' } });
    try {
      await t.go('rewards');
      await t.page.waitForSelector('.rw-off');
      assert.match(await t.page.textContent('.rw-off'), /after setup/);
    } finally { await t.close(); }
  });
}

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';
  test(`reviews & instagram: rating badge and picked posts (${tag})`, async () => {
    const t0 = tables();
    t0.site_content = [...(t0.site_content || []), { key: 'instagram_posts_v1', value: JSON.stringify([{ id: 'p1', link: 'https://www.instagram.com/p/AAA/', imageUrl: 'https://example.invalid/a.png', caption: 'Fishing club back print', published: true }]) }];
    const t = await harness.open({ tables: t0, viewport });
    try {
      await t.go('social');
      await t.page.waitForSelector('#sc-rating');
      assert.match(await t.page.textContent('#sc-root'), /Fishing club back print/, 'saved post listed');
      await t.page.fill('#sc-rating input[name="rating"]', '4.9');
      await t.page.fill('#sc-rating input[name="count"]', '23');
      await t.page.click('#sc-rating button[type="submit"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.payload[0].key === 'google_rating_v1'));
      const r = JSON.parse((await calls(t.page, 'upsert', 'site_content')).find((p) => p[0].key === 'google_rating_v1')[0].value);
      assert.deepEqual([r.rating, r.count], [4.9, 23]);
      await t.page.fill('#sc-ig input[name="link"]', 'https://www.instagram.com/p/BBB123/');
      await t.page.setInputFiles('#sc-ig input[name="pic"]', { name: 'post.png', mimeType: 'image/png', buffer: PNG });
      await t.page.fill('#sc-ig input[name="caption"]', 'New hoodies');
      await shot(t.page, `cc-social-${tag}`);
      await t.page.click('#sc-ig button[type="submit"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.payload[0].key === 'instagram_posts_v1'));
      assert.match((await calls(t.page, 'upload', 'site-photos'))[0].path, /^site\/ig-/);
      const posts = JSON.parse((await calls(t.page, 'upsert', 'site_content')).find((p) => p[0].key === 'instagram_posts_v1')[0].value);
      assert.equal(posts.length, 2); assert.equal(posts[0].link, 'https://www.instagram.com/p/BBB123/'); assert.equal(posts[0].published, true);
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 2, `no sideways scroll (${wide}px)`);
    } finally { await t.close(); }
  });
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';
  test(`spirit stores: create a store and see orders by batch (${tag})`, async () => {
    const t0 = tables();
    t0.site_content = [...(t0.site_content || []), { key: 'spirit_stores_v1', value: JSON.stringify([{ slug: 'rp-lacrosse', code: 'Xy7Kq2Lm9Pw4', name: 'Rocky Lacrosse', org: 'Youth lacrosse', accent: '#7a1f2b', batches: ['2027-02-15'], items: [{ id: 'tee', price: 18 }], published: true }]) }];
    t0.quote_requests = [...t0.quote_requests,
      { id: 'sp-1', name: 'Parent A', email: 'a@example.com', status: 'New', created_at: '2026-12-31T10:00:00Z', design_summary: { kind: 'spirit_order', store: 'rp-lacrosse', batch: '2027-02-15', estimated_total: 36, items: [{ product: 'Essential T-Shirt', sizes: { M: 2 } }] } },
      { id: 'sp-2', name: 'Parent B', email: 'b@example.com', status: 'New', created_at: '2026-12-31T11:00:00Z', design_summary: { kind: 'spirit_order', store: 'rp-lacrosse', batch: '2027-02-15', estimated_total: 18, items: [{ product: 'Essential T-Shirt', sizes: { M: 1, L: 1 } }] } }];
    const t = await harness.open({ tables: t0, viewport });
    try {
      await t.go('spirit');
      await t.page.waitForSelector('[data-sp="new"]');
      assert.match(await t.page.textContent('#sp-root'), /Batch 2027-02-15 · 2 orders/, 'orders grouped by batch');
      assert.match(await t.page.textContent('#sp-root'), /Essential T-Shirt: M×3, L×1/, 'sizes added up for the batch');
      await t.page.click('[data-sp="new"]');
      await t.page.fill('#sp-store input[name="name"]', 'Miller Place Band');
      await t.page.fill('#sp-store textarea[name="batches"]', '2027-03-01\n2027-05-01');
      await t.page.check('#sp-store input[name="on_hoodie"]'); await t.page.fill('#sp-store input[name="price_hoodie"]', '35');
      await t.page.check('#sp-store input[name="published"]');
      await shot(t.page, `cc-spirit-${tag}`);
      await t.page.click('#sp-store button[type="submit"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.payload[0].key === 'spirit_stores_v1'));
      const list = JSON.parse((await calls(t.page, 'upsert', 'site_content')).find((p) => p[0].key === 'spirit_stores_v1')[0].value);
      assert.equal(list.length, 2);
      assert.deepEqual([list[1].slug, list[1].batches, list[1].items[0].price, list[1].published], ['miller-place-band', ['2027-03-01', '2027-05-01'], 35, true]);
      assert.match(list[1].code, /^[A-Za-z0-9]{12}$/, 'new store gets a private code');
      assert.match(await t.page.textContent('#sp-root'), /#\/spirit\/[A-Za-z0-9]{12}/, 'private link shown to copy');
    } finally { await t.close(); }
  });
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';
  test(`gallery & directory: approve a customer photo and a listing (${tag})`, async () => {
    const t0 = tables();
    t0.quote_requests = [...t0.quote_requests,
      { id: 'pw-1', email: 'fan@example.com', status: 'New', created_at: '2026-12-31T10:00:00Z', design_summary: { kind: 'photo_wall', photo: 'data:image/png;base64,' + PNG.toString('base64'), caption: 'Club tees on the boat', show_name: 'Sam', consent: true } },
      { id: 'dl-1', email: 'shop@example.com', status: 'New', created_at: '2026-12-31T11:00:00Z', design_summary: { kind: 'directory_listing', listing: { name: 'Gifted Gifts Galore', town: 'Miller Place', kind: 'Gift shop', url: 'https://example.com', blurb: 'Gifts for every occasion' } } },
      { id: 'dl-old', email: 'old@example.com', status: 'Closed', created_at: '2026-12-30T11:00:00Z', design_summary: { kind: 'directory_listing', listing: { name: 'Already Set Aside' } } }];
    const t = await harness.open({ tables: t0, viewport });
    try {
      await t.go('gallery');
      await t.page.waitForSelector('#gl-ba');
      const text = await t.page.textContent('#gl-root');
      assert.match(text, /Waiting for you \(2\)/); assert.doesNotMatch(text, /Already Set Aside/);
      await shot(t.page, `cc-gallery-${tag}`);
      await t.page.click('[data-gl="ok-photo"][data-id="pw-1"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.payload[0].key === 'photo_wall_v1'));
      assert.match((await calls(t.page, 'upload', 'site-photos'))[0].path, /^site\/wall-/);
      const wall = JSON.parse((await calls(t.page, 'upsert', 'site_content')).find((p) => p[0].key === 'photo_wall_v1')[0].value);
      assert.deepEqual([wall[0].caption, wall[0].name, wall[0].published, wall[0].fromRequest], ['Club tees on the boat', 'Sam', true, 'pw-1']);
      await t.page.click('[data-gl="ok-dir"][data-id="dl-1"]');
      await t.page.waitForFunction(() => window.__fake.calls.some((c) => c.op === 'upsert' && c.payload[0].key === 'business_directory_v1'));
      const dir = JSON.parse((await calls(t.page, 'upsert', 'site_content')).find((p) => p[0].key === 'business_directory_v1')[0].value);
      assert.deepEqual([dir[0].name, dir[0].town, dir[0].url], ['Gifted Gifts Galore', 'Miller Place', 'https://example.com']);
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 2, `no sideways scroll (${wide}px)`);
    } finally { await t.close(); }
  });
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';
  test(`client payments: switched off by default, nothing saved (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport });
    try {
      const WRITES = ['insert', 'update', 'upsert', 'delete', 'upload', 'invoke'];
      const before = await t.page.evaluate((w) => window.__fake.calls.filter((c) => w.includes(c.op) && !String(c.table || '').startsWith('cc_web')).length, WRITES);
      await t.go('client-payments');
      await t.page.waitForSelector('#cp-root .cp-badge');
      await t.page.waitForTimeout(400);
      assert.equal((await t.page.textContent('#cp-root .cp-badge')).trim(), 'Off');
      const text = await t.page.textContent('#cp-root');
      assert.match(text, /switched off/); assert.match(text, /own Stripe, Square or PayPal/); assert.match(text, /What turning it on would take/);
      assert.ok(await t.page.isDisabled('#cp-root .cp-off button'), 'sign-up button is off');
      const after = await t.page.evaluate((w) => window.__fake.calls.filter((c) => w.includes(c.op)).map((c) => c.op + ':' + (c.table || '')), WRITES);
      assert.equal(after.length, before, `nothing saved or sent by this page (${after.slice(before).join(', ')})`);
      await shot(t.page, `cc-client-payments-${tag}`);
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 2, `no sideways scroll (${wide}px)`);
    } finally { await t.close(); }
  });
}

for (const viewport of [{ width: 1366, height: 900 }, { width: 390, height: 844 }]) {
  const tag = viewport.width < 700 ? 'phone' : 'desktop';
  test(`customer messages: both messages off by default, nothing sent (${tag})`, async () => {
    const t = await harness.open({ tables: tables(), viewport });
    try {
      const WRITES = ['insert', 'update', 'upsert', 'delete', 'upload', 'invoke'];
      const before = await t.page.evaluate((w) => window.__fake.calls.filter((c) => w.includes(c.op)).length, WRITES);
      await t.go('customer-messages');
      await t.page.waitForSelector('#cm-root #cm-review .cm-badge');
      await t.page.waitForTimeout(400);
      assert.equal((await t.page.textContent('#cm-review .cm-badge')).trim(), 'Off');
      assert.equal((await t.page.textContent('#cm-text .cm-badge')).trim(), 'Off');
      const text = await t.page.textContent('#cm-root');
      assert.match(text, /Send update button/); assert.match(text, /ticked the box/); assert.match(text, /What turning it on takes/);
      const sent = await t.page.evaluate(() => window.PersenCustomerMessages.after({ kind: 'invoice', id: 'i1', stage: 'picked_up', email: 'pat@example.com', name: 'Pat' }));
      assert.deepEqual(sent, [], 'nothing goes out while switched off');
      const after = await t.page.evaluate((w) => window.__fake.calls.filter((c) => w.includes(c.op)).map((c) => c.op + ':' + (c.table || '')), WRITES);
      assert.equal(after.length, before, `nothing saved or sent by this page (${after.slice(before).join(', ')})`);
      await shot(t.page, `cc-customer-messages-${tag}`);
      const wide = await t.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(wide <= 2, `no sideways scroll (${wide}px)`);
    } finally { await t.close(); }
  });
}
