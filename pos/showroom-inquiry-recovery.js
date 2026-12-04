/* Cashier-only inquiry transport protocol. The four calls MUST be bound
 * to current verified employee credentials inside the existing private
 * bridge. No PII storage, direct RPC, payment, or guest capability here.
 * Not wired to production navigation; recovery UI must be integrated first.
 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PersenPOSInquiryRecovery=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
 'use strict';
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 function create({isAuthorized,prepare,commit,status,resolve}){
  if([isAuthorized,prepare,commit,status,resolve].some(x=>typeof x!=='function'))throw Error('Recovery transport incomplete');
  let pending=false,uncertain=false;
  const guard=()=>{if(isAuthorized()!==true)throw Error('Employee authorization required')};
  const unpaid=r=>r?.paid===false&&r.reserved===false;
  async function inspect(){
   guard();const r=await status();guard();
   if(r?.blocked===false&&Object.keys(r).length===1)return Object.freeze({blocked:false});
   if(r?.blocked!==true)throw Error('Recovery status unverified');
   if(r.state==='owner_recovery_required')return Object.freeze({blocked:true,state:r.state});
   if(!['prepared','saved'].includes(r.state)||!uuid.test(r.request_id||'')||!unpaid(r)||
    (r.state==='saved'?!uuid.test(r.inquiry_id||''):r.inquiry_id!==null)||typeof r.can_cancel!=='boolean'||
    (r.state==='saved'&&r.can_cancel))throw Error('Recovery status unverified');
   return Object.freeze({blocked:true,state:r.state,request_id:r.request_id,inquiry_id:r.inquiry_id,can_cancel:r.can_cancel});
  }
  async function submit(args){
   guard();if(pending||uncertain||!uuid.test(args?.p_request_id||''))throw Error('Resolve existing inquiry first');
   pending=true;const id=args.p_request_id;
   try{
    const current=await inspect();if(current.blocked)throw Error('Existing inquiry requires recovery');
    const p=await prepare(id);guard();
    if(!unpaid(p)||p.request_id!==id||p.state!=='prepared')throw Error('Inquiry intent unverified');
    const saved=await commit(args);guard();
    if(!unpaid(saved)||saved.request_id!==id||saved.recovery_state!=='saved'||saved.status!=='nonbinding_inquiry'||!uuid.test(saved.inquiry_id||''))throw Error('Inquiry save unverified');
    // Do not acknowledge automatically. Employee must see the saved result
    // and explicitly reconcile it before another submission.
    uncertain=true;return saved;
   }catch(e){uncertain=true;throw Error('Inquiry result unverified; recovery required')}
   finally{pending=false}
  }
  async function reconcile(id,action){
   guard();if(pending||!uuid.test(id||'')||!['acknowledge','cancel'].includes(action))throw Error('Invalid recovery request');
   pending=true;
   try{
    const current=await inspect();
    // If the prior resolution response was lost, a now-clear register can
    // replay the exact resolution. The server checks its terminal tombstone.
    if(current.blocked&&(current.request_id!==id||
       (action==='acknowledge'?current.state!=='saved':current.state!=='prepared'||current.can_cancel!==true)))throw Error('Recovery action unavailable');
    if(!current.blocked&&!uncertain)throw Error('Recovery action unavailable');
    const result=await resolve(id,action);guard();
    if(!unpaid(result)||result.request_id!==id||result.state!==(action==='acknowledge'?'acknowledged':'cancelled'))throw Error('Recovery resolution unverified');
    uncertain=false;return Object.freeze({request_id:id,state:result.state});
   }catch(e){uncertain=true;throw Error('Recovery result unverified')}
   finally{pending=false}
  }
  return Object.freeze({inspect,submit,reconcile,blockedLocally:()=>pending||uncertain});
 }
 return Object.freeze({create});
});
