'use strict';
// Daily sales summary in the POS back office (owner request, Dec 9). Read-only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const S=require('../daily-summary.js');
const at=(h)=>new Date(2026,11,9,h,0,0).toISOString();
const checkouts=[
 {id:'a',payment_preference:'cash',items:[{name:'Christmas Hoodie',color:'Red',size:'M',qty:2}]},
 {id:'b',payment_preference:'venmo_info',items:[{name:'Christmas Hoodie',color:'Red',size:'M',qty:1}]},
 {id:'c',payment_preference:'apple_cash_info',items:[{name:'Beanie',qty:1}]},
 {id:'d',payment_preference:'cash',items:[{name:'Tee',qty:5}]}];
const sales=[
 {checkout_id:'a',total_cents:8000,tendered_cents:10000,change_cents:2000,created_at:at(10)},
 {checkout_id:'b',total_cents:4000,tendered_cents:null,change_cents:null,created_at:at(12)},
 {checkout_id:'c',total_cents:2500,created_at:at(15)},
 {checkout_id:'d',total_cents:9999,tendered_cents:9999,change_cents:0,created_at:new Date(2026,11,8,23,0,0).toISOString()}];
test('totals one local day by payment method, with cash kept and items sold',()=>{
 const s=S.summarize(sales,checkouts,'2026-12-09');
 assert.equal(s.count,3);assert.equal(s.total,14500);
 assert.deepEqual(s.methods.map(m=>[m.label,m.count,m.cents]),[['Cash',1,8000],['Venmo',1,4000],['Apple Cash',1,2500]]);
 assert.equal(s.tendered,10000);assert.equal(s.change,2000);assert.equal(s.cashIn,8000);
 assert.deepEqual(s.items,[{name:'Christmas Hoodie · Red / M',qty:3},{name:'Beanie',qty:1}]);
});
test('an empty day shows zero and the printed receipt is 80 mm and escaped',()=>{
 assert.equal(S.summarize(sales,checkouts,'2026-12-01').count,0);
 const html=S.receiptHtml(S.summarize(sales,[{id:'a',payment_preference:'cash',items:[{name:'<img src=x onerror=alert(1)>',qty:1}]}],'2026-12-09'));
 assert.match(html,/@page\{size:80mm auto;margin:0\}/);
 assert.doesNotMatch(html,/<img src=x/);
 assert.match(html,/TOTAL<\/span><span>\$145\.00/);
});
test('back office loads the summary and the build ships it',()=>{
 assert.match(fs.readFileSync('pos/admin.html','utf8'),/<script defer src="daily-summary\.js"><\/script>(<script defer src="[a-z-]+\.js"><\/script>)*<script defer src="admin\.js">/);
 assert.ok(fs.readFileSync('pos/admin.js','utf8').includes('window.PersenDailySummary?.update({sales,checkouts});'));
 assert.ok(fs.readFileSync('pos/build-pages.mjs','utf8').includes("'pin-pad.js','daily-summary.js']"));
 assert.doesNotMatch(fs.readFileSync('pos/daily-summary.js','utf8'),/\.insert\(|\.update\(|\.delete\(|\.rpc\(|fetch\(/);
});
