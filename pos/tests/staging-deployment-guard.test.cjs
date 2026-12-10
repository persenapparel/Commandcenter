'use strict';
/* Release candidate guard: verify external deployment configuration is not
   silently replaced by a stale guest preview. No credentials/network needed. */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const build=fs.readFileSync('pos/build-pages.mjs','utf8');
const guest=fs.readFileSync('pos/build-guest-pages.mjs','utf8');

test('real cashier Pages deployment must name an explicit guest origin',()=>{
 assert.match(build,/if\(!ciDryRun&&!process\.env\.POS_GUEST_ENTRY_URL\)/);
 assert.match(build,/Set POS_GUEST_ENTRY_URL to the verified isolated guest deployment/);
 assert.match(build,/secureGuestEntry\(process\.env\.POS_GUEST_ENTRY_URL\|\|guestFallback\)/);
 assert.match(build,/guestOrigin:new URL\(guestEntry\)\.origin/);
});
test('production cashier accepts only the original register project and pinned guest route',()=>{
 const env={...process.env,CF_PAGES:'1',CF_PAGES_BRANCH:'pos-domain-hostname-20261119',CF_PAGES_PROJECT_NAME:'persen-pos-staging',
  CF_PAGES_COMMIT_SHA:'a'.repeat(40),POS_DEPLOYMENT_ENV:'production',
  POS_SUPABASE_URL:'https://naaqcspvbntzdtwuchrr.supabase.co',POS_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  POS_GUEST_ENTRY_URL:'https://41a546cf.commandcenter-4yg.pages.dev/pos-guest/'};
 const run=overrides=>spawnSync(process.execPath,['pos/build-pages.mjs'],{env:{...env,...overrides},encoding:'utf8'});
 const wrongProject=run({POS_SUPABASE_URL:'https://icxeuhkqxxhdkfdappio.supabase.co'});
 assert.notEqual(wrongProject.status,0);
 assert.match(wrongProject.stderr,/Supabase project do not match/);
 for(const overrides of [
  {POS_SUPABASE_PUBLISHABLE_KEY:'sb_secret_fixture'},
  {POS_GUEST_ENTRY_URL:'https://41a546cf.commandcenter-4yg.pages.dev/pos-guest-production/'},
  {CF_PAGES_BRANCH:'preview'}
 ])assert.notEqual(run(overrides).status,0);
 assert.match(build,/const expectedHost='naaqcspvbntzdtwuchrr\.supabase\.co'/);
});
test('production uses the customer page pinned in code (owner approved Dec 10)',()=>{
 assert.match(build,/const PRODUCTION_GUEST_ENTRY='https:\/\/[a-f0-9]{8}\.commandcenter-4yg\.pages\.dev\/pos-guest\/';/);
 assert.match(build,/const guestEntry=production\?secureGuestEntry\(PRODUCTION_GUEST_ENTRY\):configuredGuestEntry;/);
 const pinned=build.match(/const PRODUCTION_GUEST_ENTRY='([^']+)'/)[1];
 const fs2=require('node:fs'),os=require('node:os'),path=require('node:path');
 const env={...process.env,CF_PAGES:'1',CF_PAGES_BRANCH:'pos-domain-hostname-20261119',CF_PAGES_PROJECT_NAME:'persen-pos-staging',
  CF_PAGES_COMMIT_SHA:'b'.repeat(40),POS_DEPLOYMENT_ENV:'production',
  POS_SUPABASE_URL:'https://naaqcspvbntzdtwuchrr.supabase.co',POS_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture',
  POS_GUEST_ENTRY_URL:'https://41a546cf.commandcenter-4yg.pages.dev/pos-guest/'};
 delete env.CI;
 const r=spawnSync(process.execPath,['pos/build-pages.mjs'],{env,encoding:'utf8'});
 assert.equal(r.status,0,r.stderr);
 const cfg=fs2.readFileSync(path.join('pos-dist','handoff-config.js'),'utf8');
 assert.ok(cfg.includes(new URL(pinned).origin),'built cashier points at the pinned customer page');
 assert.ok(!cfg.includes('41a546cf'),'dashboard value is not used in production');
});
test('customer project must use three distinct explicit HTTPS origins',()=>{
 assert.match(guest,/POS_GUEST_ORIGIN/);
 assert.match(guest,/POS_CASHIER_ORIGIN/);
 assert.match(guest,/POS_GUEST_API_ORIGIN/);
 assert.match(guest,/new Set\(\[g,c,a\]\)\.size!==3/);
 assert.match(guest,/frame-ancestors \$\{c\}/);
 assert.match(guest,/connect-src \$\{a\}/);
});
