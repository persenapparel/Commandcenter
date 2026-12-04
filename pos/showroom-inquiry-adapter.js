/* Map only the actual inquiry-only backend contract. No paid RPC or fallback. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSShowroomInquiry=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 function statusAllowed(s){return s?.paid_enabled===false&&s.inquiry_enabled===true&&s.unit_cents===4500&&s.shipping_cents===895&&s.free_shipping_at_cents===10000&&s.pickup_cents===0&&Array.isArray(s.verified_variants)}
 function requestArgs(r){
  if(!r||!uuid.test(r.request_id||'')||r.payment_policy!=='full_upfront'||r.delayed_fulfillment_ack!==true||!['pickup','shipping'].includes(r.fulfillment)||!Array.isArray(r.items)||!r.items.length||r.items.length>88)throw Error('Invalid inquiry request');
  let hoodies=0,crews=0;
  const items=r.items.map(x=>{if(!['hoodie','crewneck'].includes(x.family)||!['red','green'].includes(x.color)||!['S','M','L','XL','XXL','XXXL'].includes(x.size)||!Number.isSafeInteger(x.qty)||x.qty<1||x.qty>88)throw Error('Invalid inquiry item');if(x.family==='hoodie')hoodies+=x.qty;else crews+=x.qty;return {family:x.family,color:x.color,size:x.size,qty:x.qty}});
  if(hoodies>38||crews>50)throw Error('Inquiry exceeds shipment planning limits; availability is not confirmed');
  const c=r.customer;
  if(!c||typeof c.name!=='string'||!c.name.trim()||c.name.length>120||typeof c.email!=='string'||typeof c.phone!=='string'||(!c.email&&!c.phone)||c.email.length>254||c.phone.length>32||(c.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))||(c.phone&&(!/^[+0-9 ().-]+$/.test(c.phone)||c.phone.replace(/\D/g,'').length<7||c.phone.replace(/\D/g,'').length>15)))throw Error('Valid customer contact required');
  return {p_request_id:r.request_id,p_items:items,p_fulfillment:r.fulfillment,p_name:c.name.trim(),p_email:c.email.trim(),p_phone:c.phone.trim()};
 }
 function resultOf(s,r){
  const args=requestArgs(r),subtotal=args.p_items.reduce((n,x)=>n+x.qty*4500,0),shipping=args.p_fulfillment==='shipping'&&subtotal<10000?895:0;
  if(s?.status!=='nonbinding_inquiry'||!uuid.test(s.inquiry_id||'')||s.paid!==false||s.reserved!==false||s.subtotal_cents!==subtotal||s.shipping_cents!==shipping||s.estimated_total_cents!==subtotal+shipping)throw Error('Inquiry result unverified');
  return {kind:'christmas_preorder_inquiry',request_id:r.request_id,saved:true,inquiry_id:s.inquiry_id,payment_status:'not_paid',fulfillment_status:'not_reserved'};
 }
 function adapter({status,submit,isAuthorized}){
  if(typeof status!=='function'||typeof submit!=='function'||typeof isAuthorized!=='function')throw Error('Verified inquiry transport required');
  return Object.freeze({inquiryOnly:true,inquiry:async r=>{
   if(isAuthorized()!==true)throw Error('Employee register locked');
   const args=requestArgs(r);
   if(!statusAllowed(await status())||isAuthorized()!==true)throw Error('Inquiry unavailable');
   const response=await submit(args);
   if(isAuthorized()!==true)throw Error('Register locked; recover inquiry before retrying');
   return resultOf(response,r);
  }});
 }
 return Object.freeze({statusAllowed,requestArgs,resultOf,adapter});
});
