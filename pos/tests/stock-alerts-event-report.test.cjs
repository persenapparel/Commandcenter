'use strict';
// Low-stock alerts by size and the end-of-day event report (both read-only).
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const A=require('../stock-alerts.js'),R=require('../event-report.js');
const read=f=>fs.readFileSync(f,'utf8');

test('a size is low at its reorder point, or at 2 left when none is set, and out at 0',()=>{
 assert.equal(A.level({quantity:5,reorder_at:5}),'low');
 assert.equal(A.level({quantity:6,reorder_at:5}),'ok');
 assert.equal(A.level({quantity:2,reorder_at:0}),'low');
 assert.equal(A.level({quantity:3,reorder_at:null}),'ok');
 assert.equal(A.level({quantity:0,reorder_at:3}),'out');
 assert.equal(A.level({quantity:3,reorder_at:0},1),'low','items already in the cart count against stock');
 assert.equal(A.level({quantity:3,reorder_at:0},3),'out');
});

test('tile alert lists low and sold-out sizes in size order',()=>{
 const v=[{size:'XL',color:'Red',quantity:0},{size:'S',color:'Red',quantity:1},{size:'M',color:'Red',quantity:9},{size:'L',color:'Red',quantity:2}];
 assert.equal(A.groupAlertText(v),'Low: S (1), L (2) · Sold out: XL');
 assert.equal(A.groupAlertText([{size:'M',quantity:10}]),'');
 const two=[{size:'M',color:'Red',quantity:1},{size:'M',color:'Green',quantity:8}];
 assert.equal(A.groupAlertText(two),'Low: M Red (1)','color shown when a product comes in several colors');
});

test('restock list is worst first and skips healthy sizes',()=>{
 const list=A.lowStockList([{id:1,product_name:'Hoodie',size:'M',quantity:2},{id:2,product_name:'Hoodie',size:'L',quantity:0},{id:3,product_name:'Tee',size:'S',quantity:40}]);
 assert.deepEqual(list.map(x=>[x.size,x.level]),[['L','out'],['M','low']]);
});

const sale=(t,total,method,items,extra={})=>({created_at:t,total_cents:total,subtotal_cents:total,discount_cents:0,tax_cents:0,payment_method:method,snapshot:{items,phone:'5555555555'},...extra});

test('event report totals sales, payments, products, sizes and hours',()=>{
 const rows=[
  sale('2026-12-12T14:05:00Z',9000,'cash',[{name:'Christmas Hoodie',color:'Red',size:'M',qty:2,unit_cents:4500}]),
  sale('2026-12-12T14:40:00Z',4500,'venmo',[{name:'Christmas Hoodie',color:'Red',size:'L',qty:1,unit_cents:4500}]),
  sale('2026-12-12T16:10:00Z',2500,'cash',[{name:'Winter Tee',color:'',size:'M',qty:1,unit_cents:3000}],{subtotal_cents:3000,discount_cents:500}),
 ];
 const r=R.build(rows);
 assert.equal(r.sales,3);assert.equal(r.gross,16000);assert.equal(r.pieces,4);assert.equal(r.average,5333);assert.equal(r.discount,500);
 assert.deepEqual(r.payments.map(p=>[p.label,p.count,p.cents]),[['Cash',2,11500],['Venmo',1,4500]]);
 assert.deepEqual(r.products.map(p=>[p.name,p.qty]),[['Christmas Hoodie',3],['Winter Tee',1]]);
 assert.deepEqual(r.sizes.map(z=>[z.size,z.qty]),[['M',3],['L',1]]);
 assert.equal(r.hours.reduce((n,h)=>n+h.count,0),3);
 assert.equal(r.busiest.count,2);
 const text=R.summaryText(r,{title:'Rocky Point'});
 assert.match(text,/^Rocky Point — 3 sales, \$160\.00/);
 assert.match(text,/Payments: Cash \$115\.00 \(2\), Venmo \$45\.00 \(1\)/);
 assert.doesNotMatch(text,/5555/,'summary never includes customer contact details');
});

test('empty report and malformed rows do not throw',()=>{
 const r=R.build([{created_at:'2026-12-12T10:00:00Z',total_cents:1000,payment_method:'cash',snapshot:null},{total_cents:5}]);
 assert.equal(r.sales,1);assert.equal(r.pieces,0);
 assert.equal(R.summaryText(R.build([]),{title:'X'}),'X — 0 sales, $0.00\nNo sales recorded.');
});

test('CSV guards against spreadsheet formulas and has no contact columns',()=>{
 const r=R.build([sale('2026-12-12T14:05:00Z',1000,'cash',[{name:'=HYPERLINK("x")',size:'M',qty:1,unit_cents:1000}])]);
 const csv=R.csv(r,{title:'T'});
 assert.match(csv,/"'=HYPERLINK\(""x""\)"/);
 assert.doesNotMatch(csv,/phone|email|5555/i);
});

test('pages load the helpers and the back office only reads sales',()=>{
 const reg=read('pos/register.html'),adm=read('pos/admin.html'),js=read('pos/admin.js'),build=read('pos/build-pages.mjs');
 assert.ok(reg.indexOf('stock-alerts.js')>-1&&reg.indexOf('stock-alerts.js')<reg.indexOf('src="register.js"'));
 assert.ok(adm.indexOf('event-report.js')<adm.indexOf('src="admin.js"')&&adm.includes('stock-alerts.js'));
 assert.ok(build.includes("for(const f of ['stock-alerts.js','event-report.js'])await copyFile(join('pos',f),join(dest,f));"));
 assert.ok(build.includes("'/stock-alerts.js',"));
 const report=js.slice(js.indexOf('End-of-day event report'),js.indexOf('async function boot()'));
 assert.ok(report.includes("from('pos_sales').select("));
 assert.doesNotMatch(report,/\.(insert|update|upsert|delete|rpc)\(/);
});
