'use strict';
// Independent offline tests of inquiry recovery. No actual database or payment.
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../showroom-inquiry-recovery.js');
const request='11111111-aaaa-4aaa-8aaa-111111111111';
const inquiry='22222222-bbbb-4bbb-8bbb-222222222222';
const other='33333333-cccc-4ccc-8ccc-333333333333';
const unpaid={paid:false,reserved:false};
const saved={blocked:true,state:'saved',request_id:request,inquiry_id:inquiry,can_cancel:false,...unpaid};
function fixture(overrides={}){
 let status={blocked:false},prepareCalls=0,commitCalls=0,resolveCalls=0,authorized=true;
 const transport=create({isAuthorized:()=>authorized,status:async()=>status,
  prepare:async id=>{prepareCalls++;return {request_id:id,state:'prepared',...unpaid}},
  commit:async args=>{commitCalls++;return {request_id:args.p_request_id,recovery_state:'saved',status:'nonbinding_inquiry',inquiry_id:inquiry,...unpaid}},
  resolve:async(id,action)=>{resolveCalls++;return {request_id:id,state:action==='acknowledge'?'acknowledged':'cancelled',...unpaid}},...overrides});
 return {transport,setStatus:v=>{status=v},authorize:v=>{authorized=v},calls:()=>({prepareCalls,commitCalls,resolveCalls})};
}
test('fresh client after restart respects saved inquiry and refuses new mutation',async()=>{
 const h=fixture();h.setStatus(saved);
 assert.equal((await h.transport.inspect()).request_id,request);
 await assert.rejects(h.transport.submit({p_request_id:other}));
 assert.deepEqual(h.calls(),{prepareCalls:0,commitCalls:0,resolveCalls:0});
 await assert.rejects(h.transport.reconcile(other,'acknowledge'));
 assert.equal(h.calls().resolveCalls,0);
});
test('other cashier receives coarse blocker, not inquiry identifiers',async()=>{
 const h=fixture();h.setStatus({blocked:true,state:'owner_recovery_required',request_id:request,inquiry_id:inquiry,customer_name:'fixture'});
 assert.deepEqual(await h.transport.inspect(),{blocked:true,state:'owner_recovery_required'});
 await assert.rejects(h.transport.submit({p_request_id:other}));
 assert.equal(h.calls().prepareCalls,0);
 await assert.rejects(h.transport.reconcile(request,'acknowledge'));
 assert.equal(h.calls().resolveCalls,0);
});
test('malformed or mismatched intent cannot reach inquiry commit',async()=>{
 for(const invalid of [{request_id:other,state:'prepared',...unpaid},{request_id:request,state:'saved',...unpaid},{request_id:request,state:'prepared',paid:true,reserved:false}]){
  const h=fixture({prepare:async()=>invalid});
  await assert.rejects(h.transport.submit({p_request_id:request}));
  assert.equal(h.calls().commitCalls,0);
  assert.equal(h.transport.blockedLocally(),true);
 }
});
test('locked during intent preparation: no commit and recovery remains required',async()=>{
 let release;
 const h=fixture({prepare:()=>new Promise(resolve=>{release=resolve})});
 const pending=h.transport.submit({p_request_id:request});
 for(let i=0;i<20&&!release;i++)await Promise.resolve();
 assert.equal(typeof release,'function');h.authorize(false);
 release({request_id:request,state:'prepared',...unpaid});
 await assert.rejects(pending);assert.equal(h.calls().commitCalls,0);
 assert.equal(h.transport.blockedLocally(),true);
});
test('contradictory paid or reserved recovery status is not accepted',async()=>{
 for(const invalid of [{...saved,paid:true},{...saved,reserved:true},{...saved,can_cancel:true},{...saved,inquiry_id:null}]){
  const h=fixture();h.setStatus(invalid);
  await assert.rejects(h.transport.inspect());
  await assert.rejects(h.transport.submit({p_request_id:other}));
  assert.equal(h.calls().prepareCalls,0);
 }
});
