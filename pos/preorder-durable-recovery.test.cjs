'use strict';
const P=require('./preorder-recovery-panel.js'),I=require('./preorder-inquiry-contract.js'),M=require('./preorder-checkout-model.js'),R=require('./showroom-inquiry-recovery.js');
async function suite(P,I,M,R){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('Expected '+b+' got '+a);n++};
 const rejects=async f=>{let failed=false;try{await f()}catch{failed=true}eq(failed,true)};
 const id='00000000-0000-4000-8000-000000000003',inquiry='00000000-0000-4000-8000-000000000004';
 const clear={blocked:false},prepared={blocked:true,state:'prepared',request_id:id,inquiry_id:null,can_cancel:true},saved={blocked:true,state:'saved',request_id:id,inquiry_id:inquiry,can_cancel:false};
 function fixture(initial){
  let authorized=true,server=initial,removed=false,fail=false;const calls=[],statuses=[];
  class Node{constructor(doc,tag){this.ownerDocument=doc;this.tag=tag;this.children=[];this.hidden=false;this.disabled=false;this.textContent=''}get childElementCount(){return this.children.length}closest(){return true}append(x){this.children.push(x)}replaceChildren(){this.children=[]}remove(){removed=true}setAttribute(){}}
  const doc={createElement:t=>new Node(doc,t)},host=new Node(doc,'div');
  const panel=P.mount({host,isAuthorized:()=>authorized,inspect:async()=>{calls.push('inspect');if(fail)throw Error('offline');return server},reconcile:async(request,action)=>{calls.push([request,action]);server=clear;return {request_id:request,state:action==='cancel'?'cancelled':'acknowledged'}},onStatus:s=>statuses.push(s)});
  const section=host.children[0],button=t=>section.children.find(x=>x.tag==='button'&&x.textContent===t);
  return {panel,calls,statuses,section,button,lock:()=>{authorized=false},removed:()=>removed,fail:()=>{fail=true},set:s=>{server=s}};
 }
 const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve()};
 let h=fixture(saved);eq(await h.panel.refresh(),true);eq(h.button('Acknowledge saved inquiry').hidden,false);eq(h.button('Cancel unsaved inquiry (owner only)').hidden,true);eq(h.calls.length,1);h.button('Acknowledge saved inquiry').onclick();await flush();eq(h.calls.length,3);eq(h.calls[1][0],id);eq(h.calls[1][1],'acknowledge');eq(h.calls[2],'inspect');eq(h.statuses.at(-1).blocked,false);eq(h.button('Acknowledge saved inquiry').hidden,true);
 h=fixture(prepared);await h.panel.refresh();eq(h.button('Acknowledge saved inquiry').hidden,true);h.button('Cancel unsaved inquiry (owner only)').onclick();eq(h.calls.length,1);h.button('Confirm cancellation of this unsaved inquiry').onclick();await flush();eq(h.calls[1][1],'cancel');eq(h.statuses.at(-1).blocked,false);
 h=fixture({...prepared,can_cancel:false});await h.panel.refresh();eq(h.button('Cancel unsaved inquiry (owner only)').hidden,true);h.button('Cancel unsaved inquiry (owner only)').onclick();eq(h.calls.length,1);
 h=fixture({blocked:true,state:'owner_recovery_required'});await h.panel.refresh();eq(h.button('Acknowledge saved inquiry').hidden,true);eq(h.button('Cancel unsaved inquiry (owner only)').hidden,true);
 h=fixture(saved);await h.panel.refresh();h.fail();eq(await h.panel.refresh(),false);eq(h.statuses.at(-1),null);eq(h.button('Acknowledge saved inquiry').hidden,true);
 h=fixture(saved);const pending=h.panel.refresh();h.lock();eq(await pending,false);eq(h.removed(),true);eq(h.statuses.length,0);
 const clean=P.normalize({...saved,customer_name:'hidden'});eq(Object.hasOwn(clean,'customer_name'),false);
 // Exercise the actual sibling recovery transport and checkout model together.
 const readiness={paid_enabled:false,inquiry_enabled:true,unit_cents:4500,shipping_cents:895,free_shipping_at_cents:10000,pickup_cents:0,verified_variants:[]};
 let server=clear,calls=[],reported=[],auth=true;
 const recovery=R.create({isAuthorized:()=>auth,status:async()=>server,prepare:async request=>{calls.push('prepare');server={...prepared,paid:false,reserved:false};return {request_id:request,state:'prepared',paid:false,reserved:false}},commit:async args=>{calls.push('commit');eq(Object.hasOwn(args,'p_address'),false);server={...saved,paid:false,reserved:false};return {request_id:args.p_request_id,recovery_state:'saved',status:'nonbinding_inquiry',inquiry_id:inquiry,paid:false,reserved:false,subtotal_cents:4500,shipping_cents:895,estimated_total_cents:5395}},resolve:async(request,action)=>{calls.push(action);server=clear;return {request_id:request,state:'acknowledged',paid:false,reserved:false}}});
 const a=I.durableAdapter({status:async()=>readiness,recovery,isAuthorized:()=>auth,onRecoveryRequired:identity=>reported.push(identity)});
 const ctrl=M.createController({isAuthorized:()=>auth,adapter:a,newId:()=>id,inquiryOnly:true});
 ctrl.prepare([{family:'hoodie',color:'red',size:'M',qty:1}],'shipping',{name:'Fixture',email:'fixture@example.invalid',phone:''},true);eq(await ctrl.checkQuote(),false);eq(ctrl.status().canPay,false);eq(await ctrl.submit('inquiry'),'inquiry_saved');eq(calls.join(','),'prepare,commit');eq(ctrl.recovery().request_id,id);eq(a.blockedLocally(),true);eq(recovery.blockedLocally(),true);a.requireRecovery(ctrl.recovery());eq(reported.length,1);eq(reported[0].request_id,id);eq((await recovery.inspect()).state,'saved');eq((await recovery.reconcile(id,'acknowledge')).state,'acknowledged');eq((await recovery.inspect()).blocked,false);eq(a.blockedLocally(),true); // discard old adapter only after reviewed register-wide recovery
 await rejects(()=>a.inquiry({}));eq(calls.join(','),'prepare,commit,acknowledge');
 return n;
}
suite(P,I,M,R).then(n=>console.log(n+' durable inquiry integration assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
