'use strict';
// Staging-only orchestration contract. Not included in production build.
// This binds the existing POS cart creator and cash verifier to the
// checkout-specific RPC adapter. A real browser adapter must prove that
// the guest origin has no cashier credentials before returning true from lock.
// Never store a staff secret in storage, URL, logs, or a DOM attribute.
const {createHandoffRpcAdapter}=require('./handoff-rpc-adapter.cjs');
const {createHandoffCoordinator}=require('./checkout-handoff-coordinator.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i;
const SECRET=/^[0-9a-f]{64}$/i;
function createStagingHandoffBridge({
 client, getRegisterId, getStaffCheckoutRequest, lockAndVerifyCashier, openGuest,
 restoreCashier, unlockRegisterForNextSale,
 finishAuthoritativeSale, clearGuest, showHome, showroomMockEnabled=false
}) {
 if(!client || typeof client.rpc!=='function')throw Error('Authenticated RPC client required');
 const tasks={getRegisterId,getStaffCheckoutRequest,lockAndVerifyCashier,openGuest,
  restoreCashier,unlockRegisterForNextSale,finishAuthoritativeSale,
  clearGuest,showHome};
 for(const [name,fn] of Object.entries(tasks))if(typeof fn!=='function')
  throw Error('Missing staging handoff dependency: '+name);
 let cashier=null,adapter=null,coordinator=null,starting=false,locked=false,newCoordinator=null;
 let idleLocked=false,unlocking=false,paymentPending=false,nextSaleUnlocking=false;
 let adjustmentCall=null;
 let estimateCall=null,estimatePending=false,estimateRecoveryId=null,estimateEpoch=0;
 let inquiryCall=null,inquiryPending=false,inquiryRecovery=null;
 let preparing=false,preparedRequest=null;
 const call=async(name,args)=>{
  const result=await client.rpc(name,args);
  if(result?.error || !result || !result.data || typeof result.data!=='object')
   throw Error('Employee authorization unavailable');
  return result.data;
 };
 async function startShift({badge,pin}) {
  if(cashier || starting)throw Error('Shift already active');
  if(typeof badge!=='string' || badge.length<8 || badge.length>256 ||
     typeof pin!=='string' || pin.length<4 || pin.length>128)
   throw Error('Invalid employee credentials');
  starting=true;
  try{
   const registerId=await getRegisterId();
   if(!UUID.test(registerId||''))throw Error('Register is not ready for employee sign-in');
   const auth=await call('pos_staff_start_shift',{
    p_badge:badge,p_pin:pin,p_register:registerId
   });
   // Explicit denial gets a generic user message; malformed RPC responses fail closed.
   if(auth.ok===false)throw Error('Staff access was not verified. Check badge and PIN.');
   if(auth.ok!==true || !UUID.test(auth.shift_id||'') ||
      !SECRET.test(auth.shift_secret||'') ||
      typeof auth.first_name!=='string' || !auth.first_name ||
      !['owner','cashier'].includes(auth.role) ||
      !(Date.parse(auth.expires_at)>Date.now()))
    throw Error('Employee authorization denied');
   adapter=createHandoffRpcAdapter({
    client,shiftId:auth.shift_id,shiftSecret:auth.shift_secret,registerId
   });
   adjustmentCall=(args)=>call('pos_manual_adjustment',{...args,p_shift:auth.shift_id,p_secret:auth.shift_secret,p_register:registerId});
   if(showroomMockEnabled===true)inquiryCall=(name,args,eventId)=>call(name,{...args,p_shift_id:auth.shift_id,p_shift_secret:auth.shift_secret,p_register:registerId,p_event:eventId});
   if(typeof client.invokeEstimate==='function')estimateCall=(request)=>client.invokeEstimate({
    action:request.action,request_id:request.request_id,invoice_number:request.invoice_number,estimate:request.estimate,print:request.print,email:request.email,
    owner_badge:request.owner_badge,owner_pin:request.owner_pin,
    shift_id:auth.shift_id,shift_secret:auth.shift_secret,register_id:registerId
   });
   cashier=Object.freeze({firstName:auth.first_name.slice(0,80),
     role:auth.role,expiresAt:auth.expires_at});
   newCoordinator=()=>createHandoffCoordinator({
    beginCheckout:async()=>{
     // The owner-only checkout RPC must never be used for employee handoff.
     // The adapter binds this creation to the authenticated original shift.
     const request=preparedRequest;
     const opened=await adapter.beginStaffCheckout(request);
     const checkoutId=opened.checkoutId;
     if(!UUID.test(checkoutId||''))throw Error('Invalid checkout creation result');
     return adapter.claim(checkoutId);
    },
    lockCashier:lockAndVerifyCashier,
    issueCheckoutCapability:checkoutId=>adapter.issue(checkoutId),
    openIsolatedGuest:openGuest,
    // Status must be checked against the original shift on the server;
    // a browser callback cannot declare that the guest completed checkout.
    getCheckoutStatus:checkoutId=>adapter.getStatus(checkoutId),
    verifyShiftBadge:({checkoutId,badge})=>adapter.resume({checkoutId,badge}),
    resumeCashier:restoreCashier,
    // The UI may initiate simulated payment, but cannot declare success.
    // Always ask the server to verify this exact checkout is paid AND
    // explicitly finished before revoking the guest and going home.
    finishVerifiedSale:async({checkoutId,payment})=>{
     // Original cashier shift performs the server-authorized Finish Order.
     // A UI callback cannot declare payment or checkout completion.
     await adapter.finishOrder(checkoutId);
     await finishAuthoritativeSale({checkoutId,payment});
     return adapter.verifyPaid(checkoutId);
    },
    clearGuestContext:clearGuest,
    showBrandedHome:showHome
   });
   coordinator=newCoordinator();
   locked=false;
   return cashier; // NEVER returns shift secret, ID, or guest bearer
  }finally{starting=false}
 }
 function assertReady(){
  if(!cashier || !coordinator || Date.parse(cashier.expiresAt)<=Date.now())
   throw Error('Employee shift is not active');
 }
 async function handToCustomer(){
  assertReady();if(locked)throw Error('Scan staff badge to unlock register');
  const current=coordinator.state();
  if(preparing||inquiryPending||inquiryRecovery||estimatePending||estimateRecoveryId||current.pending||current.phase!=='cashier')throw Error('Checkout is not ready; resolve any estimate first');
  // Reject local cart validation errors before any server request or lock.
  // Network/claim failures inside the coordinator still fail closed.
  preparing=true;
  try{
   preparedRequest=await getStaffCheckoutRequest();
   // Cart preparation can await inventory or pricing. Do not issue a guest
   // capability if the original employee shift expires during that wait.
   assertReady();
   if(locked)throw Error('Scan staff badge to unlock register');
   return await coordinator.handToCustomer();
  }finally{preparing=false;preparedRequest=null}
 }
 async function confirmCustomerCompleted(){assertReady();return coordinator.customerCompleted()}
 function requireBadge(){assertReady();return coordinator.showCashierLock()}
 async function resumeWithBadge(badge){assertReady();return coordinator.badgeResume(badge)}
 async function recordCash({checkoutId,payment}){
  assertReady();
  if(locked)throw Error('Register is badge locked');
  const current=coordinator.state();
  if(current.phase!=='payment'||current.checkoutId!==checkoutId||current.pending)
   throw Error('Cashier is not authorized to record this checkout');
  if(paymentPending)throw Error('Cash payment already pending');
  paymentPending=true;
  try{return await adapter.completeCash(checkoutId,payment)}
  finally{paymentPending=false}
 }
 async function finishSale(payment) {
  assertReady();
  if(locked)throw Error('Register is badge locked');
  if(paymentPending)throw Error('Cash payment already pending');
  try {
   const completed=await coordinator.finishSale(payment);
   if(completed?.phase!=='home')throw Error('Verified home lock unavailable');
   locked=true; // Keep shift in memory; require badge-only re-entry.
   return completed;
  }catch(error){
   // The server may have completed the sale before guest revocation or Home
   // navigation failed. Never leave cashier controls apparently unlocked
   // when the coordinator has entered its non-retryable finalizing state.
   if(coordinator.state().phase==='finalizing')locked=true;
   throw error;
  }
 }
 async function unlockNextSale(badge) {
  assertReady();
  if(!locked||coordinator?.state()?.phase!=='home'||!newCoordinator)
   throw Error('No locked completed sale to resume');
  // Barcode scanners can submit twice before network verification finishes.
  // Only one reopening may be in flight for a given completed sale.
  if(nextSaleUnlocking)throw Error('Next-sale badge verification already pending');
  nextSaleUnlocking=true;
  try{
  const proof=await adapter.verifyIdleBadge(badge);
  if(proof.verified!==true||proof.firstName!==cashier.firstName)
   throw Error('Original employee badge not verified');
  // Badge verification and register initialization are asynchronous. A shift
  // expiring during either operation must never unlock the next sale.
  assertReady();
  // Reopening must complete while the opaque overlay is still visible.
  // If inventory, network or initialization fails, keep the badge gate locked.
  const reopened=await unlockRegisterForNextSale();
  if(reopened!==true)throw Error('Verified register reopening failed');
  assertReady();
  // Reopening is asynchronous: do not replace a coordinator that has moved
  // away from the completed-sale Home gate while the callback was running.
  if(!locked || idleLocked || coordinator.state().phase!=='home' ||
     coordinator.state().pending)
   throw Error('Completed-sale lock changed during register reopening');
  coordinator=newCoordinator();
  locked=false;
  return Object.freeze({firstName:cashier.firstName});
  }finally{nextSaleUnlocking=false}
 }
 function lockForIdle(){
  const current=coordinator?.state();
  if(!cashier||locked||paymentPending||current?.pending||
     !['cashier','payment'].includes(current?.phase))return false;
  // Keep the cart, payment state and original shift in memory.
  locked=true;idleLocked=true;estimateEpoch++;
  return true;
 }
 async function unlockIdle(badge){
  assertReady();
  if(!idleLocked||!locked||unlocking)throw Error('No idle register to resume');
  unlocking=true;
  try{
   const current=coordinator.state();
   const proof=current.phase==='cashier'
    ?await adapter.verifyIdleBadge(badge):await adapter.verifyShiftBadge(badge);
   if(proof.verified!==true||proof.firstName!==cashier.firstName)
    throw Error('Original employee badge not verified');
   if(current.phase==='payment'){
    const status=await adapter.getStatus(current.checkoutId);
    if(!['contact_received','completed'].includes(status))
     throw Error('Checkout is no longer available');
   }
   assertReady();
   // The coordinator may advance while asynchronous badge/status checks run.
   // Never clear the idle overlay for a different checkout or phase.
   const latest=coordinator.state();
   if(latest.pending || latest.phase!==current.phase ||
      latest.checkoutId!==current.checkoutId || !locked || !idleLocked)
    throw Error('Checkout changed during badge verification');
   idleLocked=false;locked=false;
   return Object.freeze({firstName:cashier.firstName});
  }finally{unlocking=false}
 }
 function state(){return Object.freeze({employee:cashier,locked,idleLocked,
  estimatePending,estimateRecoveryRequired:!!estimateRecoveryId,estimateRecoveryRequestId:estimateRecoveryId,
  checkout:coordinator?coordinator.state():null})}
 async function manualAdjustment(args){
  assertReady();
  if(locked || preparing || estimatePending || estimateRecoveryId || cashier.role!=='owner' || coordinator.state().phase!=='cashier' || coordinator.state().pending)throw Error('Unlock an owner shift first.');
  return adjustmentCall(args);
 }
 async function saveEstimate(request){
  assertReady();
  const current=coordinator.state();
  if(!estimateCall||locked||preparing||inquiryPending||inquiryRecovery||estimatePending||current.phase!=='cashier'||current.pending)
   throw Error('Unlock the employee estimate register first.');
  if(!request||!UUID.test(request.request_id||'')||typeof request.print!=='boolean'||(request.email!==undefined&&typeof request.email!=='boolean')||!request.estimate||
     typeof request.owner_badge!=='string'||request.owner_badge.trim().length<8||request.owner_badge.length>256||
     typeof request.owner_pin!=='string'||request.owner_pin.length<6||request.owner_pin.length>128)
   throw Error('Invalid estimate request');
  if(estimateRecoveryId&&estimateRecoveryId!==request.request_id)throw Error('Resolve the original estimate before creating another');
  const epoch=estimateEpoch;
  estimatePending=true;estimateRecoveryId=request.request_id;
  try{
   const result=await estimateCall(request);
   if(!result||result.error||!result.data||result.data.document_type!=='Estimate'||
      typeof result.data.invoice_number!=='string'||!result.data.invoice_number||!Number.isSafeInteger(result.data.total_cents)||
      (Number.isSafeInteger(request.estimate.total_cents)&&result.data.total_cents!==request.estimate.total_cents))
    throw Error('Estimate save not confirmed');
   assertReady();
   if(locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier')throw Error('Register locked during estimate; reconcile the original request');
   // Confirmation must be explicitly acknowledged after the operator sees it.
   return result.data;
  }finally{estimatePending=false}
 }
 async function estimateRecoveryStatus(){
  assertReady();const current=coordinator.state(),epoch=estimateEpoch;
  if(!estimateCall||locked||preparing||inquiryPending||inquiryRecovery||estimatePending||current.pending||current.phase!=='cashier')throw Error('Unlock employee estimate register first');
  const result=await estimateCall({action:'status'});
  assertReady();if(locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier')throw Error('Register locked during estimate recovery');
  const data=result?.data;
  if(result?.error||!data||!['clear','owner_required','uncertain','confirmed'].includes(data.state))throw Error('Estimate recovery unavailable');
  if(data.state==='owner_required'){estimateRecoveryId=estimateRecoveryId||'owner_required';return {state:'owner_required'}}
  if(data.state==='clear')return estimateRecoveryId?{state:'uncertain',request_id:estimateRecoveryId}:{state:'clear'};
  if(!UUID.test(data.request_id||'')||!/^EST-POS-[A-F0-9]{48}$/.test(data.invoice_number||''))throw Error('Estimate recovery unavailable');
  if(estimateRecoveryId&&estimateRecoveryId!=='owner_required'&&estimateRecoveryId!==data.request_id)throw Error('Estimate recovery identity changed');
  estimateRecoveryId=data.request_id;
  return {state:data.state,request_id:data.request_id,invoice_number:data.invoice_number,same_shift:data.same_shift===true};
 }
 async function acknowledgeEstimate(request){
  assertReady();const current=coordinator.state(),epoch=estimateEpoch;
  if(!estimateCall||locked||preparing||inquiryPending||inquiryRecovery||estimatePending||current.pending||current.phase!=='cashier'||!request||!UUID.test(request.request_id||'')||!/^EST-POS-[A-F0-9]{48}$/.test(request.invoice_number||'')||estimateRecoveryId!==request.request_id)
   throw Error('Estimate acknowledgement unavailable');
  estimatePending=true;
  try{
   const result=await estimateCall({action:'acknowledge',request_id:request.request_id,invoice_number:request.invoice_number});
   assertReady();
   if(result?.error||result?.data?.acknowledged!==true||locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier')throw Error('Estimate acknowledgement not confirmed');
   estimateRecoveryId=null;return true;
  }finally{estimatePending=false}
 }
 function showroomReady(){assertReady();const current=coordinator.state();if(!inquiryCall||locked||preparing||estimatePending||estimateRecoveryId||inquiryPending||inquiryRecovery||current.phase!=='cashier'||current.pending)throw Error('Showroom inquiry unavailable');}
 async function preorderStatus(eventId){showroomReady();const epoch=estimateEpoch;const result=await inquiryCall('pos_showroom_preorder_status',{},eventId);showroomReady();if(epoch!==estimateEpoch)throw Error('Register locked');return result}
 async function submitPreorderInquiry(args,eventId){
  showroomReady();
  if(showroomMockEnabled!==true)throw Error('Inquiry submission disabled until durable recovery is verified');
  if(!args||typeof args.p_request_id!=='string'||!UUID.test(args.p_request_id)||!Array.isArray(args.p_items)||!['pickup','shipping'].includes(args.p_fulfillment))throw Error('Invalid inquiry');
  const input={p_request_id:args.p_request_id,p_items:args.p_items,p_fulfillment:args.p_fulfillment,p_name:args.p_name,p_email:args.p_email,p_phone:args.p_phone};
  const epoch=estimateEpoch;inquiryPending=true;
  try{
   const result=await inquiryCall('pos_showroom_submit_inquiry',input,eventId);
   assertReady();if(locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier'||result.status!=='nonbinding_inquiry'||result.paid!==false||result.reserved!==false)throw Error('Inquiry not verified');
   return result;
  }catch{inquiryRecovery=Object.freeze({request_id:input.p_request_id,operation:'inquiry'});throw Error('Inquiry result unverified; owner recovery required')}
  finally{inquiryPending=false}
 }
 function requireInquiryRecovery(identity){if(identity?.operation==='inquiry'&&UUID.test(identity.request_id||''))inquiryRecovery=Object.freeze({request_id:identity.request_id,operation:'inquiry'});}
 return Object.freeze({preorderStatus,submitPreorderInquiry,requireInquiryRecovery,showroomBusy:()=>!!(estimatePending||estimateRecoveryId||inquiryPending||inquiryRecovery),inquiryRecovery:()=>inquiryRecovery,saveEstimate,estimateRecoveryStatus,acknowledgeEstimate,manualAdjustment,startShift,handToCustomer,confirmCustomerCompleted,
  requireBadge,resumeWithBadge,recordCash,finishSale,unlockNextSale,lockForIdle,unlockIdle,state});
}
module.exports={createStagingHandoffBridge};
