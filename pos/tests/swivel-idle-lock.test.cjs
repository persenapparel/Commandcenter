'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
function harness({mountShowroom=false,documentAvailability,role='cashier'}={}){
 let now=0,tick,deadlineTimer=null,deadlineId=0,phase='cashier',locked=false,idleLocked=false,navOptions,navActive=false,closedViews=0;
 const TestDate=class extends Date{constructor(...args){super(...(args.length?args:[now]))}static now(){return now}};
 const elements=new Map(),events={};
 function element(id){
  if(!elements.has(id))elements.set(id,{value:'',hidden:false,inert:false,textContent:'',open:false,
   listeners:{},addEventListener(type,fn){this.listeners[type]=fn},
   querySelector(selector){return element(String(selector).replace(/^#/,''))},append(){},insertAdjacentElement(){},setAttribute(){},replaceChildren(){},focus(){},
   close(){this.open=false},showModal(){this.open=true}});
  return elements.get(id);
 }
 const main=element('main'),header=element('header'),dialog=element('main-dialog');
 const document={hidden:false,getElementById:element,createElement:()=>element('dynamic-'+elements.size),
  querySelector:()=>null,querySelectorAll:selector=>selector==='body > main, body > header'?[main,header]:dialog.open?[dialog]:[],
  addEventListener(type,fn){events[type]=fn},
  body:{dataset:{},classList:{add(){},remove(){}}}};
 const bridge={
  documentAvailability,manualAdjustment:async()=>({sales:[]}),
  state:()=>({employee:{firstName:'Alex',role,expiresAt:new TestDate(3600000).toISOString()},locked,idleLocked,checkout:{phase}}),
  startShift:async()=>({firstName:'Alex',role,expiresAt:new TestDate(3600000).toISOString()}),handToCustomer:async()=>{phase='guest'},
  lockForIdle(){if(locked||!['cashier','payment'].includes(phase))return false;locked=true;idleLocked=true;return true},
  async unlockIdle(badge){if(badge!=='correct')throw Error('denied');locked=false;idleLocked=false;return {firstName:'Alex'}}
 };
 const window={addEventListener(type,fn){events[type]=fn},
  setTimeout(fn,ms){deadlineTimer={fn,at:now+ms,id:++deadlineId};return deadlineId},
  clearTimeout(id){if(deadlineTimer?.id===id)deadlineTimer=null},
  PersenPOSShowroomNavigation:mountShowroom?{release:Object.freeze({estimate:false,invoice:false,preorder:false,paidPreorder:false}),create(options){navOptions=options;return {available:kind=>options.isAuthorized()&&options.isCartClear()&&options.features[kind]===true,active:()=>navActive,recoveryBlocked:()=>false,open:async()=>false,close(){if(navActive){closedViews++;navActive=false;options.onView(null)}options.host.replaceChildren();options.host.hidden=true}}}}:undefined,
  PersenPOSRegister:{isShowroomCartClear:()=>true,employeeHomeBlocker:()=>null,prepareEmployeeHomeAfterShift:()=>({unfinishedCart:false}),ready:()=>true,notice(){},openEmployeeMode(){return true}},
  PersenPOSHandoffConfig:{guestEntryUrl:'https://commandcenter-4yg.pages.dev/pos-guest/'},
  PersenPOSSecureHandoff:{createStagingHandoffBridge:()=>bridge,createIsolatedGuestFrame:()=>({})}};
 vm.runInNewContext(fs.readFileSync('pos/swivel-mode.js','utf8'),{
  document,window,location:{origin:'https://persen-pos-staging.pages.dev'},URL,
  Date:TestDate,setInterval(fn,ms){if(ms===1000)tick=fn;else assert.equal(ms,30000)}
 });
 const submit=()=>element('swivel-return-form').listeners.submit({preventDefault(){}});
 return {element,main,header,dialog,document,bridge,submit,nav:()=>navOptions,closedViews:()=>closedViews,simulatePrivateView:()=>{navActive=true;navOptions.onView('estimate');navOptions.host.hidden=false},
  async start(){element('swivel-badge').value='badge';element('swivel-pin').value='1234';await element('swivel-shift-form').listeners.submit({preventDefault(){}});phase='cashier'},
  time:value=>{now=value},tick:()=>tick(),phase:value=>{phase=value},
  deadline:()=>deadlineTimer?.at,
  fireDeadline(){if(!deadlineTimer)throw Error('No deadline timer scheduled');const timer=deadlineTimer;deadlineTimer=null;timer.fn()},
  event(type){let prevented=false,stopped=false;events[type]({preventDefault(){prevented=true},stopImmediatePropagation(){stopped=true}});return {prevented,stopped}}
 };
}
test('2-minute idle gate closes top-layer dialogs and makes underlying cashier inert',async()=>{
 const h=harness();await h.start();assert.equal(h.document.body.dataset.employeeHome,'true');h.dialog.open=true;
 h.time(119999);h.tick();assert.equal(h.bridge.state().locked,false);
 h.time(120000);h.tick();assert.equal(h.bridge.state().locked,true);
 assert.equal(h.main.inert,true);assert.equal(h.header.inert,true);assert.equal(h.dialog.open,false);
 assert.equal(h.element('swivel-overlay').hidden,false);
 assert.equal(h.element('swivel-keep-customer').hidden,true);
 h.element('swivel-return-badge').value='wrong';await h.submit();assert.equal(h.main.inert,true);
 h.element('swivel-return-badge').value='correct';await h.submit();
 assert.equal(h.main.inert,false);assert.equal(h.element('swivel-overlay').hidden,true);
 h.time(239999);h.tick();assert.equal(h.bridge.state().locked,false);
 h.time(240000);h.tick();assert.equal(h.bridge.state().locked,true);
});
test('activity resets idle deadline but an event after suspended timers is blocked before cart mutation',async()=>{
 const h=harness();await h.start();h.time(20000);h.event('pointerdown');
 h.time(139000);h.tick();assert.equal(h.bridge.state().locked,false);
 h.time(140001);assert.deepEqual(h.event('keydown'),{prevented:true,stopped:true});
 assert.equal(h.bridge.state().locked,true);
});
test('backgrounding locks cashier immediately and never interrupts customer entry',async()=>{
 const h=harness();await h.start();h.phase('guest');h.time(121000);h.tick();
 assert.equal(h.bridge.state().locked,false);
 h.document.hidden=true;h.event('visibilitychange');assert.equal(h.bridge.state().locked,false);
 h.phase('payment');h.event('visibilitychange');assert.equal(h.bridge.state().locked,true);
});

test('actual cashier mounts navigation with all release gates off and synchronously clears private view on idle lock',async()=>{
 const h=harness({mountShowroom:true});await h.start();const n=h.nav();assert.ok(n);
 assert.deepEqual({...n.features},{estimate:false,invoice:false,preorder:false,paidPreorder:false});
 assert.equal(n.isAuthorized(),true);assert.equal(n.isCartClear(),true);assert.equal(n.getPreorderAdapter(),null);
 assert.equal(h.element('employee-home-invoice').disabled,true);assert.equal(h.element('employee-home-estimate').disabled,true);assert.equal(h.element('employee-home-preorder').disabled,true);
 h.simulatePrivateView();h.time(119999);h.tick();assert.equal(h.closedViews(),0);
 h.time(120000);h.tick();assert.equal(h.closedViews(),1);assert.equal(n.host.hidden,true);assert.equal(h.main.inert,true);assert.equal(n.isAuthorized(),false);
 h.element('swivel-return-badge').value='correct';await h.submit();assert.equal(n.host.hidden,true);assert.equal(h.closedViews(),1);
});

test('one-shot timer follows the precise activity deadline independently of the polling interval',async()=>{
 const h=harness();await h.start();assert.equal(h.deadline(),120000);
 h.time(12345);h.event('pointerdown');assert.equal(h.deadline(),132345);
 h.time(132344);h.fireDeadline();assert.equal(h.bridge.state().locked,false);assert.equal(h.deadline(),132345);
 h.time(132345);h.fireDeadline();assert.equal(h.bridge.state().locked,true);assert.equal(h.main.inert,true);
 h.element('swivel-return-badge').value='correct';await h.submit();assert.equal(h.deadline(),252345);
 h.time(252345);h.fireDeadline();assert.equal(h.bridge.state().locked,true);
});


test('idle lock invalidates pending document availability and unlock refreshes it from the server',async()=>{
 const requests=[];
 // Drain cross-realm Promise adoption in Node's vm before asserting UI state.
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const h=harness({mountShowroom:true,documentAvailability:()=>new Promise(resolve=>requests.push(resolve))});
 await h.start();
 assert.equal(requests.length,1);
 assert.equal(h.element('employee-home-estimate').disabled,true);
 h.time(120000);h.fireDeadline();
 assert.equal(h.element('employee-home-estimate').disabled,true);
 h.element('swivel-return-badge').value='correct';await h.submit();
 assert.equal(requests.length,2);
 requests[1]({estimate:true,invoice:true});await flush();
 assert.equal(h.element('employee-home-estimate').disabled,false);
 assert.equal(h.element('employee-home-invoice').disabled,false);
 requests[0]({estimate:false,invoice:false});await flush();
 assert.equal(h.element('employee-home-estimate').disabled,false);
 h.time(240000);h.fireDeadline();
 assert.equal(h.element('employee-home-estimate').disabled,true);
 h.element('swivel-return-badge').value='correct';await h.submit();
 assert.equal(requests.length,3);
 requests[2]({estimate:false,invoice:false});await flush();
 assert.equal(h.element('employee-home-estimate').disabled,true);
 assert.equal(h.element('employee-home-invoice').disabled,true);
});

test('only verified owner shifts get adjustment tiles',async()=>{
 for(const role of ['owner','cashier']){const h=harness({role});await h.start();for(const id of ['returns','exchange']){const tile=h.element('employee-home-'+id);assert.equal(tile.disabled,role!=='owner');assert.equal(typeof tile.listeners.click,'function')}}
});
