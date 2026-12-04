'use strict';
const assert=require('node:assert/strict');
const {mount}=require('../showroom-inquiry-recovery-panel.js');
async function run({assert,mount}){
 let n=0;const eq=(a,b)=>{assert.equal(a,b);n++};
 const id='11111111-aaaa-4aaa-8aaa-111111111111',iid='22222222-bbbb-4bbb-8bbb-222222222222';
 const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}};
 const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve()};
 function setup(initial){
  let allowed=true,state=initial,local=false,clears=0,blocks=0,resolves=[],next=null,lost=false;
  const listeners=new Map();
  const doc={hidden:false,createElement:tag=>node(tag),addEventListener:(t,f)=>listeners.set(t,f),removeEventListener:t=>listeners.delete(t)};
  function node(tag){return {tag,ownerDocument:doc,children:[],textContent:'',hidden:false,disabled:false,append(x){x.parent=this;this.children.push(x)},get childElementCount(){return this.children.length},closest(s){return s==='main'?{}:null},setAttribute(){},replaceChildren(){this.children=[]},remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}}}
  const host=node('div');
  const transport={inspect:async()=>next?await next.promise:state,reconcile:async (i,a)=>{resolves.push([i,a]);state={blocked:false};if(lost){local=true;throw Error('Lost response')}local=false;return {request_id:i,state:'acknowledged'}},blockedLocally:()=>local};
  const panel=mount({host,isAuthorized:()=>allowed,transport,onClear:()=>clears++,onBlocked:()=>blocks++});
  const button=t=>host.children[0]?.children.find(x=>x.tag==='button'&&x.textContent.startsWith(t));
  return {host,panel,doc,button,hide(){doc.hidden=true;listeners.get('visibilitychange')?.()},allow:v=>allowed=v,state:v=>state=v,local:v=>local=v,next:v=>next=v,lost:v=>lost=v,clears:()=>clears,blocks:()=>blocks,resolves};
 }
 let h=setup({blocked:true,state:'saved',request_id:id,inquiry_id:iid,can_cancel:false});await flush();
 eq(h.button('Acknowledge').hidden,false);eq(h.button('Cancel').hidden,true);eq(h.clears(),0);eq(h.blocks(),1);
 await h.panel.resolve('cancel');eq(h.resolves.length,0);
 await h.panel.resolve('acknowledge');eq(h.resolves.length,1);eq(h.resolves[0][0],id);eq(h.clears(),1);h.panel.destroy();eq(h.host.childElementCount,0);
 h=setup({blocked:true,state:'prepared',request_id:id,inquiry_id:null,can_cancel:false});await flush();eq(h.button('Cancel').hidden,true);await h.panel.resolve('cancel');eq(h.resolves.length,0);h.panel.destroy();
 h=setup({blocked:true,state:'prepared',request_id:id,inquiry_id:null,can_cancel:true});await flush();eq(h.button('Cancel').hidden,false);await h.panel.resolve('cancel');eq(h.resolves[0][1],'cancel');eq(h.clears(),1);h.panel.destroy();
 h=setup({blocked:true,state:'owner_recovery_required'});await flush();eq(h.button('Cancel').hidden,true);eq(h.button('Acknowledge').hidden,true);eq(h.blocks(),1);h.panel.destroy();
 h=setup({blocked:false});h.local(true);await flush();eq(h.clears(),0);eq(h.blocks(),1);h.panel.destroy();
 h=setup({blocked:false});await flush();const before=h.clears(),wait=deferred();h.next(wait);const read=h.panel.inspect();h.hide();eq(h.host.childElementCount,0);wait.resolve({blocked:false});await read;eq(h.clears(),before);
 h=setup({blocked:true,state:'saved',request_id:id,inquiry_id:iid,can_cancel:false});await flush();h.allow(false);await h.panel.resolve('acknowledge');eq(h.resolves.length,0);eq(h.host.childElementCount,0);
 h=setup({blocked:true,state:'saved',request_id:id,inquiry_id:iid,can_cancel:false});await flush();h.lost(true);await h.panel.resolve('acknowledge');eq(h.clears(),0);eq(h.button('Verify previous').hidden,false);await h.panel.inspect();eq(h.clears(),0);h.lost(false);h.button('Verify previous').onclick();await flush();eq(h.resolves.length,2);eq(h.resolves[1][0],id);eq(h.resolves[1][1],'acknowledge');eq(h.clears(),1);eq(h.button('Verify previous').hidden,true);h.panel.destroy();
 return n;
}
module.exports={run};
if(require.main===module)run({assert,mount}).then(n=>console.log(n+' recovery panel assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
