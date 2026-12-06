'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {verify}=require('../deployment-readiness.js');

const commit='a'.repeat(40);
const base='https://a6e742ad.commandcenter-4yg.pages.dev';
const entry=base+'/pos-guest-production/';

test('production manifest pins the immutable production checkout route',()=>{
 const config={environment:'production',guestEntryUrl:entry};
 const manifest={...config,guestOrigin:base,commit};
 assert.equal(verify(manifest,config).configured,true);
 assert.equal(verify({...manifest,environment:'staging'},config).configured,false);
 for(const url of [base+'/pos-guest/','https://commandcenter-4yg.pages.dev/pos-guest-production/']){
  assert.equal(verify({...manifest,guestEntryUrl:url,guestOrigin:new URL(url).origin},{...config,guestEntryUrl:url}).configured,false);
 }
});

test('guest routes select separate projects and production accepts only the live cashier',()=>{
 const source=fs.readFileSync('pos-guest/guest.js','utf8');
 function loadRoute(pathname){
  const context={URL,document:{getElementById:()=>({})},window:{location:{pathname}}};
  const boundary=source.indexOf('let token=');
  assert.ok(boundary>0);
  return vm.runInNewContext(source.slice(0,boundary)+'return {BASE,cashierOrigin};})();',context);
 }
 const production=loadRoute('/pos-guest-production/');
 assert.equal(production.BASE,'https://icxeuhkqxxhdkfdappio.supabase.co/functions/v1/pos-guest-checkout');
 assert.equal(production.cashierOrigin('https://pos.persenapparel.com'),true);
 assert.equal(production.cashierOrigin('https://persen-pos-staging.pages.dev'),false);
 const staging=loadRoute('/pos-guest/');
 assert.equal(staging.BASE,'https://naaqcspvbntzdtwuchrr.supabase.co/functions/v1/pos-guest-checkout');
 assert.equal(staging.cashierOrigin('https://persen-pos-staging.pages.dev'),true);
});
