/* Preview calculations only. Never authorize staff, reserve stock, record payment, or persist an estimate here. Server must independently validate all inputs, current staff session, allocation, permissions, and transaction idempotency. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSShowroomPolicy=api;})(typeof globalThis!=='undefined'?globalThis:this,function createShowroomPolicy(){
 'use strict';
 const PRICE=4500, SHIPPING=895, FREE_AT=10000, MAX_TOTAL=100000000;
 const whole=(v,min,max,label)=>{if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('Invalid '+label);return v;};
 const clean=(v,max,label)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Invalid '+label);return v.trim();};
 const limit=(v)=>whole(v,0,MAX_TOTAL,'total');
 function shippingFor(subtotal,fulfillment){limit(subtotal);if(!['shipping','pickup'].includes(fulfillment))throw Error('Invalid fulfillment');return fulfillment==='shipping'&&subtotal>0&&subtotal<FREE_AT?SHIPPING:0;}
 function preorderPreview(lines,allocations,fulfillment){
  if(!Array.isArray(lines)||!lines.length||lines.length>100||!Array.isArray(allocations))throw Error('Missing preorder items or allocation data');
  const variants=new Map(),requested=new Map(),seen=new Set();
  for(const v of allocations){
   const id=clean(v.id,100,'variant ID');if(seen.has(id))throw Error('Duplicate allocation');seen.add(id);
   if(v.verified!==true||!['hoodie','crewneck'].includes(v.family))continue;
   clean(v.color,50,'color');clean(v.size,25,'size');
   const remaining=whole(v.remaining,0,999,'remaining allocation');
   variants.set(id,{id,family:v.family,color:v.color,size:v.size,remaining});
  }
  for(const line of lines){
   const id=clean(line.variant_id,100,'variant ID');
   const qty=whole(line.qty,1,999,'quantity');const v=variants.get(id);
   if(!v)throw Error('No verified incoming allocation for variant');
   const count=(requested.get(id)||0)+qty;
   if(count>v.remaining)throw Error('Incoming allocation exceeded');
   requested.set(id,count);
  }
  const items=Array.from(requested,([id,qty])=>{const v=variants.get(id);return {variant_id:id,family:v.family,color:v.color,size:v.size,qty,unit_cents:PRICE,line_cents:qty*PRICE};});
  const subtotal_cents=limit(items.reduce((n,v)=>n+v.line_cents,0));
  const shipping_cents=shippingFor(subtotal_cents,fulfillment);
  return {kind:'preorder_preview',items,fulfillment,subtotal_cents,shipping_cents,total_cents:limit(subtotal_cents+shipping_cents),requires_server_reservation:true};
 }
 function estimatePreview(lines,shipping_cents=0){
  if(!Array.isArray(lines)||!lines.length||lines.length>100)throw Error('Missing estimate items');
  whole(shipping_cents,0,MAX_TOTAL,'shipping');
  const items=lines.map(v=>{const name=clean(v.name,160,'item name');const qty=whole(v.qty,1,999,'quantity');const unit_cents=whole(v.unit_cents,0,10000000,'unit price');return {name,qty,unit_cents,line_cents:limit(qty*unit_cents)};});
  const subtotal_cents=limit(items.reduce((n,v)=>n+v.line_cents,0));
  return {kind:'estimate_preview',label:'ESTIMATE — NOT PAID',items,subtotal_cents,shipping_cents,total_cents:limit(subtotal_cents+shipping_cents),paid:false};
 }
 return Object.freeze({PRICE,SHIPPING,FREE_AT,shippingFor,preorderPreview,estimatePreview});
});
