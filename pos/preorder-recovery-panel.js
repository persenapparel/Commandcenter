/* Cashier-only recovery panel for the reviewed backend inspect/reconcile client.
 * Status is authoritative but not a global unlock: callers must keep the
 * register blocked if an older prepare/commit could still reach the server.
 * Never stores credentials, contact details, amounts, or customer records. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSPreorderRecoveryPanel=api})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 function normalize(r){
  if(r?.blocked===false&&Object.keys(r).length===1)return Object.freeze({blocked:false});
  if(r?.blocked!==true)throw Error('Recovery status unavailable');
  if(r.state==='owner_recovery_required')return Object.freeze({blocked:true,state:r.state});
  if(!['prepared','saved'].includes(r.state)||!uuid.test(r.request_id||'')||typeof r.can_cancel!=='boolean'||
    (r.state==='prepared'?r.inquiry_id!==null:!uuid.test(r.inquiry_id||'')||r.can_cancel!==false))throw Error('Recovery status unavailable');
  return Object.freeze({blocked:true,state:r.state,request_id:r.request_id,inquiry_id:r.inquiry_id,can_cancel:r.can_cancel});
 }
 function mount({host,isAuthorized,inspect,reconcile,onStatus=()=>{},onExit=()=>{}}){
  if(!host?.closest('main')||host.childElementCount||[isAuthorized,inspect,reconcile,onStatus,onExit].some(x=>typeof x!=='function')||isAuthorized()!==true)throw Error('Verified employee recovery session required');
  const doc=host.ownerDocument,section=doc.createElement('section');section.className='preorder-recovery';host.append(section);
  const add=(tag,text)=>{const el=doc.createElement(tag);el.textContent=text;section.append(el);return el};
  add('h2','Preorder inquiry recovery');add('p','No payment or inventory reservation is made by an inquiry. Review the server status before starting another transaction.');
  const status=add('p','Checking inquiry recovery status…');status.setAttribute('role','status');
  const ref=add('p','');
  const refresh=add('button','Refresh status'),ack=add('button','Acknowledge saved inquiry'),cancel=add('button','Cancel unsaved inquiry (owner only)'),exit=add('button','Back to employee home');
  for(const b of [refresh,ack,cancel,exit])b.type='button';
  ack.hidden=cancel.hidden=true;
  let current=null,closed=false,busy=false,revision=0,cancelArmed=false;
  function dispose(){if(closed)return;closed=true;revision++;current=null;ref.textContent='';section.replaceChildren();section.remove()}
  function guard(){if(closed)return false;if(isAuthorized()!==true){dispose();return false}return true}
  function render(){
   if(!guard())return;
   ack.hidden=current?.state!=='saved';cancel.hidden=current?.state!=='prepared'||current.can_cancel!==true;
   ack.disabled=cancel.disabled=refresh.disabled=exit.disabled=busy;
   cancel.textContent=cancelArmed?'Confirm cancellation of this unsaved inquiry':'Cancel unsaved inquiry (owner only)';
   ref.textContent=current?.request_id?'Request: '+current.request_id:'';
  }
  function show(s){
   current=normalize(s);cancelArmed=false;
   if(!current.blocked)status.textContent='No unresolved inquiry reported by the server. The register may still require reconciliation of a pending request.';
   else if(current.state==='saved')status.textContent='Inquiry saved — NOT PAID, no inventory reserved. Acknowledge the saved inquiry; do not submit it again.';
   else if(current.state==='prepared')status.textContent=current.can_cancel?'An inquiry was prepared but not saved. Only the owner can cancel this exact request.':'An inquiry was prepared but not saved. Ask the owner to reconcile it.';
   else status.textContent='Another employee has an unresolved inquiry. Owner reconciliation required.';
   onStatus(current);render();
  }
  async function refreshStatus(){
   if(!guard()||busy)return false;
   busy=true;current=null;cancelArmed=false;const token=++revision;status.textContent='Checking inquiry recovery status…';render();
   try{const r=await inspect();if(!guard()||token!==revision)return false;show(r);return true}
   catch{if(guard()&&token===revision){current=null;status.textContent='Recovery status unverified. Do not start another transaction.';onStatus(null)}return false}
   finally{if(!closed&&token===revision){busy=false;render()}}
  }
  async function action(kind){
   if(!guard()||busy||!current?.blocked||!current.request_id)return false;
   if(kind==='acknowledge'&&current.state!=='saved')return false;
   if(kind==='cancel'&&(current.state!=='prepared'||current.can_cancel!==true))return false;
   if(kind==='cancel'&&!cancelArmed){cancelArmed=true;status.textContent='Confirm that this exact unsaved inquiry should be cancelled. No saved inquiry will be deleted.';render();return false}
   busy=true;cancelArmed=false;const id=current.request_id,token=++revision;status.textContent='Verifying recovery resolution…';render();
   try{
    const r=await reconcile(id,kind);if(!guard()||token!==revision)return false;
    if(r?.request_id!==id||r.state!==(kind==='acknowledge'?'acknowledged':'cancelled'))throw Error('Resolution unverified');
    // Never auto-release on the mutation response alone.
    const next=await inspect();if(!guard()||token!==revision)return false;
    show(next);return true;
   }catch{if(guard()&&token===revision){current=null;status.textContent='Recovery resolution unverified. Refresh status before taking further action.';onStatus(null)}return false}
   finally{if(!closed&&token===revision){busy=false;render()}}
  }
  refresh.onclick=()=>void refreshStatus();ack.onclick=()=>void action('acknowledge');cancel.onclick=()=>void action('cancel');
  exit.onclick=()=>{if(guard()&&!busy){dispose();onExit()}};
  render();
  return Object.freeze({dispose,refresh:refreshStatus});
 }
 return Object.freeze({normalize,mount});
});
