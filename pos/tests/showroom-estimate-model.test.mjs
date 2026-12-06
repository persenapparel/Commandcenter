import assert from 'node:assert/strict';
import {normalizeEstimate,parseMoney,commandCenterEstimate} from '../showroom-estimate-model.mjs';
const sample={"customer_name":"Test Customer","customer_email":"test@example.invalid","customer_phone":"555-010-1234","shipping_cents":895,"items":[{"name":"Test hoodie","qty":3,"unit_cents":4500,"size":"L","description":"Custom","design":"Front print"},{"name":"Test tee","qty":2,"unit_cents":1250}]};
const e=normalizeEstimate(sample), mapped=commandCenterEstimate(sample);
assert.equal(e.subtotal_cents,16000);assert.equal(e.total_cents,16895);
assert.equal(mapped.document_type,'Estimate');assert.equal(mapped.status,'Draft');assert.equal(mapped.total,168.95);
assert.equal(mapped.line_items[0].quantity,3);assert.equal(mapped.line_items[0].design,'Front print');assert.match(mapped.public_notes,/555-010/);
assert.equal(parseMoney('8.95'),895);assert.equal(parseMoney('0.1'),10);assert.equal(parseMoney('0'),0);
for(const v of ['-1','1.001','1e3','NaN','Infinity',''])assert.throws(()=>parseMoney(v));
for(const qty of [0,-1,1.5,1000,NaN])assert.throws(()=>normalizeEstimate({...sample,items:[{name:'test',qty,unit_cents:1}]}));
assert.throws(()=>normalizeEstimate({...sample,customer_email:'bad'}));assert.throws(()=>normalizeEstimate({...sample,customer_phone:'abc'}));assert.throws(()=>normalizeEstimate({...sample,items:[]}));assert.throws(()=>normalizeEstimate({...sample,items:[{name:'x\x1bp',qty:1,unit_cents:100}]}));assert.throws(()=>normalizeEstimate({...sample,shipping_cents:-1}));assert.equal(normalizeEstimate({...sample,total_cents:1}).total_cents,16895);

for(const customer_email of ['test@example.invalid','first.last+tag@example.com',"O'Neil@example.com",'  test@example.com  '])assert.equal(normalizeEstimate({...sample,customer_email}).total_cents,16895);
for(const customer_email of ['a,b@example.com','a;b@example.com','a<z@example.com','a>z@example.com','a"b@example.com','a(b)@example.com','a:b@example.com','a\\b@example.com','a@ex,ample.com','a@ex;ample.com','a@ex ample.com','a@b','a@@b.com'])assert.throws(()=>normalizeEstimate({...sample,customer_email}),/Invalid email/);

console.log('Estimate model assertions passed');
