'use strict';
// Offline policy tests against the actual module, never a live API or printer.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const p=require('../showroom-policy.js');
const fixture=(overrides={})=>({id:'qa-hood-red-m',family:'hoodie',color:'Red',size:'M',verified:true,remaining:3,...overrides});
const line=(qty=1,overrides={})=>({variant_id:'qa-hood-red-m',qty,...overrides});
test('canonical price ignores client supplied money fields',()=>{
 for(const family of ['hoodie','crewneck']){
  const result=p.preorderPreview([line(1,{unit_cents:1,line_cents:1})],[fixture({family})],'pickup');
  assert.equal(result.total_cents,4500);assert.equal(result.items[0].unit_cents,4500);
 }
});
test('shipping at boundary and pickup',()=>{
 assert.equal(p.shippingFor(9999,'shipping'),895);assert.equal(p.shippingFor(10000,'shipping'),0);
 assert.equal(p.shippingFor(10001,'shipping'),0);assert.equal(p.shippingFor(4500,'pickup'),0);
 for(const [qty,total] of [[1,5395],[2,9895],[3,13500]])assert.equal(p.preorderPreview([line(qty)],[fixture()],'shipping').total_cents,total);
 assert.throws(()=>p.shippingFor(4500,'other'));
});
test('unverified, unknown, zero and canceled long sleeve allocations fail closed',()=>{
 for(const stock of [[],[fixture({verified:false})],[fixture({verified:'true'})],[fixture({remaining:0})],[fixture({family:'longsleeve'})]])assert.throws(()=>p.preorderPreview([line()],stock,'pickup'));
});
test('same variant quantity aggregates before enforcing allocation',()=>{
 assert.equal(p.preorderPreview([line(),line(2)],[fixture()],'pickup').items[0].qty,3);
 assert.throws(()=>p.preorderPreview([line(2),line(2)],[fixture()],'pickup'));
});
test('invalid quantities and money values fail closed',()=>{
 for(const qty of [0,-1,1.1,'1',NaN,Infinity,1000])assert.throws(()=>p.preorderPreview([line(qty)],[fixture()],'pickup'));
 for(const v of [-1,1.5,Infinity,'100',NaN])assert.throws(()=>p.estimatePreview([{name:'QA',qty:1,unit_cents:v}]));
});
test('preorder preview does not mutate fixtures or imply payment/reservation success',()=>{
 const stock=Object.freeze([Object.freeze(fixture())]);const cart=Object.freeze([Object.freeze(line())]);
 const preview=p.preorderPreview(cart,stock,'pickup');assert.equal(preview.kind,'preorder_preview');
 assert.equal(preview.requires_server_reservation,true);assert.equal(stock[0].remaining,3);assert.equal(cart[0].qty,1);
 assert.equal(Object.hasOwn(preview,'sale_id'),false);
});
test('estimate multi-item cents, optional shipping, unpaid marker and input immutability',()=>{
 const lines=Object.freeze([Object.freeze({name:'QA custom tee',qty:3,unit_cents:1999}),Object.freeze({name:'QA embroidery',qty:2,unit_cents:755})]);
 const result=p.estimatePreview(lines,895);assert.equal(result.subtotal_cents,7507);assert.equal(result.total_cents,8402);
 assert.equal(p.estimatePreview(lines).total_cents,7507);assert.equal(result.paid,false);assert.equal(result.label,'ESTIMATE — NOT PAID');
 assert.equal(result.kind,'estimate_preview');assert.equal(Object.hasOwn(result,'sale_id'),false);assert.equal(Object.hasOwn(result,'payment_id'),false);
});
test('estimate rejects malformed text, quantities and unsafe totals',()=>{
 for(const name of ['', '  ', 'QA\u0000', 'x'.repeat(161)])assert.throws(()=>p.estimatePreview([{name,qty:1,unit_cents:1}]));
 assert.throws(()=>p.estimatePreview([{name:'QA',qty:999,unit_cents:10000000}]));
 assert.throws(()=>p.estimatePreview([{name:'QA',qty:1,unit_cents:1}],-1));
});
test('duplicate allocation identifiers rejected regardless of input order',()=>{
 const verified=fixture(),unverified=fixture({verified:false});
 assert.throws(()=>p.preorderPreview([line()],[verified,unverified],'pickup'));
 assert.throws(()=>p.preorderPreview([line()],[unverified,verified],'pickup'));
});
