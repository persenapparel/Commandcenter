'use strict';
// The register builds the secure handoff request. A discount goes through only
// for an owner-badge shift; the server re-checks the role and computes the total.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('pos/register.js','utf8');
const start=source.indexOf('function secureHandoffRequest(');
const end=source.indexOf('function lockSecureHandoffCheckout(');
assert.ok(start>0&&end>start,'secureHandoffRequest must exist in register.js');
const fn=source.slice(start,end);
const C=require('../pos-core.js');
function request({discount='0',role='owner'}={}){
 const fields={discount:{value:discount},'event-select':{value:''}};
 const ctx={db:{},user:{id:'owner'},register:{id:'register-1'},busy:false,checkout:null,pendingCash:null,employeeMode:'sales',
  cart:[{stock_id:'s1',name:'Tee',qty:2,unit_cents:2500,service:'Apparel',taxable:true}],
  by:id=>fields[id],C,EV:{serviceName:x=>x||'Apparel'},activeStaffRole:()=>role};
 return vm.runInNewContext(fn+';secureHandoffRequest()',ctx);
}
test('no discount works for any shift',()=>{
 assert.equal(request({discount:'0',role:'cashier'}).discountBps,0);
 assert.equal(request({discount:'0',role:'owner'}).discountBps,0);
});
test('owner badge may hand over a 10% discount',()=>{
 const r=request({discount:'10',role:'owner'});
 assert.equal(r.discountBps,1000);
 assert.equal(r.taxMilli,0);
});
test('cashier badge cannot hand over a discount',()=>{
 assert.throws(()=>request({discount:'10',role:'cashier'}),/Discounts need the owner badge/);
 assert.throws(()=>request({discount:'5',role:''}),/Discounts need the owner badge/);
});
