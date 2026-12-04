'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const src=fs.readFileSync('pos/swivel-mode.js','utf8');
const build=fs.readFileSync('pos/build-pages.mjs','utf8');
const markup=fs.readFileSync('pos/register.html','utf8');
const extract=(a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start);assert.ok(start>=0&&end>start,a);return src.slice(start,end)};
const compose=new Function('employeeHome','document','api','window','config','canUseRegister','loadEstimateEditor','showEmployeeHome','transition','bridge',
 'let showroomView=null,showroomEpoch=0;'+extract(' function closeShowroom(){',' function hideEmployeeHome(){')+';return {openShowroom,closeShowroom,active:()=>showroomView?.kind}');
function harness({released=false,locked=false,cart=false,checkout=false,homeFlag='true',transition=false,missing=false}={}){
 let pendingImport,unlocked=!locked;const calls=[],nodes=new Map();let mounted;
 const element=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,textContent:'',querySelector:element,replaceChildren(){calls.push('clear')}});return nodes.get(id)};
 const home=element('home'),document={body:{dataset:{employeeHome:homeFlag}}};
 const api={closeEmployeeSalesViewForHome(){calls.push('guard-cart');if(cart||checkout)throw Error('Finish or clear current order')}};
 const window={PersenPOSPreorderView:missing?null:{mount(opts){calls.push('preview');mounted=opts;return {dispose(){calls.push('dispose-preorder')}}}},
  PersenPOSSwivel:{saveEstimate(request){calls.push(['saveEstimate',request]);return Promise.resolve({document_type:'Estimate'})}}};
 const config={showroomEstimatesEnabled:released};
 const loadEstimateEditor=()=>new Promise(resolve=>{pendingImport=()=>resolve({mountEstimateEditor(host,opts){calls.push('estimate');mounted=opts;return {destroy(){calls.push('dispose-estimate')}}}})});
 const navigation=compose(home,document,api,window,config,()=>unlocked,loadEstimateEditor,()=>calls.push('home'),transition,{state:()=>({estimatePending:false,estimateInterrupted:false})});
 return {...navigation,calls,element,home,document,mounted:()=>mounted,lock(){unlocked=false;navigation.closeShowroom()},resolveImport:()=>pendingImport?.()};
}
test('preorder mounts the actual view contract in preview-only mode and exits cleanly',async()=>{
 const h=harness();assert.equal(await h.openShowroom('preorder'),true);assert.equal(h.active(),'preorder');assert.deepEqual(h.mounted().adapter,{});
 assert.equal(h.mounted().isAuthorized(),true);assert.equal(h.element('#employee-home-menu').hidden,true);
 assert.equal(await h.openShowroom('preorder'),false);h.mounted().onExit();assert.equal(h.active(),undefined);assert.equal(h.mounted().isAuthorized(),false);
 assert.ok(h.calls.includes('dispose-preorder'));assert.ok(h.calls.includes('home'));assert.equal(h.element('#employee-home-showroom').hidden,true);
});
test('locked, pending transition, hidden home, non-home, unfinished cart and checkout cannot mount',async()=>{
 for(const opts of [{locked:true},{transition:true},{homeFlag:'false'},{cart:true},{checkout:true},{missing:true}]){
  const h=harness(opts);assert.equal(await h.openShowroom('preorder'),false,JSON.stringify(opts));assert.equal(h.active(),undefined);assert.ok(!h.calls.includes('preview'));
 }
 const h=harness();h.home.hidden=true;assert.equal(await h.openShowroom('preorder'),false);
});
test('estimate requires release flag and forwards through existing authorized bridge',async()=>{
 const disabled=harness();assert.equal(await disabled.openShowroom('estimate'),false);assert.deepEqual(disabled.calls,[]);
 const h=harness({released:true});const p=h.openShowroom('estimate');h.resolveImport();assert.equal(await p,true);
 const opts=h.mounted();assert.equal(opts.canUseRegister(),true);
 const request={request_id:'mock',owner_badge:'mock-owner-badge',owner_pin:'mock-pin'};
 await opts.saveEstimate(request);assert.deepEqual(h.calls.at(-1),['saveEstimate',request]);
 h.lock();assert.equal(opts.canUseRegister(),false);assert.throws(()=>opts.saveEstimate(request));assert.ok(h.calls.includes('dispose-estimate'));
});
test('lock during asynchronous estimate import cannot mount stale view',async()=>{
 const h=harness({released:true});const p=h.openShowroom('estimate');h.lock();h.resolveImport();assert.equal(await p,false);
 assert.equal(h.active(),undefined);assert.ok(!h.calls.includes('estimate'));
});
test('native retail entry paths, cashier-only build, and lock cleanup remain explicit',()=>{
 assert.match(src,/api\.openEmployeeMode\('sales'\);hideEmployeeHome\(\)/);
 assert.match(src,/api\.openEmployeeMode\('inventory'\);hideEmployeeHome\(\)/);
 for(const fn of ['renderIdleLock','renderCustomerLock','renderNextSaleLock','hideEmployeeHome'])
  assert.match(src,new RegExp('function '+fn+'\\([^)]*\\)\\{\\s*closeShowroom\\(\\)'));
 assert.match(src,/Date\.now\(\)-lastActivity<30000/);
 assert.match(src,/showroomEstimatesEnabled!==true\|\|showroomView\?\.kind!=='estimate'/);
 assert.match(build,/POS_SHOWROOM_ESTIMATES_REVIEW==='YES'/);
 assert.match(build,/'showroom-estimate-editor\.mjs','showroom-estimate-model\.mjs','showroom-estimate\.css','preorder-checkout-model\.js','preorder-checkout-view\.js','preorder-receipt\.js'/);
 assert.match(markup,/preorder-checkout-model\.js.*preorder-checkout-view\.js.*swivel-mode\.js/);
 for(const id of ['returns','exchange'])assert.match(src,new RegExp('id="employee-home-'+id+'" type="button" disabled'));
});
