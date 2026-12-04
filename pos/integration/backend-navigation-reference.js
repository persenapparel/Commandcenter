/* ARCHIVED alternative lifecycle, for backend regression fixtures only. Use register UI owner's actual navigation module for integration.
 * Cashier-only navigation lifecycle. Both actual modules retain their own
 * controllers, permissions and data validation. Never expose employee proof.
 * Use inside employee home; existing retail/inventory handlers remain intact.
 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSBackendNavigationReference=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function create({host,menu,surface=host,canUseRegister,hasBlocker,mountPreorder,loadEstimate,makeInquiryAdapter,saveEstimate,onExit,onRecoveryRequired,report=()=>{}}){
  if(!host||!menu||typeof canUseRegister!=='function'||typeof hasBlocker!=='function'||typeof onExit!=='function')throw Error('Employee navigation dependencies missing.');
  let generation=0,mode=null,instance=null;
  const authorized=()=>canUseRegister()===true&&!hasBlocker();
  const active=()=>mode!==null;
  function clear(){
   generation++;const current=instance;instance=null;mode=null;
   try{if(typeof current?.dispose==='function')current.dispose();else if(typeof current?.destroy==='function')current.destroy();}
   catch(_){/* Failure to dispose must never prevent the cashier lock. */}
   finally{host.replaceChildren();host.hidden=true;surface.hidden=true;menu.hidden=false;}
  }
  function exit(token){if(token!==generation)return false;clear();if(authorized())onExit();return true}
  async function open(kind){
   if(!authorized()||active()||!['preorder','estimate'].includes(kind))return false;
   if(kind==='preorder'&&(typeof mountPreorder!=='function'||typeof makeInquiryAdapter!=='function'))return false;
   if(kind==='estimate'&&(typeof loadEstimate!=='function'||typeof saveEstimate!=='function'))return false;
   const token=++generation;mode=kind;menu.hidden=true;surface.hidden=false;host.hidden=false;
   const current=()=>token===generation&&mode===kind&&authorized()&&!host.hidden;
   try{
    if(kind==='estimate'){
     const mod=await loadEstimate();
     if(!current()){if(token===generation)clear();return false}
     if(typeof mod?.mountEstimateEditor!=='function')throw Error('Estimate editor unavailable.');
     instance=mod.mountEstimateEditor(host,{canUseRegister:current,
      saveEstimate:async request=>{if(!current())throw Error('Verified employee register required.');const result=await saveEstimate(request);if(!current())throw Error('Register locked; reconcile estimate before retrying.');return result;},
      onClose:()=>exit(token)});
     if(typeof instance?.destroy!=='function')throw Error('Estimate editor lifecycle unavailable.');
    }else{
     const adapter=await makeInquiryAdapter(current);
     if(!current()){if(token===generation)clear();return false}
     // No handoff transport exists in this integration. Even a future adapter
     // accidentally returning handoff cannot turn the preview into a paid path.
     const safe={};if(typeof adapter?.quote==='function')safe.quote=request=>{if(!current())throw Error('Verified employee register required.');return adapter.quote(request)};
     if(typeof adapter?.inquiry==='function'){
      if(typeof onRecoveryRequired!=='function')throw Error('Owner recovery handler required.');
      safe.inquiry=request=>{if(!current())throw Error('Verified employee register required.');return adapter.inquiry(request)};
     }
     instance=mountPreorder({host,isAuthorized:current,adapter:Object.freeze(safe),onExit:()=>exit(token),
      // Recovery notification is intentionally NOT gated by current(): a
      // lost response after lock still needs an owner reconciliation.
      onRecoveryRequired:identity=>onRecoveryRequired?.(identity)});
     if(typeof instance?.dispose!=='function')throw Error('Preorder view lifecycle unavailable.');
    }
    if(!current()){if(token===generation)clear();return false}
    return true;
   }catch(error){if(token===generation){clear();report(error?.message||'Showroom module unavailable.')}return false;}
  }
  return Object.freeze({open,clear,active,mode:()=>mode});
 }
 return Object.freeze({create});
});
