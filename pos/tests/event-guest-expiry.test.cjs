'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {createHandoffRpcAdapter}=require('../handoff-rpc-adapter.cjs');
const {createHandoffCoordinator}=require('../checkout-handoff-coordinator.cjs');
const {createIsolatedGuestFrame}=require('../isolated-guest-frame.cjs');
const id='11111111-1111-4111-8111-111111111111',secret='a'.repeat(64);
test('server expiry survives claim and capability issuance',async()=>{
 const expiresAt=new Date(Date.now()+60000).toISOString();
 const client={rpc:async name=>({data:name==='pos_handoff_claim'?{ok:true,checkoutId:id,phase:'claimed'}:{checkoutId:id,capability:secret,expiresAt}})};
 const a=createHandoffRpcAdapter({client,shiftId:id,shiftSecret:secret,registerId:id});
 await a.claim(id);const grant=await a.issue(id);assert.equal(grant.expiresAt,expiresAt);
 let received;
 const c=createHandoffCoordinator({beginCheckout:async()=>({checkoutId:id}),lockCashier:async()=>true,issueCheckoutCapability:async()=>grant,openIsolatedGuest:async x=>{received=x},verifyShiftBadge:async()=>{},getCheckoutStatus:async()=>{},resumeCashier:async()=>{},finishVerifiedSale:async()=>{},clearGuestContext:async()=>{},showBrandedHome:async()=>{}});
 await c.handToCustomer();assert.deepEqual(received,{checkoutId:id,capability:secret,expiresAt});
});
test('iframe refuses expired authorization without creating a frame',async()=>{
 const cashierOrigin='https://cashier.example.test',guestOrigin='https://guest.example.test';
 let mounted=0;
 const frame=createIsolatedGuestFrame({window:{location:{origin:cashierOrigin}},container:{appendChild(){mounted++}},cashierOrigin,guestOrigin});
 await assert.rejects(frame.open({checkoutId:id,capability:secret,expiresAt:new Date(Date.now()-1000).toISOString()}),/expired/);
 assert.equal(mounted,0);assert.equal(frame.active(),false);
});
function guestFixture(){
 const src=fs.readFileSync(require.resolve('../../pos-guest/guest.js'),'utf8');
 const prefix=src.slice(src.indexOf("const production="),src.indexOf('/* The isolated'));
 const handler=src.slice(src.indexOf('function onMessage(event)'),src.indexOf("window.addEventListener('message',onMessage)"));
 let now=1700000000000,startedCalls=0,fetchCalls=0,timers=new Map(),next=0;
 const make=(tag)=>({tag,children:[],textContent:'',append(...xs){this.children.push(...xs)}});
 const root=make('root');root.replaceChildren=function(...xs){this.children=xs;this.firstChild=xs[0]};
 const parent={};
 const ctx=vm.createContext({URL,Date:{now:()=>now,parse:Date.parse},document:{getElementById:()=>root,createElement:make},window:{parent,location:{pathname:'/pos-guest/'},removeEventListener(){}},setTimeout(fn,ms){const key=++next;timers.set(key,{fn,at:now+ms});return key},clearTimeout:key=>timers.delete(key),fetch:async()=>{fetchCalls++;throw Error('Unexpected network')},AbortController,begin:()=>{startedCalls++}});
 vm.runInContext(prefix+'\n'+handler+'\n globalThis.testApi={onMessage,request,expired,stopExpiry};',ctx);
 const bootstrap=(expiresAt)=>ctx.testApi.onMessage({source:parent,origin:'https://pos.persenapparel.com',data:{type:'persen:checkout-bootstrap:v1',checkoutId:id,capability:secret,expiresAt}});
 function advance(ms){now+=ms;for(const [key,t] of [...timers])if(t.at<=now){timers.delete(key);t.fn()}}
 return {bootstrap,advance,root,ctx,startedCalls:()=>startedCalls,fetchCalls:()=>fetchCalls,now:()=>now};
}
test('expired guest bootstrap does not load checkout or send a request',async()=>{
 const f=guestFixture();f.bootstrap(new Date(f.now()-1).toISOString());
 assert.equal(f.startedCalls(),0);assert.match(f.root.firstChild.children[0].textContent,/expired/);
 await assert.rejects(f.ctx.testApi.request('submit',{}),/unavailable/);assert.equal(f.fetchCalls(),0);
});
test('guest expires while waiting and cannot submit stale capability',async()=>{
 const f=guestFixture();f.bootstrap(new Date(f.now()+1000).toISOString());assert.equal(f.startedCalls(),1);
 f.advance(1000);assert.match(f.root.firstChild.children[0].textContent,/expired/);
 await assert.rejects(f.ctx.testApi.request('submit',{}),/unavailable/);assert.equal(f.fetchCalls(),0);
});
test('malformed expiry fails closed before load',()=>{
 const f=guestFixture();f.bootstrap('not a date');assert.equal(f.startedCalls(),0);assert.equal(f.fetchCalls(),0);
});

test('iframe refuses to transfer capability that expires during READY handshake',async t=>{
 const cashierOrigin='https://cashier.example.test',guestOrigin='https://guest.example.test';
 let now=1700000000000,ready,posts=0,removed=0;
 t.mock.method(Date,'now',()=>now);
 const child={postMessage(){posts++}};
 const frame={contentWindow:child,setAttribute(){},removeAttribute(){},remove(){removed++}};
 const window={location:{origin:cashierOrigin},document:{createElement:()=>frame},
  addEventListener(type,fn){ready=fn},removeEventListener(){},setTimeout(){return 1},clearTimeout(){}};
 const guest=createIsolatedGuestFrame({window,container:{appendChild(){}},cashierOrigin,guestOrigin});
 const pending=guest.open({checkoutId:id,capability:secret,expiresAt:new Date(now+1000).toISOString()});
 const rejected=assert.rejects(pending,/expired/);
 now+=1000;
 ready({origin:guestOrigin,source:child,data:{type:'persen:checkout-ready:v1'}});
 await rejected;
 assert.equal(posts,0);assert.equal(removed,1);assert.equal(guest.active(),false);
});
