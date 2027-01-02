'use strict';
(()=>{
const adapter=(function(){const module={exports:{}};const exports=module.exports;
'use strict';
/**
 * STAGING ONLY. Cashier-origin adapter for the unapplied checkout-handoff RPCs.
 * Intentionally not imported into register.js or built for the guest origin.
 * The caller must hold a valid server-verified shift in MEMORY ONLY and
 * independently enforce the UI lock and isolated browsing-context lifecycle.
 */
function createHandoffRpcAdapter({client,shiftId,shiftSecret,registerId,allowDiscount=false}) {
 if (!client || typeof client.rpc!=='function') throw Error('Supabase RPC client required');
 if (typeof shiftId!=='string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(shiftId))
  throw Error('Invalid staff shift id');
 if (typeof shiftSecret!=='string' || !/^[a-f0-9]{64}$/.test(shiftSecret))
  throw Error('Invalid staff shift secret');
 if (typeof registerId!=='string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(registerId))
  throw Error('Invalid staff register');
 let active=null;
 async function rpc(name,args) {
  const {data,error}=await client.rpc(name,args);
  // Never show server SQL errors on a customer display.
  if (error) throw Error('Checkout authorization unavailable');
  if (!data || typeof data!=='object' || Array.isArray(data))
   throw Error('Invalid checkout authorization response');
  return data;
 }
 function same(id) {
  if (typeof id!=='string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id))
   throw Error('Invalid checkout id');
  if (active!==id) throw Error('Checkout is not claimed for this cashier');
 }
 async function beginStaffCheckout({registerId:requestedRegisterId,items,discountBps=0,taxMilli=0,eventId=null}) {
  if(active) throw Error('Another checkout is already claimed');
  if(typeof requestedRegisterId!=='string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(requestedRegisterId) ||
     !Array.isArray(items) || items.length<1 || items.length>80)
   throw Error('Invalid employee checkout request');
  if(requestedRegisterId!==registerId)
   throw Error('Employee checkout is not authorized for this register');
  // Only an owner-badge shift may send a discount. The server applies the same
  // rule and computes the discounted total itself.
  if(!Number.isInteger(discountBps) || discountBps<0 || discountBps>10000 ||
     (discountBps!==0 && allowDiscount!==true) ||
     !Number.isInteger(taxMilli) || taxMilli!==0)
   throw Error('Employee checkout requires approved zero discount and tax');
  const {data,error}=await client.rpc('pos_staff_begin_checkout',{
   p_shift_id:shiftId,p_shift_secret:shiftSecret,p_register:registerId,
   p_items:items,p_discount_bps:discountBps,p_tax_milli:taxMilli,p_event:eventId
  });
  if(error || typeof data!=='string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(data))
   throw Error('Employee checkout unavailable');
  return {checkoutId:data};
 }
 async function claim(checkoutId) {
  if (active) throw Error('Another checkout is already claimed');
  const result=await rpc('pos_handoff_claim',{
   p_checkout:checkoutId,p_shift_id:shiftId,p_shift_secret:shiftSecret
  });
  if(result.ok!==true || result.checkoutId!==checkoutId || result.phase!=='claimed')
   throw Error('Checkout claim was rejected');
  active=checkoutId;
  return {checkoutId};
 }
 async function issue(checkoutId) {
  same(checkoutId);
  const result=await rpc('pos_handoff_issue_guest',{
   p_checkout:checkoutId,p_shift_id:shiftId,p_shift_secret:shiftSecret
  });
  if(result.checkoutId!==checkoutId || typeof result.capability!=='string' ||
     !/^[a-f0-9]{64}$/.test(result.capability))
   throw Error('Invalid guest authorization');
  return Object.freeze({
   checkoutId,capability:result.capability,
   ...(typeof result.expiresAt==='string'&&Number.isFinite(Date.parse(result.expiresAt))?{expiresAt:result.expiresAt}:{}),
   revoke:async()=>{await revoke(checkoutId)}
  });
 }
 async function resume({checkoutId,badge}) {
  same(checkoutId);
  if(typeof badge!=='string' || badge.length<8 || badge.length>256)
   throw Error('Invalid badge');
  const result=await rpc('pos_handoff_resume',{
   p_checkout:checkoutId,p_shift_id:shiftId,p_shift_secret:shiftSecret,
   p_badge:badge
  });
  if(result.verified!==true || result.checkoutId!==checkoutId)
   throw Error('Badge is not authorized for checkout');
  return {verified:true,checkoutId};
 }
 async function getStatus(checkoutId) {
  same(checkoutId);
  const result=await rpc('pos_handoff_status',{
   p_checkout:checkoutId,p_shift_id:shiftId,p_shift_secret:shiftSecret
  });
  if(result.ok!==true || result.checkoutId!==checkoutId ||
     !['awaiting_customer','contact_received','completed','cancelled'].includes(result.status))
   throw Error('Checkout status not verified');
  return result.status;
 }
 async function verifyPaid(checkoutId) {
  same(checkoutId);
  const result=await rpc('pos_handoff_verify_paid',{
   p_checkout:checkoutId,p_shift_id:shiftId,p_shift_secret:shiftSecret
  });
  if(result.checkoutId!==checkoutId || result.completed!==true)
   throw Error('Cash payment or finish order not verified');
  return {completed:true,checkoutId};
 }
 async function revoke(checkoutId) {
  same(checkoutId);
  const result=await client.rpc('pos_handoff_revoke',{
   p_checkout:checkoutId,p_shift_id:shiftId,p_shift_secret:shiftSecret
  });
  if(result.error || result.data!==true)
   throw Error('Guest authorization revocation unverified');
  active=null;
 }
 // A resumed cashier may record cash and finish only for its exact claimed checkout.
 // Never fall back to the owner-only payment RPCs.
 async function completeCash(checkoutId,{tenderCents,receivedBreakdown={},changeBreakdown={},expectedDrawerVersion=null}={}) {
  same(checkoutId);
  if(!Number.isInteger(tenderCents)||tenderCents<0||tenderCents>1000000 ||
     !receivedBreakdown||typeof receivedBreakdown!=='object'||Array.isArray(receivedBreakdown)||
     !changeBreakdown||typeof changeBreakdown!=='object'||Array.isArray(changeBreakdown)||
     (expectedDrawerVersion!==null&&(!Number.isInteger(expectedDrawerVersion)||expectedDrawerVersion<0)))
   throw Error('Invalid staff cash request');
  const {data,error}=await client.rpc('pos_staff_complete_cash',{
   p_shift_id:shiftId,p_shift_secret:shiftSecret,p_checkout:checkoutId,
   p_tender_cents:tenderCents,p_received_breakdown:receivedBreakdown,
   p_change_breakdown:changeBreakdown,p_expected_drawer_version:expectedDrawerVersion
  });
  if(error||typeof data!=='string'||! /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(data))
   throw Error('Staff cash payment not verified');
  return Object.freeze({checkoutId,saleId:data});
 }
 async function finishOrder(checkoutId) {
  same(checkoutId);
  const {data,error}=await client.rpc('pos_staff_finish_order',{
   p_shift_id:shiftId,p_shift_secret:shiftSecret,p_checkout:checkoutId
  });
  if(error||data!==true)throw Error('Staff Finish Order not verified');
  return true;
 }
 // After a verified completed sale, unlock the next sale by re-scanning the
 // original employee badge. No second PIN and no new shift is created.
 async function verifyIdleBadge(badge) {
  if(active)throw Error('Guest checkout must be closed before register unlock');
  return verifyShiftBadge(badge);
 }
 async function verifyShiftBadge(badge) {
  if(typeof badge!=='string'||badge.length<8||badge.length>256)
   throw Error('Invalid employee badge');
  const result=await rpc('pos_staff_resume_shift',{
   p_shift_id:shiftId,p_shift_secret:shiftSecret,p_badge:badge,p_register:registerId
  });
  if(result.ok!==true||typeof result.first_name!=='string'||
     result.first_name.length<1||result.first_name.length>80)
   throw Error('Original employee badge not verified');
  return Object.freeze({verified:true,firstName:result.first_name});
 }
 return Object.freeze({beginStaffCheckout,claim,issue,resume,getStatus,verifyPaid,
  completeCash,finishOrder,verifyIdleBadge,verifyShiftBadge,revoke,current:()=>active});
}
module.exports={createHandoffRpcAdapter};

return module.exports;})();
const coordinator=(function(){const module={exports:{}};const exports=module.exports;
'use strict';

/**
 * Cashier-side staging handoff coordinator.
 * This is the ONLY permitted sequence for handing a checkout to a guest.
 * The actual POS button must be wired only after hosted SQL/RLS and browser
 * origin-isolation tests pass. Never replace the fail-closed guard merely
 * because this module exists.
 *
 * Dependencies are explicit so the employee shift implementation can supply
 * its server-verified badge resume without a second competing auth flow.
 */
function createHandoffCoordinator({
  beginCheckout, issueCheckoutCapability, lockCashier, openIsolatedGuest,
  verifyShiftBadge, getCheckoutStatus, resumeCashier, finishVerifiedSale,
  clearGuestContext, showBrandedHome
}) {
  const deps = {beginCheckout,issueCheckoutCapability,lockCashier,
    openIsolatedGuest,verifyShiftBadge,getCheckoutStatus,resumeCashier,
    finishVerifiedSale,clearGuestContext,showBrandedHome};
  for (const [name, fn] of Object.entries(deps)) {
    if (typeof fn !== 'function') throw Error('Missing secure handoff dependency: '+name);
  }
  let phase='cashier', checkoutId=null, guestRevoker=null, pending=false;
  const requirePhase = expected => {
    if (phase!==expected || pending) throw Error('Checkout handoff is not in '+expected+' state');
  };
  async function handToCustomer() {
    requirePhase('cashier');
    pending=true;
    try {
      // Server MUST atomically start checkout and issue a short-lived,
      // one-checkout capability only to the authenticated cashier.
      const started=await beginCheckout();
      if (!started || !started.checkoutId) throw Error('Checkout not started');
      checkoutId=started.checkoutId;
      // Claim/lock before minting any guest token. This is intentionally
      // ordered: an unsuccessful cashier lock must never create a credential
      // the customer can reuse. The server must verify checkout ownership.
      const locked=await lockCashier(checkoutId);
      if (locked!==true) throw Error('Cashier credentials not cleared');
      const grant=await issueCheckoutCapability(checkoutId);
      if (!grant || grant.checkoutId!==checkoutId ||
          typeof grant.capability!=='string' || !grant.capability ||
          typeof grant.revoke!=='function') throw Error('Invalid scoped guest grant');
      guestRevoker=grant.revoke;
      phase='guest';
      await openIsolatedGuest({checkoutId,capability:grant.capability,...(grant.expiresAt?{expiresAt:grant.expiresAt}:{})});
      return {phase};
    } catch(e) {
      // Once the cashier has locked, never silently restore cashier controls.
      if (guestRevoker) await guestRevoker().catch(()=>{});
      phase='locked';
      throw e;
    } finally {pending=false;}
  }
  async function customerCompleted() {
    requirePhase('guest');
    const status=await getCheckoutStatus(checkoutId);
    if (status!=='contact_received') throw Error('Customer response not verified');
    phase='customer_complete';
    return {message:'Your information is all set! Please turn the iPad back to your cashier to finish checking out.'};
  }
  function showCashierLock() {
    requirePhase('customer_complete');
    phase='locked';
    return {message:'Customer step complete — Cashier, scan your badge to continue'};
  }
  async function badgeResume(badge) {
    requirePhase('locked');
    pending=true;
    try {
      // Badge must be checked by the server against the still-valid shift.
      const proof=await verifyShiftBadge({badge,checkoutId});
      if (!proof || proof.verified!==true || proof.checkoutId!==checkoutId)
        throw Error('Badge not authorized for pending checkout');
      const status=await getCheckoutStatus(checkoutId);
      if (status!=='contact_received') throw Error('Customer step not completed');
      await resumeCashier({checkoutId,proof});
      phase='payment';
      return {phase};
    } finally {pending=false;}
  }
  async function finishSale(payment) {
    requirePhase('payment');
    pending=true;
    try {
      const result=await finishVerifiedSale({checkoutId,payment});
      if (!result || result.completed!==true || result.checkoutId!==checkoutId)
        throw Error('Sale completion not verified');
      // Server completion is irreversible. Never submit payment twice if
      // guest revocation, cleanup, or home navigation subsequently fails.
      phase='finalizing';
      // Attempt local credential cleanup even if server revocation fails.
      // Never show the home screen or permit another sale until both succeed.
      let revokeError=null;
      try { if (guestRevoker) await guestRevoker(); }
      catch (error) { revokeError=error; }
      let cleanupError=null;
      try { await clearGuestContext(); }
      catch (error) { cleanupError=error; }
      if (revokeError || cleanupError) {
        throw new AggregateError([revokeError,cleanupError].filter(Boolean),
          'Guest cleanup incomplete; checkout remains locked');
      }
      await showBrandedHome();
      phase='home'; checkoutId=null;guestRevoker=null;
      return {phase};
    } finally {pending=false;}
  }
  return {handToCustomer,customerCompleted,showCashierLock,badgeResume,
    finishSale,state:()=>({phase,checkoutId,pending})};
}
module.exports={createHandoffCoordinator};

return module.exports;})();
const frame=(function(){const module={exports:{}};const exports=module.exports;
'use strict';
/*
 * Isolated customer iframe bootstrap for the POS. A different HTTPS origin is
 * essential: allow-same-origin is needed for the customer's CORS Origin
 * header and exact-origin postMessage, but MUST NOT be used on a frame
 * which could run content from the cashier origin.
 */
function createIsolatedGuestFrame({window,container,cashierOrigin,guestOrigin,guestEntryUrl}) {
 if(!window || !container || typeof container.appendChild!=='function')
  throw Error('Customer frame dependencies missing');
 const cashier=new URL(cashierOrigin),guest=new URL(guestOrigin);
 const entry=guestEntryUrl===undefined?new URL('/',guest.origin):new URL(guestEntryUrl);
 const clean=u=>u.protocol==='https:' && !u.username&&!u.password&&
  !u.search&&!u.hash&&u.pathname==='/';
 const cleanEntry=entry.protocol==='https:' && !entry.username&&!entry.password&&
  !entry.search&&!entry.hash&&entry.origin===guest.origin &&
  ['/', '/pos-guest/', '/pos-guest/index.html', '/pos-guest-production/', '/pos-guest-production/index.html'].includes(entry.pathname);
 if(!clean(cashier)||!clean(guest)||!cleanEntry||cashier.origin===guest.origin ||
    window.location?.origin!==cashier.origin)
  throw Error('Isolated, clean HTTPS cashier and guest origins required');
 let current=null,pendingReject=null;
 function closeCurrent() {
  const old=current;current=null;
  if(old){old.removeAttribute('src');old.remove()}
 }
 async function open({checkoutId,capability,expiresAt,checkoutKind='retail'}) {
  if(!['retail','christmas_preorder'].includes(checkoutKind))throw Error('Unknown checkout type');
  if(current)throw Error('Guest frame is already open');
  if(typeof checkoutId!=='string' || !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(checkoutId) ||
     typeof capability!=='string' || !/^[a-f0-9]{64}$/i.test(capability))
   throw Error('Invalid checkout-specific guest authorization');
  if(expiresAt!==undefined&&(typeof expiresAt!=='string'||!Number.isFinite(Date.parse(expiresAt))||Date.parse(expiresAt)<=Date.now()))
   throw Error('Guest checkout authorization expired');
  if(typeof window.addEventListener!=='function' ||
     typeof window.removeEventListener!=='function' ||
     typeof window.setTimeout!=='function' ||
     typeof window.clearTimeout!=='function')
   throw Error('Customer origin handshake requires supported browser APIs');
  const frame=window.document.createElement('iframe');
  frame.setAttribute('sandbox','allow-scripts allow-forms allow-same-origin');
  frame.setAttribute('referrerpolicy','no-referrer');
  frame.setAttribute('allow','');
  frame.setAttribute('title','Persen Apparel secure customer checkout');
  frame.className='swivel-customer-frame';
  current=frame;
  // Do not send the capability on iframe load: a load event is not an
  // origin-authenticated document identity. Wait for a guest-origin READY
  // message and verify both its origin and its exact frame window source.
  const ready=new Promise((resolve,reject)=>{
   let timer=null,settled=false;
   const cleanup=()=>{
    window.removeEventListener('message',onReady);
    if(timer!==null)window.clearTimeout(timer);
    pendingReject=null;
   };
   const rejectLocked=error=>{
    if(settled)return;
    settled=true;cleanup();closeCurrent();reject(error);
   };
   const onReady=event=>{
    if(settled||current!==frame||event.origin!==guest.origin||
       event.source!==frame.contentWindow||
       event.data?.type!=='persen:checkout-ready:v1')return;
    // A slow iframe must not receive a capability that expired during READY.
    if(expiresAt!==undefined&&Date.parse(expiresAt)<=Date.now()){
     rejectLocked(Error('Guest checkout authorization expired'));return;
    }
    if(checkoutKind==='christmas_preorder'&&event.data.preorderCheckout!==true){rejectLocked(Error('Customer checkout does not support preorders'));return;}
    settled=true;cleanup();
    try{
     frame.contentWindow.postMessage(
      {type:'persen:checkout-bootstrap:v1',checkoutId,capability,...(expiresAt?{expiresAt}:{}),...(checkoutKind==='christmas_preorder'?{checkoutKind}: {})},
      guest.origin
     );
     resolve(frame);
    }catch(_){closeCurrent();reject(Error('Guest bootstrap unavailable'))}
   };
   pendingReject=rejectLocked;
   window.addEventListener('message',onReady);
   timer=window.setTimeout(()=>rejectLocked(Error('Guest checkout ready timeout')),10000);
   frame.src=entry.href;
   try{container.appendChild(frame)}
   catch(_){rejectLocked(Error('Guest frame could not be mounted'))}
  });
  return ready;
 }
 function dispose(){
  if(pendingReject)pendingReject(Error('Guest frame disposed before ready'));
  closeCurrent();
 }
 return Object.freeze({open,dispose,active:()=>!!current});
}
module.exports={createIsolatedGuestFrame};

return module.exports;})();
const bridge=(function(){const module={exports:{}};const exports=module.exports;const require=name=>{if(name==='./handoff-rpc-adapter.cjs')return adapter;if(name==='./checkout-handoff-coordinator.cjs')return coordinator;throw Error('Unexpected secure handoff module: '+name);};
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
 finishAuthoritativeSale, clearGuest, showHome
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
    client,shiftId:auth.shift_id,shiftSecret:auth.shift_secret,registerId,
    allowDiscount:auth.role==='owner'
   });
   adjustmentCall=(args)=>call('pos_manual_adjustment',{...args,p_shift:auth.shift_id,p_secret:auth.shift_secret,p_register:registerId});
   // Estimate transport alone receives the original shift proof, never the DOM or guest.
   if(typeof client.invokeEstimate==='function')estimateCall=(request)=>client.invokeEstimate({
    action:request.action,document_kind:request.document_kind,request_id:request.request_id,invoice_number:request.invoice_number,estimate:request.estimate,print:request.print,email:request.email,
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
  if(preparing||estimatePending||estimateRecoveryId||current.pending||current.phase!=='cashier')throw Error('Checkout is not ready; resolve any estimate first');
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
  if(!estimateCall||locked||preparing||estimatePending||current.phase!=='cashier'||current.pending)
   throw Error('Unlock the employee estimate register first.');
  if(!request||(request.document_kind!==undefined&&!['Estimate','Invoice'].includes(request.document_kind))||(request.document_kind==='Invoice'&&(request.print||request.email))||!UUID.test(request.request_id||'')||typeof request.print!=='boolean'||(request.email!==undefined&&typeof request.email!=='boolean')||!request.estimate||
     typeof request.owner_badge!=='string'||request.owner_badge.trim().length<8||request.owner_badge.length>256||
     typeof request.owner_pin!=='string'||request.owner_pin.length<6||request.owner_pin.length>128)
   throw Error('Invalid estimate request');
  if(estimateRecoveryId&&estimateRecoveryId!==request.request_id)throw Error('Resolve the original estimate before creating another');
  const epoch=estimateEpoch;
  estimatePending=true;estimateRecoveryId=request.request_id;
  try{
   const result=await estimateCall(request);
   if(!result||result.error||!result.data||result.data.document_type!==(request.document_kind||'Estimate')||
      typeof result.data.invoice_number!=='string'||!(request.document_kind==='Invoice'?/^INV-POS-[A-F0-9]{48}$/:/^EST-POS-[A-F0-9]{48}$/).test(result.data.invoice_number)||!Number.isSafeInteger(result.data.total_cents)||
      (Number.isSafeInteger(request.estimate.total_cents)&&result.data.total_cents!==request.estimate.total_cents))
    throw Error('Estimate save not confirmed');
   assertReady();
   if(locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier')throw Error('Register locked during estimate; reconcile the original request');
   // Confirmation must be explicitly acknowledged after the operator sees it.
   return result.data;
  }finally{estimatePending=false}
 }
 async function documentAvailability(){
  assertReady();
  const epoch=estimateEpoch,call=estimateCall;
  const ready=()=>call&&call===estimateCall&&epoch===estimateEpoch&&!locked&&!preparing&&!estimatePending&&!coordinator.state().pending&&coordinator.state().phase==='cashier';
  if(!ready())return {};
  const result=await call({action:'status'});
  if(!ready()||result?.error||result?.data?.state!=='clear')return {};
  const flags=result.data.register_features;
  return {estimate:flags?.estimate===true,invoice:flags?.estimate===true&&flags?.invoice===true};
 }
 async function estimateRecoveryStatus(){
  assertReady();const current=coordinator.state(),epoch=estimateEpoch;
  if(!estimateCall||locked||preparing||estimatePending||current.pending||current.phase!=='cashier')throw Error('Unlock employee estimate register first');
  const result=await estimateCall({action:'status'});
  assertReady();if(locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier')throw Error('Register locked during estimate recovery');
  const data=result?.data;
  if(result?.error||!data||!['clear','owner_required','uncertain','confirmed'].includes(data.state))throw Error('Estimate recovery unavailable');
  if(data.state==='owner_required'){estimateRecoveryId=estimateRecoveryId||'owner_required';return {state:'owner_required'}}
  if(data.state==='clear')return estimateRecoveryId?{state:'uncertain',request_id:estimateRecoveryId}:{state:'clear'};
  if(!UUID.test(data.request_id||'')||!/^(EST|INV)-POS-[A-F0-9]{48}$/.test(data.invoice_number||''))throw Error('Estimate recovery unavailable');
  if(estimateRecoveryId&&estimateRecoveryId!=='owner_required'&&estimateRecoveryId!==data.request_id)throw Error('Estimate recovery identity changed');
  estimateRecoveryId=data.request_id;
  return {state:data.state,request_id:data.request_id,invoice_number:data.invoice_number,same_shift:data.same_shift===true};
 }
 async function acknowledgeEstimate(request){
  assertReady();const current=coordinator.state(),epoch=estimateEpoch;
  if(!estimateCall||locked||preparing||estimatePending||current.pending||current.phase!=='cashier'||!request||!UUID.test(request.request_id||'')||!/^(EST|INV)-POS-[A-F0-9]{48}$/.test(request.invoice_number||'')||estimateRecoveryId!==request.request_id)
   throw Error('Estimate acknowledgement unavailable');
  estimatePending=true;
  try{
   const result=await estimateCall({action:'acknowledge',request_id:request.request_id,invoice_number:request.invoice_number});
   assertReady();
   if(result?.error||result?.data?.acknowledged!==true||locked||epoch!==estimateEpoch||coordinator.state().phase!=='cashier')throw Error('Estimate acknowledgement not confirmed');
   estimateRecoveryId=null;return true;
  }finally{estimatePending=false}
 }
 return Object.freeze({documentAvailability,saveEstimate,estimateRecoveryStatus,acknowledgeEstimate,manualAdjustment,startShift,handToCustomer,confirmCustomerCompleted,
  requireBadge,resumeWithBadge,recordCash,finishSale,unlockNextSale,lockForIdle,unlockIdle,state});
}
module.exports={createStagingHandoffBridge};

return module.exports;})();
window.PersenPOSSecureHandoff=Object.freeze({
 createStagingHandoffBridge:bridge.createStagingHandoffBridge,
 createIsolatedGuestFrame:frame.createIsolatedGuestFrame
});
})();
