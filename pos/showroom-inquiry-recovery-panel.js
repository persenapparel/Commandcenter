/* Cashier-only inquiry recovery panel. No customer data, storage, generic
 * RPC, payment or owner credentials. Requires the existing verified shift
 * and a private bridge implementing inspect/reconcile. Host is inside main.
 * The caller must destroy the panel synchronously on every cashier lock.
 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSInquiryRecoveryPanel=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 function mount({host,isAuthorized,transport,onClear,onClose=()=>{},onBlocked=()=>{}}){
  if(!host||!host.closest('main')||host.childElementCount||typeof isAuthorized!=='function'||isAuthorized()!==true||typeof transport?.inspect!=='function'||typeof transport?.reconcile!=='function'||typeof onClear!=='function')throw Error('Verified employee recovery surface required.');
  let closed=false,busy=false,current=null,revision=0,timer=null,lastResolution=null;
  const doc=host.ownerDocument;
  const panel=doc.createElement('section');panel.className='panel showroom-inquiry-recovery';panel.setAttribute('aria-label','Nonbinding inquiry recovery');
  const el=(tag,text)=>{const node=doc.createElement(tag);node.textContent=text;panel.append(node);return node};
  el('h2','Christmas inquiry recovery');
  el('p','An inquiry is never a paid order or a merchandise reservation. Do not collect payment.');
  const detail=el('p','Checking register recovery status…');detail.setAttribute('role','status');detail.setAttribute('aria-live','polite');
  const reference=el('p','');
  const refresh=el('button','Check again'),retry=el('button','Verify previous resolution'),ack=el('button','Acknowledge saved inquiry'),cancel=el('button','Cancel unsaved inquiry (owner only)'),close=el('button','Close recovery panel');
  for(const b of [refresh,retry,ack,cancel,close])b.type='button';
  ack.hidden=cancel.hidden=retry.hidden=true;
  host.append(panel);
  const active=()=>!closed&&isAuthorized()===true&&!doc.hidden;
  function destroy(){if(closed)return;closed=true;revision++;clearInterval(timer);doc.removeEventListener('visibilitychange',visibility);current=null;lastResolution=null;reference.textContent='';detail.textContent='';panel.replaceChildren();panel.remove()}
  function visibility(){if(!active())destroy()}
  function valid(){if(!active()){destroy();return false}return true}
  function buttons(){refresh.disabled=busy;retry.disabled=busy;retry.hidden=!lastResolution;close.disabled=busy;ack.disabled=cancel.disabled=busy;ack.hidden=current?.state!=='saved';cancel.hidden=!(current?.state==='prepared'&&current.can_cancel===true);}
  function blocked(message){current=null;reference.textContent='';detail.textContent=message;buttons();onBlocked();}
  function render(s){
   current=s;reference.textContent='';
   if(!s.blocked){
    // A lost prepare may still be arriving. Clear only if the bridge has no
    // local unresolved identity. Do not interpret a blank read as resolution.
    if(transport.blockedLocally?.()===true){blocked('A previous request is still unverified. Owner reconciliation is required.');return}
    detail.textContent='No unresolved inquiry found.';buttons();onClear();return;
   }
   if(s.state==='owner_recovery_required'){detail.textContent='Another employee started an inquiry. Ask the owner to review this register.';}
   else if(s.state==='prepared'){detail.textContent='An inquiry was started but not saved. An owner may cancel it; do not create another request.';reference.textContent='Request reference: '+s.request_id;}
   else if(s.state==='saved'){detail.textContent='The inquiry was saved. No payment was recorded and no garment was reserved. Acknowledge it before proceeding.';reference.textContent='Inquiry reference: '+s.inquiry_id;}
   else {blocked('Recovery status could not be verified.');return}
   buttons();onBlocked();
  }
  async function inspect(){
   if(!valid()||busy)return;
   const token=++revision;busy=true;buttons();detail.textContent='Checking recovery status…';
   try{const s=await transport.inspect();if(valid()&&token===revision)render(s)}
   catch{if(valid()&&token===revision)blocked('Recovery status unavailable. Do not submit another inquiry.')}
   finally{if(!closed&&token===revision){busy=false;buttons()}}
  }
  async function resolve(action){
   if(!valid()||busy||!current?.blocked||!current.request_id)return;
   if(action==='acknowledge'?current.state!=='saved':current.state!=='prepared'||current.can_cancel!==true)return;
   const id=current.request_id;lastResolution={id,action};await replay();
  }
  async function replay(){
   if(!valid()||busy||!lastResolution)return;
   const {id,action}=lastResolution,token=++revision;busy=true;buttons();
   try{await transport.reconcile(id,action);if(!valid()||token!==revision)return;lastResolution=null;
    // A second authenticated read detects another unresolved request.
    const next=await transport.inspect();if(valid()&&token===revision)render(next);
   }catch{if(valid()&&token===revision)blocked('Resolution could not be verified. Check again; do not retry an inquiry.')}
   finally{if(!closed&&token===revision){busy=false;buttons()}}
  }
  refresh.onclick=()=>void inspect();retry.onclick=()=>void replay();ack.onclick=()=>void resolve('acknowledge');cancel.onclick=()=>void resolve('cancel');
  close.onclick=()=>{if(valid()&&!busy){destroy();onClose()}};
  doc.addEventListener('visibilitychange',visibility);timer=setInterval(visibility,250);buttons();void inspect();
  return Object.freeze({destroy,inspect,resolve});
 }
 return Object.freeze({mount});
});
