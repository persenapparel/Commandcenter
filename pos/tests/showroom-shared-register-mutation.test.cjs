'use strict';
// Offline integration regression: run against the merged estimate/retail bridge.
// Never calls actual RPCs, hardware, or writes a database.
const test=require('node:test'),assert=require('node:assert/strict');
const {createStagingHandoffBridge}=require('../staging-handoff-bridge.cjs');
test('in-flight estimate prevents a second register mutation while preserving badge lock',async()=>{
 const register='00000000-0000-4000-8000-000000000001';
 const shift='00000000-0000-4000-8000-000000000002';
 let resolveSave,retailStarts=0,estimateCalls=0;
 const client={
  rpc:async(name,args)=>{
   if(name==='pos_staff_start_shift')return {data:{ok:true,shift_id:shift,shift_secret:'a'.repeat(64),first_name:'QA',role:'cashier',expires_at:'2099-01-01T00:00:00Z'}};
   if(name==='pos_staff_resume_shift')return {data:{ok:args.p_badge==='qa-original-badge',first_name:'QA',role:'cashier'}};
   throw Error('Unexpected fixture RPC '+name);
  },
  invokeEstimate:()=>{estimateCalls++;return new Promise(resolve=>{resolveSave=resolve})}
 };
 const bridge=createStagingHandoffBridge({
  client,getRegisterId:async()=>register,
  getStaffCheckoutRequest:async()=>{retailStarts++;throw Error('Retail attempted during estimate');},
  lockAndVerifyCashier:async()=>true,openGuest:async()=>{},restoreCashier:async()=>{},
  unlockRegisterForNextSale:async()=>true,finishAuthoritativeSale:async()=>{},
  clearGuest:async()=>{},showHome:async()=>{}
 });
 await bridge.startShift({badge:'qa-original-badge',pin:'123456'});
 const pending=bridge.saveEstimate({request_id:'00000000-0000-4000-8000-000000000003',
  print:false,owner_badge:'qa-owner-badge',owner_pin:'qa-fixture-pin',estimate:{customer_name:'Fixture'}});
 try{
  assert.equal(estimateCalls,1);
  await assert.rejects(bridge.handToCustomer());
  assert.equal(retailStarts,0,'Retail cart preparation must not start during an estimate mutation');
  assert.equal(bridge.lockForIdle(),true,'Pending estimate must not inhibit security lock');
 }finally{
  resolveSave?.({data:{document_type:'Estimate',invoice_number:'EST-QA'}});
  await pending.catch(()=>{});
 }
});

test('estimate response from before idle lock stays unverified after badge unlock',async()=>{
 const register='00000000-0000-4000-8000-000000000011';
 const shift='00000000-0000-4000-8000-000000000012';
 let complete;
 const client={
  rpc:async(name,args)=>{
   if(name==='pos_staff_start_shift')return {data:{ok:true,shift_id:shift,shift_secret:'b'.repeat(64),first_name:'QA',role:'cashier',expires_at:'2099-01-01T00:00:00Z'}};
   if(name==='pos_staff_resume_shift')return {data:{ok:args.p_badge==='qa-original-badge',first_name:'QA',role:'cashier'}};
   throw Error('Unexpected fixture RPC '+name);
  },
  invokeEstimate:()=>new Promise(resolve=>{complete=resolve})
 };
 const bridge=createStagingHandoffBridge({
  client,getRegisterId:async()=>register,getStaffCheckoutRequest:async()=>{throw Error('Not used')},
  lockAndVerifyCashier:async()=>true,openGuest:async()=>{},restoreCashier:async()=>{},
  unlockRegisterForNextSale:async()=>true,finishAuthoritativeSale:async()=>{},
  clearGuest:async()=>{},showHome:async()=>{}
 });
 await bridge.startShift({badge:'qa-original-badge',pin:'123456'});
 const pending=bridge.saveEstimate({request_id:'00000000-0000-4000-8000-000000000013',
  print:false,owner_badge:'qa-owner-badge',owner_pin:'qa-fixture-pin',estimate:{customer_name:'Fixture'}});
 try{
  assert.equal(bridge.lockForIdle(),true);
  await bridge.unlockIdle('qa-original-badge');
  assert.equal(bridge.state().locked,false);
  complete({data:{document_type:'Estimate',invoice_number:'EST-QA',total_cents:1}});
  await assert.rejects(pending,/lock|unverified/i,'A response from the pre-lock operation cannot authorize the new unlocked state');
 }finally{
  complete?.({data:{document_type:'Estimate',invoice_number:'EST-QA'}});
  await pending.catch(()=>{});
 }
});
