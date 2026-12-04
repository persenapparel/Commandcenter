'use strict';
// Inquiry-only protocol adapter. No paid quote, guest handoff or settlement
// capability is exported. The call closure must be created inside the verified
// existing staff bridge; never give the view a shift secret or generic RPC.
(function(root,factory){
 const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSShowroomInquiryAdapter=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const guard=fn=>{if(fn()!==true)throw Error('Verified employee register required.')};
 function requestOf(r){
  if(!r||!uuid.test(r.request_id||'')||r.delayed_fulfillment_ack!==true||r.payment_policy!=='full_upfront'||!['pickup','shipping'].includes(r.fulfillment)||!Array.isArray(r.items)||r.items.length<1||r.items.length>88)throw Error('Invalid inquiry request.');
  let hoodies=0,crews=0;const items=r.items.map(x=>{
   if(!x||!['hoodie','crewneck'].includes(x.family)||typeof x.color!=='string'||typeof x.size!=='string'||!Number.isInteger(x.qty)||x.qty<1||x.qty>88)throw Error('Invalid inquiry garment.');
   if(x.family==='hoodie')hoodies+=x.qty;else crews+=x.qty;
   return {family:x.family,color:x.color,size:x.size,qty:x.qty};
  });
  if(hoodies>38||crews>50)throw Error('Inquiry exceeds shipment planning totals.');
  const c=r.customer;if(!c||typeof c.name!=='string'||typeof c.email!=='string'||typeof c.phone!=='string'||!c.name.trim()||(!c.email.trim()&&!c.phone.trim()))throw Error('Customer contact required.');
  const subtotal=4500*(hoodies+crews),shipping=r.fulfillment==='shipping'&&subtotal<10000?895:0;
  // Never send shipping address, quote/payment fields or arbitrary extra line
  // properties for a nonbinding inquiry.
  return {args:{p_request_id:r.request_id,p_items:items,p_fulfillment:r.fulfillment,p_name:c.name,p_email:c.email||null,p_phone:c.phone||null},subtotal,shipping,total:subtotal+shipping};
 }
 function validStatus(s){
  return s?.paid_enabled===false&&s.inquiry_enabled===true&&s.unit_cents===4500&&s.shipping_cents===895&&s.free_shipping_at_cents===10000&&s.pickup_cents===0&&s.planning_totals?.hoodie===38&&s.planning_totals?.crewneck===50&&Array.isArray(s.verified_variants)&&s.verified_variants.length===0;
 }
 function create({isAuthorized,status,submit}){
  if(typeof isAuthorized!=='function'||typeof status!=='function')throw Error('Employee transport required.');
  const check=async()=>{guard(isAuthorized);const s=await status();guard(isAuthorized);return validStatus(s)};
  const quote=async r=>{guard(isAuthorized);requestOf(r);if(!await check())throw Error('Inquiry service unavailable.');
   // Explicitly NOT a payable quote. The actual controller requires true
   // incoming_verified and payment_enabled plus a verified quote ID.
   return Object.freeze({kind:'christmas_preorder_quote',request_id:r.request_id,authorized:true,incoming_verified:false,payment_enabled:false,payment_policy:'full_upfront',methods:[]});
  };
  const api={quote};
  if(typeof submit==='function')api.inquiry=async r=>{
   guard(isAuthorized);const p=requestOf(r);if(!await check())throw Error('Inquiry service unavailable.');
   guard(isAuthorized);const response=await submit(p.args);guard(isAuthorized);
   if(!response||!uuid.test(response.inquiry_id||'')||response.status!=='nonbinding_inquiry'||response.paid!==false||response.reserved!==false||response.subtotal_cents!==p.subtotal||response.shipping_cents!==p.shipping||response.estimated_total_cents!==p.total)throw Error('Inquiry not verified.');
   return Object.freeze({kind:'christmas_preorder_inquiry',request_id:r.request_id,saved:true,inquiry_id:response.inquiry_id,payment_status:'not_paid',fulfillment_status:'not_reserved'});
  };
  return Object.freeze(api);
 }
 return Object.freeze({create,validStatus});
});
