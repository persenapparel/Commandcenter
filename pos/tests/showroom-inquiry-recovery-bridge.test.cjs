'use strict';
const assert=require('node:assert/strict');
const {bind}=require('../showroom-inquiry-recovery-bridge.js');
async function run({assert,bind}){
 let n=0;const eq=(a,b)=>{assert.equal(a,b);n++};const reject=async f=>{await assert.rejects(f);n++};
 const id='11111111-aaaa-4aaa-8aaa-111111111111',reg='22222222-bbbb-4bbb-8bbb-222222222222',shift='33333333-cccc-4ccc-8ccc-333333333333',ev='44444444-dddd-4ddd-8ddd-444444444444';
 const secret='a'.repeat(64);let auth=true,version=0,event=ev,calls=[],defer=null;
 const deps={call:async(name,args)=>{calls.push({name,args});if(defer)await defer;return {ok:true}},isAuthorized:()=>auth,epoch:()=>version,proof:()=>({shiftId:shift,registerId:reg,secret}),eventId:()=>event};
 const disabled=bind(deps);await reject(()=>disabled.status());eq(calls.length,0);
 const b=bind({...deps,enabled:true});await b.prepare(id);eq(calls[0].name,'pos_showroom_prepare_inquiry');eq(calls[0].args.p_event,ev);eq(calls[0].args.p_shift_secret,secret);
 await b.commit({p_request_id:id,p_items:[],p_fulfillment:'pickup',p_name:'CI',p_email:'',p_phone:'',p_register:'wrong',p_shift_secret:'wrong',p_event:'wrong',p_total_cents:1});
 eq(calls[1].args.p_register,reg);eq(calls[1].args.p_shift_secret,secret);eq(calls[1].args.p_event,ev);eq('p_total_cents' in calls[1].args,false);
 await b.status();eq(calls[2].name,'pos_showroom_inquiry_recovery_status');eq('p_event' in calls[2].args,false);
 await b.resolve(id,'cancel');eq(calls[3].name,'pos_showroom_resolve_inquiry');eq(calls[3].args.p_action,'cancel');eq('p_event' in calls[3].args,false);
 await reject(async()=>b.resolve(id,'pay'));await reject(async()=>b.prepare('invalid'));eq(calls.length,4);
 event='wrong';await reject(()=>b.prepare(id));eq(calls.length,4);event=null;
 auth=false;await reject(()=>b.status());eq(calls.length,4);auth=true;
 let finish;defer=new Promise(r=>finish=r);const p=b.status();version++;finish();await reject(()=>p);eq(calls.length,5);
 eq(b.handoff,undefined);eq(b.payment,undefined);
 return n;
}
module.exports={run};
if(require.main===module)run({assert,bind}).then(n=>console.log(n+' private recovery bridge assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
