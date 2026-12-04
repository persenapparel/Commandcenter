/* Private bridge adapter for inquiry recovery. Inject call(name,args) from the
 * staff bridge closure after successful badge/PIN. Never export this adapter's
 * proof to a view, URL, storage or guest context. No paid RPCs.
 * This module deliberately does not patch the sibling bridge or navigation.
 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSRecoveryBridge=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 function bind({call,isAuthorized,epoch,proof,eventId,enabled=false}){
  if(typeof call!=='function'||typeof isAuthorized!=='function'||typeof epoch!=='function'||typeof eventId!=='function'||typeof proof!=='function')throw Error('Private employee bridge required');
  function base(){
   if(enabled!==true||isAuthorized()!==true)throw Error('Recovery transport disabled or register locked');
   const p=proof();
   if(!p||!uuid.test(p.shiftId||'')||!uuid.test(p.registerId||'')||!/^[0-9a-f]{64}$/.test(p.secret||''))throw Error('Employee proof unavailable');
   return {p_shift_id:p.shiftId,p_shift_secret:p.secret,p_register:p.registerId};
  }
  async function invoke(name,args,withEvent=false){
   const start=epoch(),bound=base();
   if(withEvent){const event=eventId();if(event!==null&&!uuid.test(event||''))throw Error('Invalid showroom event');bound.p_event=event}
   const result=await call(name,{...args,...bound});
   if(isAuthorized()!==true||epoch()!==start)throw Error('Register locked during request');
   return result;
  }
  const requestId=id=>{if(!uuid.test(id||''))throw Error('Invalid inquiry identity');return id};
  return Object.freeze({
   prepare:id=>invoke('pos_showroom_prepare_inquiry',{p_request_id:requestId(id)},true),
   commit:args=>invoke('pos_showroom_commit_inquiry',{
    p_request_id:requestId(args?.p_request_id),p_items:args.p_items,p_fulfillment:args.p_fulfillment,
    p_name:args.p_name,p_email:args.p_email,p_phone:args.p_phone},true),
   status:()=>invoke('pos_showroom_inquiry_recovery_status',{}),
   resolve:(id,action)=>{
    if(!['acknowledge','cancel'].includes(action))throw Error('Invalid recovery action');
    return invoke('pos_showroom_resolve_inquiry',{p_request_id:requestId(id),p_action:action});
   }
  });
 }
 return Object.freeze({bind});
});
