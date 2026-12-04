'use strict';
const assert=require('node:assert/strict');
const {create:createNavigation}=require('../integration/backend-navigation-reference.js');
const {create:createInquiry}=require('../showroom-inquiry-adapter.js');
async function run({assert,createNavigation,createInquiry,model}){
 let n=0;
 const equal=(a,b)=>{assert.equal(a,b);n++};
 const rejects=async(fn)=>{await assert.rejects(fn);n++};
 const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
 const status={paid_enabled:false,inquiry_enabled:true,unit_cents:4500,shipping_cents:895,free_shipping_at_cents:10000,pickup_cents:0,planning_totals:{hoodie:38,crewneck:50},verified_variants:[]};
 const id='11111111-aaaa-4aaa-8aaa-111111111111',iid='22222222-bbbb-4bbb-8bbb-222222222222';
 const request={request_id:id,items:[{family:'hoodie',color:'red',size:'M',qty:2}],fulfillment:'shipping',customer:{name:'Fixture Customer',email:'fixture@example.invalid',phone:'',shipping:{address1:'Fixture only'}},delayed_fulfillment_ack:true,payment_policy:'full_upfront'};
 let auth=true,calls=[],s=status,reply={inquiry_id:iid,status:'nonbinding_inquiry',paid:false,reserved:false,subtotal_cents:9000,shipping_cents:895,estimated_total_cents:9895};
 const adapter=createInquiry({isAuthorized:()=>auth,status:async()=>s,submit:async args=>{calls.push(args);return reply}});
 equal(adapter.handoff,undefined);
 const quote=await adapter.quote(request);equal(quote.payment_enabled,false);equal(quote.incoming_verified,false);
 if(model){equal(model.paymentGate(quote,request),false);const c=model.createController({isAuthorized:()=>auth,adapter,newId:()=>id});c.prepare(request.items,'pickup',request.customer,true);equal(await c.checkQuote(),false);equal(c.status().canPay,false);equal(c.status().canInquire,true)}
 const response=await adapter.inquiry(request);equal(response.request_id,id);equal(response.inquiry_id,iid);equal(response.payment_status,'not_paid');equal(response.fulfillment_status,'not_reserved');
 equal(Object.keys(calls[0]).sort().join(','),'p_email,p_fulfillment,p_items,p_name,p_phone,p_request_id');
 equal(calls[0].p_items[0].qty,2);equal(calls[0].p_email,'fixture@example.invalid');
 for(const altered of [{...status,paid_enabled:true},{...status,unit_cents:4499},{...status,verified_variants:[{}]},{...status,planning_totals:{hoodie:50,crewneck:50}}]){s=altered;await rejects(()=>adapter.quote(request));await rejects(()=>adapter.inquiry(request))}
 s=status;for(const bad of [{...reply,paid:true},{...reply,reserved:true},{...reply,estimated_total_cents:9894},{...reply,inquiry_id:'invalid'}]){reply=bad;await rejects(()=>adapter.inquiry(request))}
 await rejects(()=>adapter.inquiry({...request,items:[{...request.items[0],qty:39}]}));
 await rejects(()=>adapter.inquiry({...request,items:[{...request.items[0],family:'longsleeve'}]}));
 auth=false;await rejects(()=>adapter.quote(request));await rejects(()=>adapter.inquiry(request));auth=true;
 const wait=deferred(),late=createInquiry({isAuthorized:()=>auth,status:()=>wait.promise});const q=late.quote(request);auth=false;wait.resolve(status);await rejects(()=>q);auth=true;
 const h=()=>{const host={hidden:true,replaceChildren(){this.cleared=true}},menu={hidden:false},surface={hidden:true};let allowed=true,blocked=false,disposed=0,exits=0,reports=[],mounted=[],save=deferred(),load=null;
 const nav=createNavigation({host,menu,surface,canUseRegister:()=>allowed,hasBlocker:()=>blocked,
 mountPreorder:opts=>{mounted.push(opts);return {dispose(){disposed++}}},
 loadEstimate:()=>load||Promise.resolve({mountEstimateEditor:(host,opts)=>{mounted.push(opts);return {destroy(){disposed++}}}}),
 makeInquiryAdapter:()=>({quote:()=>Promise.resolve(quote),handoff:()=>{throw Error('must never be available')}}),
 saveEstimate:()=>save.promise,onExit:()=>exits++,report:m=>reports.push(m)});
 return {nav,host,menu,surface,mounted,save,allowed:v=>allowed=v,blocked:v=>blocked=v,load:v=>load=v,disposed:()=>disposed,exits:()=>exits,reports};};
 let a=h();a.allowed(false);equal(await a.nav.open('estimate'),false);equal(a.mounted.length,0);a.allowed(true);a.blocked(true);equal(await a.nav.open('preorder'),false);a.blocked(false);
 equal(await a.nav.open('preorder'),true);equal(a.menu.hidden,true);equal(a.surface.hidden,false);equal(a.mounted[0].adapter.handoff,undefined);equal(await a.nav.open('estimate'),false);
 a.allowed(false);a.nav.clear();equal(a.disposed(),1);equal(a.host.hidden,true);equal(a.menu.hidden,false);equal(a.surface.hidden,true);equal(a.mounted[0].isAuthorized(),false);await rejects(async()=>a.mounted[0].adapter.quote(request));a.mounted[0].onExit();equal(a.exits(),0);
 a=h();const loading=deferred();a.load(loading.promise);const open=a.nav.open('estimate');a.nav.clear();loading.resolve({mountEstimateEditor(){throw Error('Late import must not mount')}});equal(await open,false);equal(a.mounted.length,0);
 a=h();equal(await a.nav.open('estimate'),true);const old=a.mounted[0];const saving=old.saveEstimate({request_id:id});a.nav.clear();a.save.resolve({document_type:'Estimate'});await rejects(()=>saving);equal(old.canUseRegister(),false);equal(a.disposed(),1);equal(a.exits(),0);
 equal(await a.nav.open('estimate'),true);old.onClose();equal(a.nav.active(),true);a.mounted[1].onClose();equal(a.exits(),1);equal(a.nav.active(),false);
 return n;
}
module.exports={run};
if(require.main===module)run({assert,createNavigation,createInquiry,model:require('../preorder-checkout-model.js')}).then(n=>console.log(n+' showroom navigation assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
