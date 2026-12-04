'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const M=require('../showroom-navigation.js');
function harness(extra={}){
 let authorized=true,clear=true,estimateArgs,preorderArgs,disposed=0,notices=[],recovery=[];
 const host={hidden:true,replaceChildren(){this.cleared=true}};
 const defaultSave=async()=>({ok:true}),defaultRecovery=async()=>({state:'clear'}),defaultAck=async()=>true;
 const options={host,isAuthorized:()=>authorized,isCartClear:()=>clear,getEstimateSave:()=>defaultSave,getEstimateRecovery:()=>defaultRecovery,getEstimateAcknowledge:()=>defaultAck,getPreorderAdapter:()=>null,onNotice:n=>notices.push(n),onRecoveryRequired:id=>recovery.push(id),features:{estimate:true,invoice:true,preorder:true,paidPreorder:true},loadEstimate:async()=>({mountEstimateEditor(h,a){estimateArgs=a;return {destroy(){disposed++}}}}),loadPreorder:async()=>({mount(a){preorderArgs=a;return {dispose(){disposed++}}}}),...extra};
 const nav=M.create(options);
 return {nav,host,notices,recovery,lock:()=>{authorized=false;nav.close()},cart:()=>{clear=false},estimate:()=>estimateArgs,preorder:()=>preorderArgs,disposed:()=>disposed};
}
test('release defaults are off and a retail cart blocks showroom',async()=>{
 assert.deepEqual(M.release,{estimate:false,invoice:false,preorder:false,paidPreorder:false});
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

test('invoice view uses exact document kind and prevents invoice print/email or estimate substitution',async()=>{
 const save=async r=>({document_type:r.document_kind,invoice_number:'INV-FIXTURE',total_cents:r.estimate.total_cents});
 const h=harness({getEstimateSave:()=>save});assert.equal(await h.nav.open('invoice'),true);
 const a=h.estimate();assert.equal(a.documentKind,'Invoice');assert.equal(a.allowDraftInvoice,true);await a.loadRecovery();
 const req={request_id:'fixture',document_kind:'Invoice',estimate:{total_cents:4500},print:false,email:false};
 await assert.rejects(a.saveEstimate({...req,document_kind:'Estimate'}),/Document type/);
 await assert.rejects(a.saveEstimate({...req,email:true}),/Document type/);
 const result=await a.saveEstimate(req);assert.equal(result.document_type,'Invoice');
 await assert.rejects(a.acknowledgeEstimate({request_id:'wrong',invoice_number:'INV-FIXTURE'}),/Exact confirmed/);
 assert.equal(await a.acknowledgeEstimate({request_id:'fixture',invoice_number:'INV-FIXTURE'}),true);h.nav.close();assert.equal(h.nav.recoveryBlocked(),false);
});
test('missing recovery callbacks and offline recovery fail closed',async()=>{
 const absent=harness({getEstimateRecovery:()=>null});assert.equal(await absent.nav.open('invoice'),false);
 const offline=async()=>{throw Error('offline')};const h=harness({getEstimateRecovery:()=>offline});await h.nav.open('estimate');await assert.rejects(h.estimate().loadRecovery(),/offline/);h.nav.close();assert.equal(h.nav.recoveryBlocked(),true);
});
