'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../showroom-navigation.js');
function harness(extra={}){
 let authorized=true,clear=true,estimateArgs,preorderArgs,disposed=0,notices=[],recovery=[];
 const host={hidden:true,replaceChildren(){this.cleared=true}};
 const recover=async()=>({state:'clear'}),ack=async()=>true;
 const options={host,isAuthorized:()=>authorized,isCartClear:()=>clear,getEstimateSave:()=>async()=>({ok:true}),getEstimateRecovery:()=>recover,getEstimateAcknowledge:()=>ack,getPreorderAdapter:()=>null,onNotice:n=>notices.push(n),onRecoveryRequired:id=>recovery.push(id),features:{estimate:true,preorder:true,paidPreorder:true},loadEstimate:async()=>({mountEstimateEditor(h,a){estimateArgs=a;return {destroy(){disposed++}}}}),loadPreorder:async()=>({mount(a){preorderArgs=a;return {dispose(){disposed++}}}}),...extra};
 const nav=M.create(options);
 return {nav,host,notices,recovery,lock:()=>{authorized=false;nav.close()},cart:()=>{clear=false},estimate:()=>estimateArgs,preorder:()=>preorderArgs,disposed:()=>disposed};
}
test('release defaults are off and a retail cart blocks showroom',async()=>{
 assert.deepEqual(M.release,{estimate:false,preorder:false,paidPreorder:false});
 const h=harness();h.cart();assert.equal(await h.nav.open('estimate'),false);assert.equal(await h.nav.open('preorder'),false);
});
test('actual estimate contract clears on lock and rejects late save result',async()=>{
 let resolve;const save=()=>new Promise(r=>{resolve=r});const h=harness({getEstimateSave:()=>save});
 assert.equal(await h.nav.open('estimate'),true);await h.estimate().loadRecovery();const p=h.estimate().saveEstimate({request_id:'fixture'});h.lock();resolve({ok:true});
 await assert.rejects(p,/unverified after lock/);assert.equal(h.disposed(),1);assert.equal(h.host.hidden,true);assert.equal(h.nav.estimateInterrupted(),true);
});
test('late module load cannot remount after lock',async()=>{
 let resolve;const h=harness({loadEstimate:()=>new Promise(r=>{resolve=r})});const p=h.nav.open('estimate');h.lock();resolve({mountEstimateEditor(){throw Error('must not mount')}});assert.equal(await p,false);assert.equal(h.host.hidden,true);
});
test('preview has no submission; actual inquiry-only adapter never exposes handoff',async()=>{
 let h=harness();assert.equal(await h.nav.open('preorder'),true);assert.deepEqual(h.preorder().adapter,{});h.nav.close();
 let sent=0;const a={inquiryOnly:true,inquiry:async()=>++sent,requireRecovery:()=>{},handoff:()=>{throw Error('never')}};
 h=harness({getPreorderAdapter:()=>a});assert.equal(await h.nav.open('preorder'),true);const v=h.preorder();assert.equal(v.adapter.inquiryOnly,true);assert.equal(v.adapter.handoff,undefined);assert.equal(await v.adapter.inquiry({}),1);h.lock();assert.throws(()=>v.adapter.inquiry({}),/Verified preorder/);assert.equal(sent,1);
});
test('uncertain inquiry blocks future showroom activity even after closure',async()=>{
 let persisted;const a={inquiryOnly:true,inquiry:async()=>{},requireRecovery:id=>{persisted=id}};const h=harness({getPreorderAdapter:()=>a});await h.nav.open('preorder');const v=h.preorder();h.lock();v.onRecoveryRequired('opaque-id');assert.equal(persisted,'opaque-id');assert.equal(h.nav.recoveryBlocked(),true);assert.equal(await h.nav.open('estimate'),false);
});
test('throwing disposer still removes private view',async()=>{
 const h=harness({loadEstimate:async()=>({mountEstimateEditor(){return {destroy(){throw Error('fixture')}}}})});await h.nav.open('estimate');h.lock();assert.equal(h.host.hidden,true);assert.equal(h.host.cleared,true);
});
