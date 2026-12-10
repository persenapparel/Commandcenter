'use strict';
// Product photo tiles and quick custom amounts (owner request, Dec 9).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const read = (f) => fs.readFileSync(f, 'utf8');
// 1x1 transparent PNG: stands in for a product photo.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

test('register loads photos before register.js; build ships and versions the file', () => {
  const html = read('pos/register.html'), build = read('pos/build-pages.mjs');
  assert.match(html, /<script defer src="product-photos\.js"><\/script>(<script defer src="[a-z-]+\.js"><\/script>)*<script defer src="register\.js"><\/script>/);
  assert.match(build, /for\(const f of \['product-photos\.js',/);
  assert.match(build, /'fix-it\.js','product-photos\.js'[,\]]/);
});

test('quick amounts follow the same owner-only rules as the custom item form', () => {
  const js = read('pos/register.js'), html = read('pos/register.html');
  assert.match(html, /<\/form><div id="quick-amounts" class="quick-amounts" role="group" aria-label="Quick custom amounts"><\/div>/);
  assert.match(html, /<input name="name" maxlength="120" placeholder="Custom item name \(optional\)">/);
  const fn = js.slice(js.indexOf('function addCustomItem('), js.indexOf("by('custom').onsubmit"));
  for (const rule of ["canUseRegister", "employeeMode==='inventory'", "activeStaffRole()!=='owner'", 'if(checkout)', 'cents<=0']) assert.ok(fn.includes(rule), 'missing rule ' + rule);
  assert.match(fn, /\|\|'Custom sale'/);
  assert.match(js, /quickAmounts:\[5,10,15,20,25,45\]/);
  assert.match(js, /function renderQuickAmounts\(list\)\{[^\n]*for\(const d of list\)/);
  assert.match(js, /if\(addCustomItem\(name,cents\)\)/);
  assert.match(js, /other\.textContent='Other amount'/);
  assert.match(read('pos/fix-it.css'), /body:not\(\[data-staff-role="owner"\]\) \.quick-amounts,body\[data-employee-mode="inventory"\] \.quick-amounts\{display:none!important\}/);
  assert.match(js, /tile\.append\(icon,badge,\.\.\.\(photoBox\?\[photoBox\]:\[\]\),title,detail,/);
});

test('photo loader is read-only and sends no sign-in token', () => {
  const src = read('pos/product-photos.js').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(src, /Authorization|apikey|access_token|PA\.db|localStorage|sessionStorage|method:\s*'POST'/);
  assert.match(src, /credentials: 'omit'/);
});

test('in the browser: photos load once, bad files are ignored, failures keep the icons', async (t) => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { t.skip('playwright not installed'); return; }
  const browser = await chromium.launch();
  try {
    for (const mode of ['ok', 'down']) {
      const ctx = await browser.newContext(); const page = await ctx.newPage();
      const calls = []; const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const fn = 'https://naaqcspvbntzdtwuchrr.supabase.co/functions/v1/holiday-store/';
      await ctx.route('**/*', async (r) => {
        const u = r.request().url();
        if (u === 'https://pos.persenapparel.com/register.html') return r.fulfill({ contentType: 'text/html', body: '<script>window.PERSEN_CONFIG={supabaseUrl:"https://naaqcspvbntzdtwuchrr.supabase.co"}</script><script src="product-photos.js"></script>' });
        if (u === 'https://pos.persenapparel.com/product-photos.js') return r.fulfill({ contentType: 'text/javascript', body: read('pos/product-photos.js') });
        if (u.startsWith(fn)) {
          calls.push({ u: u.slice(fn.length), auth: r.request().headers().authorization || null });
          if (mode === 'down') return r.fulfill({ status: 503, body: '{}' });
          if (u.endsWith('/catalog')) return r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': 'https://pos.persenapparel.com' }, body: JSON.stringify([{ id: 's-red', photo: 'hoodie-red' }, { id: 's-red2', photo: 'hoodie-red' }, { id: 's-bad', photo: 'tee-bad' }, { id: 's-evil', photo: '../x' }]) });
          if (u.endsWith('/media/hoodie-red')) return r.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': 'https://pos.persenapparel.com' }, body: PNG });
          if (u.endsWith('/media/tee-bad')) return r.fulfill({ contentType: 'text/html', headers: { 'access-control-allow-origin': 'https://pos.persenapparel.com' }, body: '<b>no</b>' });
        }
        return r.fulfill({ status: 404, body: '' });
      });
      await page.goto('https://pos.persenapparel.com/register.html');
      const got = await page.evaluate(async () => {
        let ready = 0; window.PersenPOSPhotos.onReady(() => { ready++; });
        await window.PersenPOSPhotos.load(); await window.PersenPOSPhotos.load(); // second call does nothing
        const P = window.PersenPOSPhotos;
        return { ready, red: P.photoFor(['nope', 's-red']), red2: P.photoFor(['s-red2']), bad: P.photoFor(['s-bad']), none: P.photoFor([]) };
      });
      if (mode === 'ok') {
        assert.match(got.red, /^blob:https:\/\/pos\.persenapparel\.com\//); assert.equal(got.red2, got.red, 'one download per photo');
        assert.equal(got.bad, null, 'non-image ignored'); assert.equal(got.ready, 1);
        assert.deepEqual(calls.map((c) => c.u).sort(), ['catalog', 'media/hoodie-red', 'media/tee-bad'], 'unsafe keys are never requested; nothing twice');
      } else {
        assert.deepEqual(got, { ready: 0, red: null, red2: null, bad: null, none: null });
        assert.deepEqual(calls.map((c) => c.u), ['catalog']);
      }
      assert.ok(calls.every((c) => c.auth === null), 'no sign-in token sent');
      assert.deepEqual(errors, []);
      await ctx.close();
    }
  } finally { await browser.close(); }
});
