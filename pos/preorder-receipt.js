/* Preorder receipt payload for the existing receipt/print queue.
   Never create a sale, mark paid, enqueue, or pulse the drawer in this module.
   Accept only a staff-authorized, persisted, server-verified paid preorder. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSPreorderReceipt=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
 function prepare(order){
  if(!order||order.kind!=='christmas_preorder'||order.payment_status!=='paid_verified'||order.persisted!==true||order.payment_policy!=='full_upfront'||order.paid_cents!==order.total_cents||order.amount_due_cents!==0||!['cash','venmo'].includes(order.payment_method)||!['pickup','shipping'].includes(order.fulfillment)||!['reserved_incoming','awaiting_stock','ready_for_fulfillment','fulfilled'].includes(order.fulfillment_status))throw Error('Verified paid preorder required.');
  const clean=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw Error('Invalid receipt detail');return v.trim()};
  const id=clean(order.order_id,100),number=clean(order.order_number,80),date=clean(order.created_at,40),receiptId=clean(order.receipt_id,100);
  if(!Number.isFinite(Date.parse(date))||!Array.isArray(order.items)||!order.items.length||order.items.length>80)throw Error('Invalid receipt.');
  const items=order.items.map(x=>{
   if(!['hoodie','crewneck'].includes(x.family)||!['red','green'].includes(x.color)||!['S','M','L','XL','XXL','XXXL'].includes(x.size)||!Number.isInteger(x.qty)||x.qty<1||x.qty>99||x.unit_cents!==4500||x.line_cents!==x.qty*4500)throw Error('Invalid receipt line.');
   return {name:x.family+' · '+x.color+' · '+x.size,qty:x.qty,unit_cents:4500,line_cents:x.line_cents};
  });
  const subtotal=items.reduce((sum,x)=>sum+x.line_cents,0),shipping=order.fulfillment==='shipping'&&subtotal<10000?895:0;
  if(order.subtotal_cents!==subtotal||order.shipping_cents!==shipping||order.tax_cents!==0||order.total_cents!==subtotal+shipping)throw Error('Receipt totals differ from server order.');
  return {kind:'christmas_preorder_receipt',order_id:id,order_number:number,receipt_id:receiptId,created_at:date,business:'Persen Apparel',site:'persenapparel.com',headline:'CHRISTMAS PREORDER — PAID IN FULL',items,subtotal_cents:subtotal,shipping_cents:shipping,total_cents:order.total_cents,paid_cents:order.paid_cents,amount_due_cents:0,payment_method:order.payment_method,fulfillment:order.fulfillment,fulfillment_status:order.fulfillment_status,disclosure:'Delayed fulfillment. No delivery date is guaranteed.',print_width_mm:80};
 }
 function textLines(order){
  const p=prepare(order);
  return [p.business,p.site,p.headline,'Order '+p.order_number,p.created_at,...p.items.map(x=>x.qty+' × '+x.name+' '+money(x.line_cents)),'Subtotal '+money(p.subtotal_cents),'Shipping '+money(p.shipping_cents),'Total '+money(p.total_cents),'Paid in full: '+money(p.paid_cents)+' · '+p.payment_method.toUpperCase(),'Balance due $0.00',p.fulfillment==='pickup'?'Local pickup':'Shipping','Fulfillment: '+p.fulfillment_status.replace(/_/g,' '),p.disclosure];
 }
 return Object.freeze({prepare,textLines});
});
