'use strict';
// Isolated navigation lifecycle regression. No browser network, RPC or storage.
const test=require('node:test'),assert=require('node:assert/strict');
const {create,release}=require('../showroom-navigation.js');
function harness(overrides={}){
 let authorized=true,clear=true,mounts=0,disposed=0,opts,resolveLoad,resolveSave,rejectSave;
 const host={hidden:true,replaceChildren(){}},notices=[];
 const save=()=>new Promise((resolve,reject)=>{resolveSave=resolve;rejectSave=reject});
 const a={host,isAuthorized:()=>authorized,isCartClear:()=>clear,getEstimateSave:()=>save,
  getPreorderAdapter:()=>null,onNotice:m=>notices.push(m),
  loadEstimate:()=>new Promise(resolve=>{resolveLoad=resolve}),
  features:{estimate:true,preorder:true,paidPreorder:false},...overrides};
 const nav=create(a);
 return {nav,host,notices,authorize:v=>{authorized=v},cartClear:v=>{clear=v},
  finishLoad:()=>resolveLoad({mountEstimateEditor(h,o){mounts++;opts=o;return {destroy(){disposed++}}}}),
  save:()=>opts.saveEstimate({request_id:'fixture',estimate:{},owner_badge:'fixture',owner_pin:'fixture'}),
  closeEditor:()=>opts.onClose(),resolveSave:v=>resolveSave(v),rejectSave:()=>rejectSave(Error('Mock uncertain response')),
  counts:()=>({mounts,disposed})};
}
test('showroom release switches default off',()=>{
 assert.equal(release.estimate,false);assert.equal(release.preorder,false);assert.equal(release.paidPreorder,false);
 const h=harness({features:release});assert.equal(h.nav.available('estimate'),false);assert.equal(h.nav.available('preorder'),false);
});
test('cart and verified employee session gate showroom entry',async()=>{
 const h=harness();h.cartClear(false);assert.equal(await h.nav.open('estimate'),false);
 h.cartClear(true);h.authorize(false);assert.equal(await h.nav.open('estimate'),false);assert.equal(h.counts().mounts,0);
});
test('lock during dynamic import does not resurrect a stale estimate view',async()=>{
 const h=harness();const p=h.nav.open('estimate');h.authorize(false);h.nav.close();h.authorize(true);
 h.finishLoad();assert.equal(await p,false);assert.equal(h.counts().mounts,0);assert.equal(h.host.hidden,true);
});
test('lock during estimate mutation destroys UI and blocks a fresh estimate after badge resume',async()=>{
 const h=harness();const open=h.nav.open('estimate');h.finishLoad();assert.equal(await open,true);
 const save=h.save();h.authorize(false);h.nav.close();h.authorize(true);h.resolveSave({document_type:'Estimate'});
 await assert.rejects(save);assert.equal(h.counts().disposed,1);assert.equal(h.nav.available('estimate'),false);
});
test('uncertain estimate response followed by close cannot silently permit another estimate',async()=>{
 const h=harness();const open=h.nav.open('estimate');h.finishLoad();assert.equal(await open,true);
 const save=h.save();h.rejectSave();await assert.rejects(save);h.closeEditor();
 assert.equal(h.nav.available('estimate'),false,'Uncertain save must retain recovery blocker after close');
});
