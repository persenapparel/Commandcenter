'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../showroom-navigation.js');
const request={request_id:'fixture',estimate:{total_cents:4500}};
const answer={document_type:'Estimate',invoice_number:'E-1',total_cents:4500};
const identity={request_id:'fixture',invoice_number:'E-1'};
function setup(extra={}){
 let args,authorized=true,calls=0,acks=0;const ids=[];
 const host={hidden:true,replaceChildren(){}};
 const nav=create({host,isAuthorized:()=>authorized,isCartClear:()=>true,
 getEstimateSave:()=>async()=>{calls++;return answer},
 getEstimateRecovery:()=>async()=>({state:'clear'}),
 getEstimateAcknowledge:()=>async()=>{acks++;return true},
 getPreorderAdapter:()=>null,features:{estimate:true,preorder:true},
 onEstimateRecoveryRequired:id=>ids.push(id),
 loadEstimate:async()=>({mountEstimateEditor(h,a){args=a;return{destroy(){}}}}),...extra});
 return {nav,host,editor:()=>args,calls:()=>calls,acks:()=>acks,ids,lock(){authorized=false;nav.close()},unlock(){authorized=true}};
}
test('save cannot start until authoritative recovery check succeeds',async()=>{
 const h=setup();await h.nav.open('estimate');const e=h.editor();
 await assert.rejects(e.saveEstimate(request));assert.equal(h.calls(),0);
 assert.deepEqual(await e.loadRecovery(),{state:'clear'});
 assert.deepEqual(await e.saveEstimate(request),answer);assert.equal(h.calls(),1);
 await assert.rejects(e.saveEstimate(request));await assert.rejects(e.acknowledgeEstimate({...identity,invoice_number:'wrong'}));assert.equal(h.acks(),0);
 assert.equal(await e.acknowledgeEstimate(identity),true);e.onClose();assert.equal(h.nav.recoveryBlocked(),false);
});
test('unacknowledged confirmed result blocks other showroom actions after lock',async()=>{
 const h=setup();await h.nav.open('estimate');const e=h.editor();await e.loadRecovery();await e.saveEstimate(request);
 h.lock();h.unlock();assert.equal(h.nav.recoveryBlocked(),true);assert.deepEqual(h.ids,['fixture']);
 await assert.rejects(e.acknowledgeEstimate(identity));assert.equal(await h.nav.open('preorder'),false);
});
test('confirmed recovered estimate can be acknowledged without duplicate save',async()=>{
 const h=setup({getEstimateRecovery:()=>async()=>({state:'confirmed',...identity})});
 await h.nav.open('estimate');const e=h.editor();await e.loadRecovery();
 await assert.rejects(e.saveEstimate(request));assert.equal(h.calls(),0);
 assert.equal(await e.acknowledgeEstimate(identity),true);e.onClose();assert.equal(h.nav.recoveryBlocked(),false);
});
test('missing status adapter or malformed result cannot authorize a save',async()=>{
 for(const adapter of [null,async()=>({state:'unexpected'}),async()=>({state:'confirmed'})]){
  const h=setup({getEstimateRecovery:()=>adapter});await h.nav.open('estimate');
  await assert.rejects(h.editor().loadRecovery());await assert.rejects(h.editor().saveEstimate(request));assert.equal(h.calls(),0);
 }
});
test('acknowledgement result received after lock cannot clear recovery latch',async()=>{
 let resolve;const h=setup({getEstimateAcknowledge:()=>()=>new Promise(r=>{resolve=r})});
 await h.nav.open('estimate');const e=h.editor();await e.loadRecovery();await e.saveEstimate(request);
 const p=e.acknowledgeEstimate(identity);h.lock();h.unlock();resolve(true);
 await assert.rejects(p);assert.equal(h.nav.recoveryBlocked(),true);
});
test('owner reconciliation status cannot authorize new save',async()=>{
 const h=setup({getEstimateRecovery:()=>async()=>({state:'owner_required'})});await h.nav.open('estimate');
 await h.editor().loadRecovery();await assert.rejects(h.editor().saveEstimate(request));h.nav.close();
 assert.equal(h.nav.recoveryBlocked(),true);assert.equal(h.calls(),0);
});
