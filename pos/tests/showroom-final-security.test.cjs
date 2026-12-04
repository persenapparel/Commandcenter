'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../showroom-navigation.js');
const policy=require('../showroom-policy.js');
const request={request_id:'fixture',estimate:{total_cents:4500},owner_pin:'synthetic'};
const answer={document_type:'Estimate',invoice_number:'E-1',total_cents:4500};
function harness(){
 let args,resolve,reject,called=0,authorized=true;const ids=[];
 const save=()=>{called++;return new Promise((r,j)=>{resolve=r;reject=j})};
 const host={hidden:true,replaceChildren(){}};
 const nav=create({host,isAuthorized:()=>authorized,isCartClear:()=>true,
  getEstimateSave:()=>save,getEstimateRecovery:()=>async()=>({state:'clear'}),getEstimateAcknowledge:()=>async()=>true,getPreorderAdapter:()=>null,
  onEstimateRecoveryRequired:id=>ids.push(id),features:{estimate:true,preorder:true},
  loadEstimate:async()=>({mountEstimateEditor(h,a){args=a;return{destroy(){}}}})});
 return {nav,host,editor:()=>args,resolve:v=>resolve(v),reject:()=>reject(Error('uncertain')),
  called:()=>called,ids,lock(){authorized=false;nav.close()},unlock(){authorized=true}};
}
test('uncertain rejection and close block all showroom entry, report only request identity',async()=>{
 const h=harness();assert.equal(await h.nav.open('estimate'),true);
 await h.editor().loadRecovery();const p=h.editor().saveEstimate(request);h.reject();await assert.rejects(p);
 await assert.rejects(h.editor().saveEstimate({...request,request_id:'different'}));
 assert.equal(h.called(),1);h.editor().onClose();
 assert.equal(h.nav.estimateInterrupted(),true);assert.equal(h.nav.recoveryBlocked(),true);
 assert.equal(h.nav.available('estimate'),false);assert.equal(h.nav.available('preorder'),false);
 assert.deepEqual(h.ids,['fixture']);assert.equal(h.host.hidden,true);
});
test('confirmed retry requires explicit acknowledgement to clear uncertainty',async()=>{
 const h=harness();await h.nav.open('estimate');
 await h.editor().loadRecovery();let p=h.editor().saveEstimate(request);h.reject();await assert.rejects(p);
 p=h.editor().saveEstimate(request);h.resolve(answer);assert.deepEqual(await p,answer);
 assert.equal(await h.editor().acknowledgeEstimate({request_id:'fixture',invoice_number:'E-1'}),true);
 h.editor().onClose();assert.equal(h.nav.recoveryBlocked(),false);assert.equal(h.nav.available('estimate'),true);
});
test('malformed or mismatched result is not accepted as confirmed',async()=>{
 for(const result of [null,{...answer,total_cents:1},{...answer,invoice_number:''},{...answer,document_type:'Invoice'}]){
  const h=harness();await h.nav.open('estimate');await h.editor().loadRecovery();const p=h.editor().saveEstimate(request);h.resolve(result);
  await assert.rejects(p,/not confirmed/);h.nav.close();assert.equal(h.nav.recoveryBlocked(),true);
 }
});
test('lock and re-unlock cannot resurrect result or bypass recovery',async()=>{
 const h=harness();await h.nav.open('estimate');await h.editor().loadRecovery();const p=h.editor().saveEstimate(request);
 h.lock();h.unlock();h.resolve(answer);await assert.rejects(p,/unverified after lock/);
 assert.equal(h.nav.available('estimate'),false);assert.equal(h.nav.available('preorder'),false);
 assert.deepEqual(h.ids,['fixture']);assert.equal(h.host.hidden,true);
});
test('duplicate allocation identifiers rejected before any filtering',()=>{
 const v={id:'hood',family:'hoodie',color:'Red',size:'M',remaining:3,verified:true};
 const line={variant_id:'hood',qty:1};const u={...v,verified:false};
 for(const pair of [[v,u],[u,v],[u,u],[{...v,family:'longsleeve'},v],[{...v,id:' hood '},v]]){
  assert.throws(()=>policy.preorderPreview([line],pair,'pickup'),/Duplicate allocation/);
 }
 assert.equal(policy.preorderPreview([line],[v],'shipping').total_cents,5395);
});
