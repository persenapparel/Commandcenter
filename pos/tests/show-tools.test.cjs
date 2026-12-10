'use strict';
// Show tools (Dec 10): hold sale, scan-to-pay links, today's tally, cash count, no-internet guard.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
globalThis.qrcode=require('../vendor-qrcode.js');
const T=require('../show-tools.js');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');

test('Venmo link fills in the amount; Apple Pay link opens Messages to the owner number',()=>{
 assert.equal(T.venmoLink('@persenapparel',4500,'Persen Apparel'),'https://venmo.com/persenapparel?txn=pay&amount=45.00&note=Persen%20Apparel');
 assert.equal(T.venmoLink('@bad handle',4500),'');
 assert.equal(T.venmoLink('@persenapparel',0),'');
 assert.equal(T.messagesLink('(631) 644-0633'),'sms:+16316440633');
 assert.equal(T.messagesLink('123'),'');
});
test('QR codes are made locally (no outside service)',()=>{
 const m=T.qrMatrix(T.venmoLink('@persenapparel',4500));
 assert.ok(Array.isArray(m)&&m.length>=21&&m.every(r=>r.length===m.length));
 const src=read('show-tools.js');
 assert.doesNotMatch(src,/fetch\(|XMLHttpRequest|api\.qrserver|chart\.googleapis/);
});
test('held sales keep at most 10, survive bad storage and drop broken entries',()=>{
 const items=[{name:'Hoodie',size:'M',qty:2,unit_cents:4000,stock_id:'s1'}];
 let list=[];for(let i=0;i<10;i++)list=T.addHeld(list,items,Date.UTC(2026,11,10,15,i),'Jen');
 assert.equal(list.length,10);
 assert.throws(()=>T.addHeld(list,items,Date.now()),/10 held sales/);
 assert.throws(()=>T.addHeld([],[],Date.now()),/empty/);
 const store=new Map(),s={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 T.writeHeld(s,'k',list.slice(0,2).concat([{id:5},{id:'x',items:[],at:'2026-12-10'}]));
 assert.equal(T.readHeld(s,'k').length,2);
 store.set('k','{not json');assert.deepEqual(T.readHeld(s,'k'),[]);
 T.writeHeld(s,'k',[]);assert.equal(store.has('k'),false);
 assert.equal(T.cartTotal(items),8000);assert.equal(T.cartCount(items),2);
});
test('today tally counts only today, finds the best seller and the goal progress',()=>{
 const now=new Date(2026,11,10,15,0).getTime();
 const sales=[
  {total_cents:8000,created_at:new Date(2026,11,10,10,0).toISOString(),items:[{name:'Hoodie',qty:2},{name:'Tee',qty:1}]},
  {total_cents:2500,created_at:new Date(2026,11,10,14,0).toISOString(),items:[{name:'Tee',qty:1}]},
  {total_cents:9999,created_at:new Date(2026,11,9,14,0).toISOString(),items:[{name:'Hat',qty:9}]}
 ];
 const t=T.tally(sales,now,20000);
 assert.equal(t.count,2);assert.equal(t.cents,10500);assert.equal(t.units,4);
 assert.deepEqual(t.top,{name:'Hoodie',qty:2});assert.equal(t.progress,10500/20000);
 assert.equal(T.tally([],now,0).progress,0);
 assert.equal(T.parseGoal('$1,500'),150000);assert.equal(T.parseGoal(''),0);assert.equal(T.parseGoal('abc'),null);
});
test('cash count compares the counted drawer with what the register expects',()=>{
 const D=[{value:2000},{value:500},{value:25}];
 assert.equal(T.countCents(D,{2000:3,500:2,25:4}),7100);
 assert.equal(T.countCents(D,{2000:-1,500:'x'}),0);
 assert.deepEqual(T.overShort(7100,7100).state,'match');
 assert.equal(T.overShort(7600,7100).text,'Over by $5.00');
 assert.equal(T.overShort(6900,7100).text,'Short by $2.00');
});
test('register hooks: no internet blocks Hand to Customer; resuming a cart re-checks stock',()=>{
 const js=read('register.js');
 assert.match(js,/inventoryOnly\|\|window\.PersenPOSShowTools\?\.isOffline\?\.\(\)===true;/);
 assert.match(js,/restoreCart:items=>\{/);
 assert.match(js,/if\(!item\|\|!readyToSell\(item\)\)\{skipped\+\+;continue\}/);
 assert.match(js,/take=Math\.min\(take,Number\(item\.quantity\)\|\|0\)/);
 assert.match(js,/renderPayQr\?\.\(method,checkout\.total_cents\)/);
 const html=read('register.html');
 assert.ok(html.indexOf('src="register.js"')<html.indexOf('src="vendor-qrcode.js"')&&html.indexOf('src="vendor-qrcode.js"')<html.indexOf('src="show-tools.js"'));
 assert.match(read('vendor-qrcode.js'),/Licensed under the MIT license/);
});
