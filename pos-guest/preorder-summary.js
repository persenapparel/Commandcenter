/* Render only an already capability-authorized preorder snapshot in the existing isolated guest UI.
   This module never reads staff storage, contacts, tokens, or cashier state and never marks payment paid. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSGuestPreorder=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
 function snapshot(value,checkoutId){
  if(!value||value.kind!=='christmas_preorder'||typeof checkoutId!=='string'||!checkoutId||value.checkoutId!==checkoutId||!['shipping','pickup'].includes(value.fulfillment)||!Array.isArray(value.items)||!value.items.length||value.items.length>80)throw Error('Preorder unavailable');
  const items=value.items.map(x=>{
   if(!['hoodie','crewneck'].includes(x.family)||!['red','green'].includes(x.color)||!['S','M','L','XL','XXL','XXXL'].includes(x.size)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>99||x.unit_cents!==4500||x.line_cents!==x.quantity*4500)throw Error('Invalid preorder item');
   return {name:x.family+' · '+x.color+' · '+x.size,quantity:x.quantity,lineTotal:money(x.line_cents),line_cents:x.line_cents};
  });
  const subtotal=items.reduce((sum,x)=>sum+x.line_cents,0),shipping=value.fulfillment==='shipping'&&subtotal<10000?895:0;
  if(value.subtotal_cents!==subtotal||value.shipping_cents!==shipping||value.tax_cents!==0||value.total_cents!==subtotal+shipping||!['not_paid','pending_verification','paid_verified'].includes(value.payment_status)||!['reserved_incoming','awaiting_stock','ready_for_fulfillment','fulfilled'].includes(value.fulfillment_status))throw Error('Invalid preorder totals or status');
  if(value.payment_policy!=='full_upfront'||!Number.isSafeInteger(value.paid_cents)||value.paid_cents!==(value.payment_status==='paid_verified'?value.total_cents:0)||value.amount_due_cents!==value.total_cents-value.paid_cents)throw Error('Full payment policy not verified');
  const methods=Array.isArray(value.methods)?value.methods:[];
  if(methods.some(x=>!['cash','venmo'].includes(x)))throw Error('Unsupported payment choice');
  return {items:items.map(({line_cents,...x})=>x),subtotal:money(subtotal),shipping:money(shipping),total:money(subtotal+shipping),fulfillment:value.fulfillment,paymentStatus:value.payment_status,amountDue:money(value.amount_due_cents),fulfillmentStatus:value.fulfillment_status,methods:value.payment_enabled===true&&value.payment_status==='not_paid'&&value.fulfillment_status==='reserved_incoming'?[...new Set(methods)]:[]};
 }
 function render(container,verifiedSnapshot,checkoutId){
  const p=snapshot(verifiedSnapshot,checkoutId);
  container.replaceChildren();
  const append=(tag,text)=>{const el=container.ownerDocument.createElement(tag);el.textContent=text;container.append(el)};
  append('h2','2026 Long Island Christmas · Preorder');
  append('p','Delayed fulfillment. No delivery date is guaranteed. Full payment upfront; no deposits.');
  for(const x of p.items)append('p',x.quantity+' × '+x.name+' — '+x.lineTotal);
  append('p','Subtotal '+p.subtotal+' · Shipping '+p.shipping);
  append('strong','Total '+p.total);append('p','Amount due '+p.amountDue);
  append('p',p.fulfillment==='pickup'?'Free local pickup':'Shipping to your supplied address');
  append('p',({not_paid:'Not paid',pending_verification:'Payment awaiting cashier verification',paid_verified:'Payment verified by server'})[p.paymentStatus]);
  append('p',({reserved_incoming:'Incoming allocation reserved; fulfillment delayed',awaiting_stock:'Awaiting stock',ready_for_fulfillment:'Ready for fulfillment',fulfilled:'Fulfilled'})[p.fulfillmentStatus]);
  if(!p.methods.length&&p.paymentStatus!=='paid_verified')append('p','Payment unavailable. Please ask your cashier.');
  return p;
 }
 return Object.freeze({snapshot,render});
});
