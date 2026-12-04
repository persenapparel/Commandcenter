'use strict';
const assert=require('node:assert/strict');
const {create}=require('../showroom-inquiry-recovery.js');
async function run({assert,create}){
 let n=0;const eq=(a,b)=>{assert.equal(a,b);n++};const reject=async f=>{await assert.rejects(f);n++};
 const id='11111111-aaaa-4aaa-8aaa-111111111111',iid='22222222-bbbb-4bbb-8bbb-222222222222';
 const args={p_request_id:id,p_items:[]};const unpaid={paid:false,reserved:false};
 let auth=true,state='none',writes=0,loseCommit=false,loseResolve=false,corrupt=false,owner=true;
 const transport=create({isAuthorized:()=>auth,
 status:async()=>state==='none'||state==='acknowledged'||state==='cancelled'?{blocked:false}:{blocked:true,state,request_id:id,inquiry_id:state==='saved'?iid:null,can_cancel:state==='prepared'&&owner,...unpaid},
 prepare:async req=>{state='prepared';return {request_id:req,state,...unpaid}},
 commit:async a=>{writes++;state='saved';if(loseCommit)throw Error('network');return {request_id:a.p_request_id,recovery_state:'saved',status:'nonbinding_inquiry',inquiry_id:iid,...unpaid,paid:corrupt}},
 resolve:async(req,action)=>{state=action==='acknowledge'?'acknowledged':'cancelled';if(loseResolve)throw Error('network');return {request_id:req,state,...unpaid}}});
 eq((await transport.inspect()).blocked,false);eq((await transport.submit(args)).inquiry_id,iid);eq(transport.blockedLocally(),true);await reject(()=>transport.submit(args));eq(writes,1);
 eq((await transport.inspect()).state,'saved');await reject(()=>transport.reconcile(id,'cancel'));
 loseResolve=true;await reject(()=>transport.reconcile(id,'acknowledge'));eq(transport.blockedLocally(),true);eq((await transport.inspect()).blocked,false);
 loseResolve=false;eq((await transport.reconcile(id,'acknowledge')).state,'acknowledged');eq(transport.blockedLocally(),false);
 loseCommit=true;await reject(()=>transport.submit(args));eq(writes,2);eq((await transport.inspect()).inquiry_id,iid);await reject(()=>transport.submit(args));eq(writes,2);
 eq((await transport.reconcile(id,'acknowledge')).state,'acknowledged');loseCommit=false;corrupt=true;await reject(()=>transport.submit(args));eq(transport.blockedLocally(),true);eq(writes,3);
 await transport.reconcile(id,'acknowledge');auth=false;await reject(()=>transport.inspect());await reject(()=>transport.submit(args));await reject(()=>transport.reconcile(id,'acknowledge'));
 auth=true;state='prepared';owner=false;await reject(()=>transport.reconcile(id,'cancel'));eq(state,'prepared');owner=true;eq((await transport.reconcile(id,'cancel')).state,'cancelled');
 return n;
}
module.exports={run};
if(require.main===module)run({assert,create}).then(n=>console.log(n+' inquiry recovery assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
