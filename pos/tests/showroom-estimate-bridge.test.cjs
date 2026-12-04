'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createStagingHandoffBridge}=require('../staging-handoff-bridge.cjs');
test('estimate uses private original shift, rejects lock and duplicate in-flight actions',async()=>{
 const REGISTER='00000000-0000-4000-8000-000000000001',SHIFT='00000000-0000-4000-8000-000000000002',SECRET='a'.repeat(64),REQUEST='00000000-0000-4000-8000-000000000003';
 let calls=[],nextResolve;const request={request_id:REQUEST,print:false,estimate:{customer_name:'Test Customer'}};
 const client={rpc:async(name,args)=>{calls.push([name,args]);if(name==='pos_staff_start_shift')return {data:{ok:true,shift_id:SHIFT,shift_secret:SECRET,first_name:'Test',role:'cashier',expires_at:'2099-01-01T00:00:00Z'}};if(name==='pos_staff_resume_shift')return {data:{ok:args.p_badge==='correct-badge',first_name:'Test',role:'cashier'}};throw Error('Unexpected RPC')},invokeEstimate:args=>{calls.push(['estimate',args]);return new Promise(resolve=>{nextResolve=resolve})}};
 const bridge=createStagingHandoffBridge({client,getRegisterId:async()=>REGISTER,getStaffCheckoutRequest:async()=>{throw Error('not used')},lockAndVerifyCashier:async()=>false,openGuest:async()=>{},restoreCashier:async()=>{},unlockRegisterForNextSale:async()=>true,finishAuthoritativeSale:async()=>{},clearGuest:async()=>{},showHome:async()=>{}});
 await assert.rejects(bridge.saveEstimate(request));assert.equal(calls.length,0);
 const employee=await bridge.startShift({badge:'correct-badge',pin:'123456'});assert.ok(!JSON.stringify(employee).includes(SECRET));assert.ok(!JSON.stringify(bridge.state()).includes(SECRET));
 const p=bridge.saveEstimate({...request,shift_id:'forged',shift_secret:'forged',register_id:'forged'});assert.equal(calls[1][0],'estimate');assert.equal(calls[1][1].shift_id,SHIFT);assert.equal(calls[1][1].shift_secret,SECRET);assert.equal(calls[1][1].register_id,REGISTER);await assert.rejects(bridge.saveEstimate(request));nextResolve({data:{document_type:'Estimate',invoice_number:'EST-POS-MOCK',total_cents:1}});assert.equal((await p).document_type,'Estimate');
 assert.equal(bridge.lockForIdle(),true);await assert.rejects(bridge.saveEstimate(request));await bridge.unlockIdle('correct-badge');const pending=bridge.saveEstimate(request);assert.equal(bridge.lockForIdle(),true);nextResolve({data:{document_type:'Estimate'}});await assert.rejects(pending);assert.equal(calls.filter(x=>x[0]==='estimate').length,2);assert.ok(!calls.some(x=>/sale|cash|checkout|drawer/.test(x[0])));
});
