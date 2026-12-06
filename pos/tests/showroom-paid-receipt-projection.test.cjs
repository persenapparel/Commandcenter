'use strict';
const assert=require('node:assert/strict');
const {projectAcknowledgedReceipt:project,readAcknowledgedReceipt:read}=require('../showroom-paid-receipt-projection.cjs');
const receipt=require('../preorder-receipt.js'); // Checkout sibling must be integrated.
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const fixture=()=>({order_id:id(1),order_number:'CP-'+id(1).toUpperCase(),receipt_id:'CPR-'+id(2).toUpperCase(),created_at:'2026-12-04T15:00:00Z',
 payload:{schema_version:1,channel:'pos',request_id:id(3),sale_id:id(2),method:'cash',fulfillment:'shipping',
 subtotal_cents:9000,shipping_cents:895,total_cents:9895,paid_cents:9895,
 customer:{email:'fixture@example.invalid',name:'Private',phone:'5555555555',address:{street:'Private'},fulfillment:'shipping'},
 items:[{variant_id:id(4),qty:2}],pos_items:[{stock_id:null,preorder_variant_id:id(4),name:'Christmas Hoodie (preorder)',color:'Red',size:'m',qty:2,unit_cents:4500},{stock_id:null,name:'Preorder shipping',qty:1,unit_cents:895}]}});
async function run(){
 const row=fixture(),p=project(row),prepared=receipt.prepare(p.order);
 assert.equal(prepared.total_cents,9895);
 assert.equal(prepared.order_number,row.order_number);
 assert.equal(prepared.receipt_id,row.receipt_id);
 assert.equal(prepared.payment_method,'cash');
 assert.equal(p.emailTo,'fixture@example.invalid');
 assert.deepEqual(project(row),p);
 assert.notEqual(p.printKey,p.emailKey);
 assert(!JSON.stringify(p.order).includes('Private'));
 assert(!JSON.stringify(p.order).includes('fixture@example.invalid'));
 assert(!JSON.stringify(p.order).includes('5555555555'));
 assert(receipt.textLines(p.order).includes('Balance due $0.00'));
 const other=fixture();other.order_id=id(6);other.order_number='CP-'+id(6).toUpperCase();other.payload.sale_id=id(7);other.receipt_id='CPR-'+id(7).toUpperCase();
 assert.notEqual(project(other).order.order_number,p.order.order_number);
 assert.notEqual(project(other).printKey,p.printKey);
 const venmo=fixture();venmo.payload.method='venmo';assert.equal(receipt.prepare(project(venmo).order).payment_method,'venmo');
 const rejected=[
 r=>r.payload.paid_cents=100,
 r=>r.payload.method='deposit',
 r=>r.payload.channel='online',
 r=>r.order_number='fake',
 r=>r.receipt_id='fake',
 r=>r.payload.pos_items[0].stock_id=id(9),
 r=>r.payload.pos_items[0].qty=1,
 r=>r.payload.pos_items[0].unit_cents=1,
 r=>r.payload.pos_items[0].color='blue',
 r=>r.payload.pos_items.push({...r.payload.pos_items[0]}),
 r=>r.payload.items.push({...r.payload.items[0]}),
 r=>r.payload.pos_items.pop(),
 r=>r.payload.pos_items.push({...r.payload.pos_items[1]}),
 r=>r.payload.customer.email='invalid',
 r=>r.payload.customer.fulfillment='pickup',
 r=>r.created_at='invalid',
 r=>r.payload.items=[],
 r=>r.payload.subtotal_cents=1,
 r=>r.payload.shipping_cents=0,
 r=>r.payload.total_cents=10000,
 ];
 for(const mutate of rejected){const f=fixture();mutate(f);assert.throws(()=>project(f),/Invalid acknowledged/);}
 let calls=0;const source={query:async(q,a)=>{calls++;assert.equal(q,'select * from pos_internal.showroom_acknowledged_receipt($1)');assert.deepEqual(a,[id(3)]);return {rows:[row]}}};
 assert.deepEqual(await read(source,id(3)),p);
 assert.equal(calls,1);
 assert.equal(await read({query:async()=>({rows:[]})},id(3)),null);
 await assert.rejects(()=>read({query:async()=>({rows:[row,row]})},id(3)),/Invalid receipt source/);
 await assert.rejects(()=>read({query:async()=>({rows:[row]})},id(9)),/Receipt request mismatch/);
 await assert.rejects(()=>read(source,'fake'),/Invalid preorder request/);
 assert.equal(calls,1);
}
module.exports={run};
if(require.main===module)run().then(()=>console.log('PASS: acknowledged receipt projection and checkout receipt contract')).catch(e=>{console.error(e);process.exitCode=1});
