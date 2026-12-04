/* Cashier-only navigation adapter. No credentials, RPCs, storage or payment logic.
 * Release switches remain off until the integration owner verifies server gates.
 * A browser switch is not authorization: the private bridge must recheck it. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSShowroomNavigation=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const release=Object.freeze({estimate:false,invoice:false,preorder:false,paidPreorder:false});
 function create({host,isAuthorized,isCartClear,getEstimateSave,getEstimateRecovery=()=>null,getEstimateAcknowledge=()=>null,getPreorderAdapter,onView=()=>{},onNotice=()=>{},onRecoveryRequired=()=>{},onEstimateRecoveryRequired=()=>{},features=release,
  loadEstimate=()=>import('./showroom-estimate-editor.mjs'),
  loadPreorder=async()=>{await import('./preorder-checkout-model.js');await import('./preorder-receipt.js');await import('./preorder-checkout-view.js');return globalThis.PersenPOSPreorderView}
 }){
  let current=null,estimateInterrupted=false,recoveryBlocked=false;
  const canOpen=()=>isAuthorized()===true&&isCartClear()===true&&!recoveryBlocked;
  function available(kind){
   if(!canOpen())return false;
   if(kind==='estimate'||kind==='invoice')return features[kind]===true&&!estimateInterrupted&&typeof getEstimateSave()==='function'&&typeof getEstimateRecovery()==='function'&&typeof getEstimateAcknowledge()==='function';
   if(kind==='preorder')return features.preorder===true;
   return false;
  }
  function close({silent=false}={}){
   const entry=current;current=null;
   if(entry){
    if((entry.kind==='estimate'||entry.kind==='invoice')&&(entry.pending||entry.uncertain||entry.confirmed)){
     estimateInterrupted=true;recoveryBlocked=true;
     // Only an opaque identity is reported; never retain the request or credentials here.
     try{onEstimateRecoveryRequired(entry.requestId)}catch{/* Lock and teardown must still complete. */}
     if(!silent)onNotice('Estimate result unverified. Owner must reconcile it in Command Center before another transaction.');
    }
    try{if(typeof entry.view?.destroy==='function')entry.view.destroy();else entry.view?.dispose?.()}catch{/* Disposal failure must not prevent lock or removal. */}
   }
   host.replaceChildren();host.hidden=true;
   if(entry)onView(null);
  }
  function requireRecovery(a,identity){
   recoveryBlocked=true;
   close({silent:true});
   onRecoveryRequired(identity);
   // This is an opaque request identity only. The bridge must durably persist
   // the recovery blocker server-side; the local latch is not a substitute.
   try{Promise.resolve(a.requireRecovery(identity)).catch(()=>{})}catch{}
   onNotice('Preorder result unverified. Owner recovery is required before another transaction.');
  }
  async function open(kind){
   if(current||!available(kind)){onNotice('This action is unavailable. Verify the shift, clear the retail cart, and check integration readiness.');return false}
   const entry={kind,view:null,pending:false,uncertain:false,requestId:null,confirmed:null,recoveryReady:false};current=entry;host.hidden=false;onView(kind);
   const authorized=()=>current===entry&&canOpen();
   const exit=()=>{if(current===entry)close()};
   try{
    if(kind==='estimate'||kind==='invoice'){
     const module=await loadEstimate();
     if(!authorized()||!available(kind)){if(current===entry)close();return false}
     if(typeof module?.mountEstimateEditor!=='function')throw Error('Estimate module unavailable');
     entry.view=module.mountEstimateEditor(host,{canUseRegister:authorized,onClose:exit,allowDraftInvoice:kind==='invoice',documentKind:kind==='invoice'?'Invoice':'Estimate',
      loadRecovery:async()=>{
       if(!authorized()||entry.pending||entry.confirmed)throw Error('Verified estimate recovery session required');
       const load=getEstimateRecovery();
       if(typeof load!=='function')throw Error('Estimate recovery adapter unavailable');
       entry.pending=true;entry.recoveryReady=false;entry.uncertain=true;
       try{
        const result=await load();
        if(!authorized()||getEstimateRecovery()!==load)throw Error('Estimate recovery unverified after lock');
        if(!result||!['clear','owner_required','uncertain','confirmed'].includes(result.state))throw Error('Estimate recovery unavailable');
        if(result.state==='clear'){
         if(entry.requestId||entry.confirmed)throw Error('Original estimate remains unresolved');
         entry.uncertain=false;entry.recoveryReady=true;
        }else{
         entry.uncertain=true;
         if(result.state!=='owner_required'){
          if(typeof result.request_id!=='string'||!result.request_id||result.request_id.length>128||typeof result.invoice_number!=='string'||!result.invoice_number||result.invoice_number.length>128)throw Error('Invalid estimate recovery identity');
          if(entry.requestId&&entry.requestId!==result.request_id)throw Error('Estimate recovery identity changed');
          entry.requestId=result.request_id;
          if(result.state==='confirmed')entry.confirmed=result.invoice_number;
         }
        }
        return result;
       }finally{entry.pending=false}
      },
      acknowledgeEstimate:async request=>{
       if(!authorized()||entry.pending||!entry.confirmed||request?.request_id!==entry.requestId||request?.invoice_number!==entry.confirmed)throw Error('Exact confirmed estimate acknowledgement required');
       const ack=getEstimateAcknowledge();
       if(typeof ack!=='function')throw Error('Estimate acknowledgement adapter unavailable');
       entry.pending=true;
       try{
        const result=await ack(request);
        if(!authorized()||getEstimateAcknowledge()!==ack||result!==true)throw Error('Estimate acknowledgement not confirmed');
        entry.uncertain=false;entry.confirmed=null;entry.requestId=null;entry.recoveryReady=false;return true;
       }finally{entry.pending=false}
      },
      saveEstimate:async request=>{
      if(!authorized()||entry.pending||entry.confirmed||!entry.recoveryReady||!available(kind))throw Error('Verified estimate session required');
      const expected=kind==='invoice'?'Invoice':'Estimate';
      if((request?.document_kind||'Estimate')!==expected||(expected==='Invoice'&&(request.print||request.email)))throw Error('Document type not available in this view');
      const requestId=request?.request_id;
      if(typeof requestId!=='string'||!requestId||requestId.length>128)throw Error('Estimate request identity required');
      if(entry.uncertain&&entry.requestId!==requestId)throw Error('Reconcile the original estimate before starting another');
      const save=getEstimateSave();entry.requestId=requestId;entry.pending=true;entry.uncertain=true;
      try{
       const result=await save(request);
       if(!authorized()||getEstimateSave()!==save)throw Error('Estimate result unverified after lock; reconcile before retrying');
       if(result?.document_type!==expected||typeof result.invoice_number!=='string'||!result.invoice_number||!Number.isSafeInteger(request?.estimate?.total_cents)||result.total_cents!==request.estimate.total_cents)throw Error('Estimate save not confirmed');
       entry.confirmed=result.invoice_number;return result;
      }finally{entry.pending=false}
     }});
    }else{
     const view=await loadPreorder();
     if(!authorized()||!available(kind)){if(current===entry)close();return false}
     if(typeof view?.mount!=='function')throw Error('Preorder module unavailable');
     const a=getPreorderAdapter();
     const guarded=method=>request=>{
      if(!authorized()||!available(kind)||getPreorderAdapter()!==a)throw Error('Verified preorder session required');
      return a[method](request);
     };
     // Actual inquiry adapter exposes inquiryOnly + inquiry, without quote.
     // Never forward handoff from any adapter until paid settlement is reviewed.
     const adapter={};
     if(a?.inquiryOnly===true&&typeof a.inquiry==='function'&&typeof a.requireRecovery==='function'){
      adapter.inquiryOnly=true;adapter.inquiry=guarded('inquiry');
     }
     entry.view=view.mount({host,isAuthorized:authorized,adapter,onExit:exit,onRecoveryRequired:identity=>requireRecovery(a,identity)});
    }
    if(!entry.view||!authorized()){if(current===entry)close();return false}
    return true;
   }catch{if(current===entry){close();onNotice('Showroom module could not open. No transaction was started.')}return false}
  }
  return Object.freeze({open,close,available,active:()=>current!==null,recoveryBlocked:()=>recoveryBlocked,estimateInterrupted:()=>estimateInterrupted});
 }
 return Object.freeze({create,release});
});
