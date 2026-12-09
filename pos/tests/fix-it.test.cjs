'use strict';
// POS "Fix it" button (owner request, Dec 9): reload with a fresh connection without losing sales.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), http = require('node:http'), path = require('node:path');
const read = (f) => fs.readFileSync(f, 'utf8');

test('register loads Fix it and the build ships and versions it', () => {
  const html = read('pos/register.html'), build = read('pos/build-pages.mjs');
  assert.match(html, /<script defer src="pin-pad\.js"><\/script><script defer src="fix-it\.js"><\/script>/);
  assert.match(html, /href="clean-look\.css"><link rel="stylesheet" href="fix-it\.css">/);
  assert.match(build, /for\(const f of \[[^\]]*'fix-it\.js','fix-it\.css',/);
  assert.match(build, /'pin-pad\.js','fix-it\.js'[,\]]/);
  assert.match(read('pos/register.js'), /window\.PersenPOSRegisterState=\(\)=>\(\{cartItems:cart\.length,checkout:!!checkout,busy:!!busy\}\);\s*$/);
});

test('the customer overlay sits above the Fix it button', () => {
  const overlay = Number(/\.swivel-overlay\{[^}]*z-index:(\d+)/.exec(read('pos/swivel-mode.css'))[1]);
  const fix = Number(/\.pos-fix-it\{[^}]*z-index:(\d+)/.exec(read('pos/fix-it.css'))[1]);
  assert.ok(overlay > fix + 1, 'customer screen must cover the cashier-only button');
});

test('Fix it never deletes anything: no storage clearing and no database writes', () => {
  const src = read('pos/fix-it.js').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|caches\.|\.from\(|\.rpc\(|\.insert|\.update|\.delete\((?!'fixed')|signOut/);
});

test('in the browser: warns about an unpaid cart, blocks during customer handoff, stays put offline, reloads online', async (t) => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { t.skip('playwright not installed'); return; }
  const page = `<!doctype html><html><head><link rel="stylesheet" href="fix-it.css"></head><body><p>Register</p>
<script>window.__state={cartItems:2,checkout:false,busy:false};window.PersenPOSRegisterState=()=>window.__state;window.__swivel=false;window.PersenPOSSwivel={active:()=>window.__swivel};</script>
<script defer src="fix-it.js"></script></body></html>`;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/register.html') { res.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' }); return res.end(req.method === 'HEAD' ? '' : page); }
    const f = path.join('pos', path.basename(u.pathname));
    if (/^\/fix-it\.(js|css)$/.test(u.pathname)) { res.writeHead(200, { 'content-type': u.pathname.endsWith('.js') ? 'text/javascript' : 'text/css' }); return res.end(fs.readFileSync(f)); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  try {
    const p = await browser.newPage({ viewport: { width: 820, height: 1180 } });
    const dialogs = [], errors = []; let answer = false;
    p.on('dialog', (d) => { dialogs.push(d.message()); answer ? d.accept() : d.dismiss(); });
    p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(base + '/register.html');
    const btn = p.locator('#pos-fix-it');
    await btn.waitFor();
    await p.evaluate(() => { window.__marker = 1; });
    // Customer has the iPad: refused without a question.
    await p.evaluate(() => { window.__swivel = true; }); await btn.click();
    assert.match(await p.textContent('#pos-fix-it-note'), /customer has the iPad/);
    assert.equal(dialogs.length, 0);
    await p.evaluate(() => { window.__swivel = false; });
    // Cancel: nothing happens, and the unpaid cart warning was shown.
    await btn.click(); await p.waitForTimeout(200);
    assert.match(dialogs[0], /2 item\(s\) in the cart have NOT been paid and will be cleared/);
    assert.match(dialogs[0], /Completed sales, payments and drawer counts are saved/);
    assert.equal(await p.evaluate(() => window.__marker), 1);
    // Open checkout: told it comes back, no cart warning.
    await p.evaluate(() => { window.__state = { cartItems: 2, checkout: true, busy: false }; }); await btn.click(); await p.waitForTimeout(200);
    assert.match(dialogs[1], /open checkout is saved and will come back/); assert.doesNotMatch(dialogs[1], /will be cleared/);
    // Busy: refused.
    await p.evaluate(() => { window.__state = { cartItems: 0, checkout: false, busy: true }; }); await btn.click();
    assert.match(await p.textContent('#pos-fix-it-note'), /saving something right now/); assert.equal(dialogs.length, 2);
    await p.evaluate(() => { window.__state = { cartItems: 0, checkout: false, busy: false }; });
    // Offline: no reload.
    answer = true;
    await p.route('**/register.html?ping=*', (r) => r.abort());
    await btn.click();
    await p.waitForFunction(() => /No internet connection/.test(document.getElementById('pos-fix-it-note')?.textContent || ''));
    assert.equal(await p.evaluate(() => window.__marker), 1); assert.equal(await btn.isEnabled(), true);
    await p.unroute('**/register.html?ping=*');
    // Online: reloads, cleans the address and confirms.
    await Promise.all([p.waitForEvent('load'), btn.click()]);
    await p.waitForFunction(() => /Fixed/.test(document.getElementById('pos-fix-it-note')?.textContent || ''));
    assert.equal(await p.evaluate(() => window.__marker), undefined);
    assert.doesNotMatch(p.url(), /fixed=/);
    const box = await btn.boundingBox(); assert.ok(box.height >= 44, 'easy to tap');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); server.close(); }
});
