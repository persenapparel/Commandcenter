'use strict';
// The live POS (production build) must not tell staff or customers it is a staging,
// development or test build. Staging-only warnings stay in the source, marked
// data-staging-only, and the production build hides them.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=path=>fs.readFileSync(path,'utf8');
const PAGES=['register.html','display.html','index.html','admin.html','inventory.html','staff-test.html'];
const SCRIPTS=['register.js','swivel-mode.js','admin.js','epson-center.js','inventory.js','staff-test.js'];
// Wording that must not reach a production screen.
const BANNED=/Register \(Development\)|DEVELOPMENT BUILD|DISPLAY · DEVELOPMENT|CENTER · DEVELOPMENT|development design|Development test build|staging only|for staging|During staging|staging test|staging owner|staging register|staging checkout|staging access|staging inventory|staging database|staging POS|staging queue|staging integration|staging migration|staging responds|review staging|staging receipt|signs into staging|POS staging|Staging employee|STAGING INVENTORY|STAGING · |· STAGING|\(staging\)|test stock|Test copy|Test Checkout|test checkout|TEST STAGING|Real sales disabled|Not approved for live selling|Before taking real orders/;
// What the production build does to each page (pos/build-pages.mjs).
const productionMarkup=html=>html.replaceAll(' data-staging-only>',' data-staging-only hidden>');
// Drop elements the production build hides. They are simple, unnested elements.
const visibleMarkup=html=>html.replace(/<(\w+)\b[^>]*\sdata-staging-only hidden>[\s\S]*?<\/\1>/g,'');
const withoutComments=text=>text.replace(/<!--[\s\S]*?-->/g,'').replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,'');

test('production build hides staging-only markup and keeps it for staging',()=>{
 const build=read('pos/build-pages.mjs');
 assert.ok(build.includes("if(production)s=s.replaceAll(' data-staging-only>',' data-staging-only hidden>');"));
 let marked=0;
 for(const page of PAGES){
  const html=read('pos/'+page);
  const uses=(html.match(/\sdata-staging-only\b(?!\])/g)||[]).length;
  // Every marker must sit last in its tag so the build's replacement reaches it.
  assert.equal((html.match(/ data-staging-only>/g)||[]).length,uses,page);
  marked+=uses;
 }
 assert.equal(marked,5);
 for(const css of ['pos/pos.css','pos/admin.css','pos/index.html'])
  assert.ok(read(css).includes('[data-staging-only][hidden]{display:none!important}'),css);
});

test('production pages show no staging, development or test-build wording',()=>{
 for(const page of PAGES){
  const visible=withoutComments(visibleMarkup(productionMarkup(read('pos/'+page))));
  const hit=visible.match(BANNED);
  assert.equal(hit,null,page+': '+(hit&&hit[0]));
 }
});

test('production messages in scripts show no staging wording',()=>{
 for(const script of SCRIPTS){
  const code=withoutComments(read('pos/'+script))
   // Database error text the code matches on is not shown to anyone.
   .replace("includes('No active staging register')",'');
  const hit=code.match(BANNED);
  assert.equal(hit,null,script+': '+(hit&&hit[0]));
 }
});

test('staging builds still carry the release warnings',()=>{
 assert.ok(read('pos/register.html').includes('<div class="tag" data-staging-only>Not approved for live selling</div>'));
 assert.ok(read('pos/admin.html').includes('<div class="env" data-staging-only>TEST STAGING · NOT LIVE SALES</div>'));
 assert.ok(read('pos/index.html').includes('data-staging-only>Development test build'));
 assert.ok(read('pos/index.html').includes('<section class="note" data-staging-only><h3>Before taking real orders</h3>'));
});

test('owner sign-in prompts name the POS owner account, not the Command Center',()=>{
 assert.ok(read('pos/register.js').includes("notice('Sign in with your POS owner account')"));
 assert.ok(!read('pos/register.js').includes('Sign in with your Command Center account'));
 assert.ok(read('pos/admin.js').includes("say('Sign in with your POS owner account.')"));
});

test('a refused badge sign-in mentions the 15-minute pause after 5 wrong tries',()=>{
 assert.ok(read('pos/swivel-mode.js').includes('SHIFT-DENIED: The sign-in server rejected the badge/PIN. After 5 wrong tries, badge sign-in pauses for 15 minutes.'));
});
