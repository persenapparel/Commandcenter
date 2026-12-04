/* Checkout-only preview/controller. Server authorization and reservation are mandatory; no payment or stock mutations here. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSPreorderCheckout=api;})(typeof globalThis!=='undefined'?globalThis:this,function factory(){
 'use strict';
 const PRICE=4500, SHIPPING=895, FREE_AT=10000;
 const families=['hoodie','crewneck'],colors=['red','green'],sizes=['S','M','L','XL','XXL','XXXL'];
 const copy=v=>JSON.parse(JSON.stringify(v));
 function clean(v,max,required=true){if(typeof v!=='string'||/[\x00-\x1f\x7f]/.test(v)||v.trim().length>max||(required&&!v.trim()))throw Error('Check customer information.');return v.trim()}
 function linesOf(lines){
  if(!Array.isArray(lines)||!lines.length||lines.length>100)throw Error('Select at least one garment.');
  const map=new Map();
  for(const {family,color,size,qty} of lines){
   if(!families.includes(family)||!colors.includes(color)||!sizes.includes(size)||!Number.isInteger(qty)||qty<1||qty>99)throw Error('Invalid garment selection.');
   const key=[family,color,size].join('|'),n=(map.get(key)?.qty||0)+qty;
   if(n>99)throw Error('Maximum 99 per selection.');
   map.set(key,{family,color,size,qty:n});
  }
  return [...map.values()].sort((a,b)=>[a.family,a.color,a.size].join('|').localeCompare([b.family,b.color,b.size].join('|')));
 }
 function preview(lines,fulfillment){
  if(!['shipping','pickup'].includes(fulfillment))throw Error('Choose shipping or pickup.');
  const items=linesOf(lines),subtotal_cents=items.reduce((sum,x)=>sum+x.qty*PRICE,0),shipping_cents=fulfillment==='shipping'&&subtotal_cents<FREE_AT?SHIPPING:0;
  return {items,fulfillment,subtotal_cents,shipping_cents,total_cents:subtotal_cents+shipping_cents};
 }
 function customerOf(c,fulfillment){
  const name=clean(c.name,120),email=clean(c.email||'',254,false),phone=clean(c.phone||'',40,false);
  if((!email&&!phone)||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||(phone&&phone.replace(/\D/g,'').length<7))throw Error('Enter a valid email or phone number.');
  const result={name,email,phone};
  if(fulfillment==='shipping')result.shipping={address1:clean(c.address1,160),address2:clean(c.address2||'',120,false),city:clean(c.city,80),state:clean(c.state,50),postal:clean(c.postal,16),country:'US'};
  return result;
 }
 function paymentGate(q,request,now=Date.now()){
  try{
   const p=preview(request.items,request.fulfillment);
   return q?.kind==='christmas_preorder_quote'&&q.request_id===request.request_id&&q.authorized===true&&q.incoming_verified===true&&q.payment_enabled===true&&q.payment_policy==='full_upfront'&&q.amount_due_cents===p.total_cents&&typeof q.quote_id==='string'&&!!q.quote_id&&Date.parse(q.expires_at)>now&&q.fulfillment===p.fulfillment&&q.subtotal_cents===p.subtotal_cents&&q.shipping_cents===p.shipping_cents&&q.total_cents===p.total_cents&&q.tax_cents===0&&Array.isArray(q.items)&&q.items.length===p.items.length&&JSON.stringify(linesOf(q.items))===JSON.stringify(p.items)&&q.items.every(x=>typeof x.variant_id==='string'&&!!x.variant_id&&x.unit_cents===PRICE&&x.incoming_verified===true)&&Array.isArray(q.methods)&&q.methods.length>0&&q.methods.every(x=>['cash','venmo'].includes(x));
  }catch{return false}
 }
 function createController({isAuthorized,adapter,newId,now=Date.now,inquiryOnly=false}){
  if(typeof isAuthorized!=='function'||typeof newId!=='function')throw Error('Employee session adapter required.');
  let pending=false,request=null,quote=null,state='draft',recovery=null;
  const guard=()=>{if(isAuthorized()!==true)throw Error('Employee badge required.')};
  function prepare(lines,fulfillment,customer,ack){
   guard();if(pending||['uncertain','handed_off','inquiry_saved'].includes(state))throw Error('Resolve previous request first.');
   if(ack!==true)throw Error('Confirm delayed fulfillment.');
   const p=preview(lines,fulfillment);
   if(inquiryOnly){const hoodie=p.items.filter(x=>x.family==='hoodie').reduce((n,x)=>n+x.qty,0),crew=p.items.filter(x=>x.family==='crewneck').reduce((n,x)=>n+x.qty,0);if(hoodie>38||crew>50)throw Error('Inquiry exceeds shipment planning limits; availability is not confirmed.');const c=customerOf(customer,'pickup');if(c.phone&&(c.phone.length>32||!/^[+0-9 ().-]+$/.test(c.phone)||c.phone.replace(/\D/g,'').length>15))throw Error('Enter a valid phone number.');}
   const id=newId();if(typeof id!=='string'||!id||id.length>100)throw Error('Secure request identity unavailable.');request={request_id:id,items:p.items,fulfillment,customer:customerOf(customer,inquiryOnly?'pickup':fulfillment),delayed_fulfillment_ack:true,payment_policy:'full_upfront'};quote=null;state='draft';return p;
  }
  function invalidate(){if(pending||['uncertain','handed_off','inquiry_saved'].includes(state))return false;request=null;quote=null;state='draft';return true}
  function clear(){request=null;quote=null;/* Mutation recovery remains in memory until its promise settles. */}
  async function checkQuote(){
   guard();if(!request||pending||['uncertain','handed_off','inquiry_saved'].includes(state))throw Error('Checkout is not ready.');
   pending=true;quote=null;try{
    if(inquiryOnly||typeof adapter?.quote!=='function')return false;
    const q=await adapter.quote(copy(request));guard();
    if(!request||!paymentGate(q,request,now()))return false;
    quote=copy(q);state='quoted';return true;
   }finally{pending=false}
  }
  async function submit(kind){
   guard();if(!request||pending||['uncertain','handed_off','inquiry_saved'].includes(state))throw Error('Checkout is not ready; resolve prior requests.');
   const paid=kind==='handoff';if(!paid&&kind!=='inquiry')throw Error('Unknown action.');
   if(paid&&(inquiryOnly||!paymentGate(quote,request,now())||typeof adapter?.handoff!=='function'))throw Error('Paid preorders are unavailable.');
   if(!paid&&typeof adapter?.inquiry!=='function')throw Error('Inquiry saving is not connected.');
   pending=true;const id=request.request_id;recovery=Object.freeze({request_id:id,operation:kind});
   try{
    const r=paid?await adapter.handoff({request_id:id,quote_id:quote.quote_id,payment_policy:'full_upfront'}):await adapter.inquiry(copy(request));
    if(paid){
     if(r?.kind!=='christmas_preorder_handoff'||r.request_id!==id||r.isolated!==true||r.cashier_locked!==true||r.payment_policy!=='full_upfront'||typeof r.checkout_id!=='string'||!r.checkout_id)throw Error('Handoff not verified.');
     state='handed_off';
    }else{
     guard();if(r?.kind!=='christmas_preorder_inquiry'||r.request_id!==id||r.saved!==true||r.payment_status!=='not_paid'||r.fulfillment_status!=='not_reserved'||typeof r.inquiry_id!=='string'||!r.inquiry_id)throw Error('Inquiry not verified.');
     state='inquiry_saved';
    }
    request=null;quote=null;if(paid||r.requires_acknowledgment!==true)recovery=null;return state;
   }catch{state='uncertain';request=null;quote=null;throw Error('Result unverified. Owner must recover the request before another submission.')}
   finally{pending=false}
  }
  return Object.freeze({prepare,invalidate,clear,checkQuote,submit,recovery:()=>recovery,status:()=>({state,pending,canPay:!inquiryOnly&&!pending&&isAuthorized()===true&&typeof adapter?.handoff==='function'&&!!request&&paymentGate(quote,request,now()),canInquire:!pending&&isAuthorized()===true&&typeof adapter?.inquiry==='function'&&!!request&&!['uncertain','handed_off','inquiry_saved'].includes(state)})});
 }
 function publicSummary(lines,fulfillment){const p=preview(lines,fulfillment);return {...p,items:p.items.map(x=>({...x,unit_cents:PRICE,line_cents:x.qty*PRICE})),title:'Christmas preorder',payment_policy:'full_upfront',amount_due_cents:p.total_cents,payment_status:'not_paid',fulfillment_status:'awaiting_stock',notice:'Delayed fulfillment. No delivery date is guaranteed.'}}
 return Object.freeze({PRICE,SHIPPING,FREE_AT,families:Object.freeze(families),colors:Object.freeze(colors),sizes:Object.freeze(sizes),preview,customerOf,paymentGate,createController,publicSummary});
});
