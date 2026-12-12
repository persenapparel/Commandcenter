const test=require('node:test');const assert=require('node:assert');
const O=require('../register-orders.js');
test('pickup needs name, phone and email',()=>{
 assert.equal(O.validate({fulfillment:'pickup',name:'Al',phone:'',email:'a@b.co'}).error,'Enter a phone number.');
 assert.equal(O.validate({fulfillment:'pickup',name:'Al',phone:'6315550100',email:''}).error,'Enter an email address.');
 const ok=O.validate({fulfillment:'pickup',name:' Al  Smith ',phone:'631-555-0100',email:'A@B.co',street:'x'});
 assert.ok(ok.ok);assert.equal(ok.details.name,'Al Smith');assert.equal(ok.details.email,'a@b.co');assert.equal(ok.details.street,'');
});
test('shipping needs a full US address',()=>{
 const base={fulfillment:'shipping',name:'Al',phone:'6315550100',email:'a@b.co',street:'12 Main St',city:'Islip',state:'ny',zip:'11751'};
 assert.ok(O.validate(base).ok);assert.equal(O.validate(base).details.state,'NY');
 assert.equal(O.validate({...base,zip:'117'}).error,'Enter a 5-digit ZIP code.');
 assert.equal(O.validate({...base,state:'XX'}).error,'Choose the state.');
 assert.equal(O.validate({...base,street:''}).error,'Enter the street address.');
});
test('shipping is always $8.95, one line',()=>{
 assert.equal(O.SHIPPING_CENTS,895);
 const l=O.shippingLine();assert.deepEqual([l.name,l.qty,l.unit_cents,l.stock_id],['Shipping',1,895,null]);
 assert.ok(O.isShippingLine(l));assert.ok(!O.isShippingLine({...l,qty:2}));assert.ok(!O.isShippingLine({...l,unit_cents:500}));assert.ok(!O.isShippingLine({...l,stock_id:'x'}));
});
test('receipt lines show the order number and how to track it',()=>{
 const lines=O.receiptLines({order_number:'PA-1001',fulfillment:'shipping',address:'12 Main St, Islip, NY 11751',customer_name:'Al',phone:'6315550100',email:'a@b.co'});
 assert.equal(lines[0],'ORDER PA-1001');assert.match(lines[1],/^SHIP TO: 12 Main St/);assert.match(lines.at(-1),/persenapparel\.com\/track/);
 assert.deepEqual(O.receiptLines(null),[]);
});
