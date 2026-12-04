'use strict';
// Run after integrate-showroom-checkout.cjs --apply in the reviewed integration worktree only.
const B=require('../staging-handoff-bridge.cjs'),I=require('../preorder-inquiry-contract.js'),M=require('../preorder-checkout-model.js');
async function suite(B,I,M){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('Expected '+b+' got '+a);n++};
 const rejects=async fn=>{let bad=false;try{await fn()}catch{bad=true}eq(bad,true)};
 const throws=fn=>{let bad=false;try{fn()}catch{bad=true}eq(bad,true)};
 const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const register=id(1),shift=id(2),requestId=id(3),inquiryId=id(4),checkout=id(5),sale=id(6),event=id(7),secret='a'.repeat(64),cap='b'.repeat(64);
 const status={paid_enabled:false,inquiry_enabled:true,unit_cents:4500,shipping_cents:895,free_shipping_at_cents:10000,pickup_cents:0,verified_variants:[]};
 const line={family:'hoodie',color:'red',size:'M',qty:2},customer={name:'Fixture',email:'fixture@example.invalid',phone:''};
 const req={request_id:requestId,items:[line],customer,fulfillment:'shipping',payment_policy:'full_upfront',delayed_fulfillment_ack:true};
 const response={inquiry_id:inquiryId,status:'nonbinding_inquiry',paid:false,reserved:false,subtotal_cents:9000,shipping_cents:895,estimated_total_cents:9895};
 function fixture(showroomMockEnabled=true){
  const calls=[],vis=[];let resolveInquiry,resolveEstimate,deferInquiry=false,deferEstimate=false;
  const client={rpc:async(name,args)=>{
   calls.push([name,args]);switch(name){
    case 'pos_staff_start_shift':return {data:{ok:true,shift_id:shift,shift_secret:secret,first_name:'Test',role:'cashier',expires_at:'2099-01-01T00:00:00Z'}};
    case 'pos_staff_resume_shift':return {data:{ok:args.p_badge==='correct-badge',first_name:'Test'}};
    case 'pos_showroom_preorder_status':return {data:status};
    case 'pos_showroom_submit_inquiry':return deferInquiry?await new Promise(resolve=>{resolveInquiry=resolve}):{data:response};
    case 'pos_staff_begin_checkout':return {data:checkout};
    case 'pos_handoff_claim':return {data:{ok:true,checkoutId:checkout,phase:'claimed'}};
    case 'pos_handoff_issue_guest':return {data:{checkoutId:checkout,capability:cap}};
    case 'pos_handoff_status':return {data:{ok:true,checkoutId:checkout,status:'contact_received'}};
    case 'pos_handoff_resume':return {data:{verified:args.p_badge==='correct-badge',checkoutId:checkout}};
    case 'pos_staff_complete_cash':return {data:sale};
    case 'pos_staff_finish_order':case 'pos_handoff_revoke':return {data:true};
    case 'pos_handoff_verify_paid':return {data:{checkoutId:checkout,completed:true}};
    default:throw Error('Unexpected RPC '+name);
   }
  },invokeEstimate:args=>{calls.push(['estimate',args]);return deferEstimate?new Promise(resolve=>{resolveEstimate=resolve}):Promise.resolve({data:{document_type:'Estimate',invoice_number:'FIXTURE',total_cents:100}})}};
  const bridge=B.createStagingHandoffBridge({client,showroomMockEnabled,getRegisterId:()=>register,getStaffCheckoutRequest:()=>({registerId:register,items:[{stock_id:id(8),qty:1,unit_cents:1000}],eventId:event}),lockAndVerifyCashier:async()=>{vis.push('lock');return true},openGuest:async p=>{vis.push('guest');eq(p.checkoutId,checkout);eq(p.capability,cap);eq(Object.hasOwn(p,'shiftSecret'),false)},restoreCashier:async()=>{vis.push('resume')},unlockRegisterForNextSale:async()=>true,finishAuthoritativeSale:async()=>{vis.push('finish')},clearGuest:async()=>{vis.push('clear')},showHome:async()=>{vis.push('home')}});
  return {bridge,calls,vis,start:()=>bridge.startShift({badge:'correct-badge',pin:'123456'}),holdInquiry(){deferInquiry=true},releaseInquiry(){resolveInquiry({data:response})},holdEstimate(){deferEstimate=true},releaseEstimate(){resolveEstimate({data:{document_type:'Estimate'}})}};
 }
 eq(I.statusAllowed(status),true);for(const patch of [{paid_enabled:true},{inquiry_enabled:false},{unit_cents:4000},{free_shipping_at_cents:8500}])eq(I.statusAllowed({...status,...patch}),false);
 const args=I.requestArgs({...req,customer:{...customer,shipping:{address1:'fixture address'}}});eq(Object.keys(args).sort().join(','),'p_email,p_fulfillment,p_items,p_name,p_phone,p_request_id');eq(I.resultOf(response,req).payment_status,'not_paid');throws(()=>I.resultOf({...response,paid:true},req));throws(()=>I.resultOf({...response,estimated_total_cents:9000},req));throws(()=>I.requestArgs({...req,items:[{...line,qty:39}]}));
 let disabled=fixture(false);await disabled.start();await rejects(()=>disabled.bridge.submitPreorderInquiry(args,event));eq(disabled.calls.some(x=>x[0]==='pos_showroom_submit_inquiry'),false);eq(disabled.bridge.showroomBusy(),false);
 let h=fixture(),b=h.bridge;await rejects(()=>b.preorderStatus(event));await rejects(()=>b.submitPreorderInquiry(args,event));eq(h.calls.length,0);await h.start();eq(JSON.stringify(b.state()).includes(secret),false);
 const isAuthorized=()=>!b.state().locked&&b.state().checkout.phase==='cashier';
 const adapter=I.adapter({status:()=>b.preorderStatus(event),submit:a=>b.submitPreorderInquiry({...a,p_shift_secret:'forged'},event),isAuthorized});
 const ctrl=M.createController({adapter,isAuthorized,newId:()=>requestId,inquiryOnly:true});
 ctrl.prepare([line],'shipping',customer,true);eq(await ctrl.checkQuote(),false);eq(ctrl.status().canPay,false);eq(ctrl.status().canInquire,true);await rejects(()=>ctrl.submit('handoff'));eq(await ctrl.submit('inquiry'),'inquiry_saved');
 const inquiry=h.calls.find(x=>x[0]==='pos_showroom_submit_inquiry')[1];eq(inquiry.p_shift_secret,secret);eq(inquiry.p_shift_id,shift);eq(inquiry.p_register,register);eq(inquiry.p_event,event);eq(Object.hasOwn(inquiry,'p_address'),false);eq(h.calls.some(x=>/begin_checkout|complete_cash|finish_order/.test(x[0])),false);
 // The exact legacy retail workflow remains available after a verified inquiry.
 await b.handToCustomer();eq(b.state().checkout.phase,'guest');await b.confirmCustomerCompleted();b.requireBadge();await rejects(()=>b.resumeWithBadge('incorrect-badge'));await b.resumeWithBadge('correct-badge');eq(b.state().checkout.phase,'payment');eq((await b.recordCash({checkoutId:checkout,payment:{tenderCents:1000}})).saleId,sale);await b.finishSale({});eq(b.state().locked,true);eq(b.state().checkout.phase,'home');await rejects(()=>b.preorderStatus(event));await b.unlockNextSale('correct-badge');eq(b.state().locked,false);eq(b.state().checkout.phase,'cashier');eq(h.vis.join(','),'lock,guest,resume,finish,clear,home');
 h=fixture();b=h.bridge;await h.start();h.holdInquiry();const p=b.submitPreorderInquiry(args,event);eq(b.showroomBusy(),true);await rejects(()=>b.submitPreorderInquiry(args,event));await rejects(()=>b.handToCustomer());eq(b.lockForIdle(),true);await b.unlockIdle('correct-badge');h.releaseInquiry();await rejects(()=>p);eq(b.inquiryRecovery().request_id,requestId);eq(b.showroomBusy(),true);await rejects(()=>b.handToCustomer());await rejects(()=>b.preorderStatus(event));
 h=fixture();b=h.bridge;await h.start();h.holdEstimate();const estimate={request_id:id(9),print:false,owner_badge:'mock-owner-badge',owner_pin:'mock-pin',estimate:{customer_name:'Fixture'}};const pending=b.saveEstimate(estimate);await rejects(()=>b.preorderStatus(event));await rejects(()=>b.handToCustomer());eq(b.lockForIdle(),true);await b.unlockIdle('correct-badge');h.releaseEstimate();await rejects(()=>pending);eq(b.showroomBusy(),true);await rejects(()=>b.handToCustomer());eq(h.calls.find(x=>x[0]==='estimate')[1].owner_pin,'mock-pin');
 return n;
}
suite(B,I,M).then(n=>console.log(n+' combined showroom transport assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
