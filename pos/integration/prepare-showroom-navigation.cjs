'use strict';
// Integration-only transform. Run --check on a disposable combined working
// tree after merging developer branches and preserving estimate transports.
// --apply explicitly writes only the listed local files; no git or deployment.
function prepare(files){
 const out={...files};
 function once(path,old,next){
  const src=out[path];if(typeof src!=='string'||src.split(old).length!==2)throw Error('Anchor changed: '+path+' :: '+old.slice(0,100));
  out[path]=src.replace(old,()=>next);
 }
 const swivel='pos/swivel-mode.js',bridge='pos/staging-handoff-bridge.cjs',register='pos/register.js',build='pos/build-pages.mjs',html='pos/register.html';
 if(!out[swivel]?.includes('saveEstimate:request=>{')||!out[swivel]?.includes("function homeAction(")||!out[bridge]?.includes('async function saveEstimate(request)')||!out[register]?.includes('invokeEstimate:args=>{')||!out[build]?.includes("Estimate model copies differ"))throw Error('Preserve and combine estimate and register-navigation changes before applying.');
 once(bridge,' let estimateCall=null,estimatePending=false;',' let estimateCall=null,estimatePending=false;\n let preorderStatusCall=null;');
 once(bridge,'   // Estimate transport alone receives the original shift proof, never the DOM or guest.',`   // Only the exact readiness RPC receives shift proof from this closure.
   // No inquiry mutation or paid checkout transport is enabled in this candidate.
   preorderStatusCall=()=>call('pos_showroom_preorder_status',{
    p_shift_id:auth.shift_id,p_shift_secret:auth.shift_secret,p_register:registerId,p_event:null
   });
   // Estimate transport alone receives the original shift proof, never the DOM or guest.`);
 once(bridge,"if(preparing||current.pending||current.phase!=='cashier')throw Error('Checkout is not ready');","if(preparing||estimatePending||current.pending||current.phase!=='cashier')throw Error('Checkout is not ready');");
 once(bridge,'checkout:coordinator?coordinator.state():null})}','checkout:coordinator?coordinator.state():null,showroomPending:estimatePending})}');
 once(bridge,' async function saveEstimate(request){',` async function preorderStatus(){
  assertReady();const current=coordinator.state();
  if(!preorderStatusCall||locked||preparing||estimatePending||current.phase!=='cashier'||current.pending)
   throw Error('Unlock employee register first');
  const result=await preorderStatusCall();assertReady();
  if(locked||coordinator.state().phase!=='cashier'||coordinator.state().pending)
   throw Error('Register locked');
  return result;
 }
 async function saveEstimate(request){`);
 once(bridge,' return Object.freeze({saveEstimate,manualAdjustment,startShift',' return Object.freeze({preorderStatus,saveEstimate,manualAdjustment,startShift');
 once(register,"  'pos_staff_complete_cash','pos_staff_finish_order'","  'pos_staff_complete_cash','pos_staff_finish_order','pos_showroom_preorder_status'");
 once(swivel,' let employeeHome=null,employeeHomeClock=null;',' let employeeHome=null,employeeHomeClock=null;\n let showroom=null,showroomCartBlocked=false;');
 once(swivel,' function coverCashier(covered){',' function coverCashier(covered){\n  if(covered)showroom?.clear();');
 once(swivel,'  // All employee-home handlers share the verified-shift guard.',`  // Mount the real developer modules inside the existing cashier surface.
  const panel=document.createElement('section');panel.hidden=true;panel.id='employee-showroom-panel';
  const showroomHost=document.createElement('div');showroomHost.hidden=true;
  const showroomLock=document.createElement('button');showroomLock.type='button';showroomLock.textContent='Lock Register';
  panel.append(showroomLock,showroomHost);home.append(panel);
  if(window.PersenPOSShowroomNavigation)showroom=window.PersenPOSShowroomNavigation.create({
   host:showroomHost,surface:panel,menu:home.querySelector('#employee-home-menu'),
   canUseRegister:()=>canUseRegister()&&!document.hidden&&document.body.dataset.employeeHome==='true'&&!home.hidden,
   hasBlocker:()=>showroomCartBlocked||!!api.employeeHomeBlocker(),
   mountPreorder:options=>window.PersenPOSPreorderView.mount(options),
   loadEstimate:()=>import('./showroom-estimate-editor.mjs'),
   makeInquiryAdapter:guard=>{
    // Preview only: no save/inquiry/handoff until durable recovery and backend
    // release gates pass. Status RPC is read-only; missing RPC is unavailable.
    return window.PersenPOSShowroomInquiryAdapter.create({isAuthorized:guard,status:()=>bridge.preorderStatus()});
   },
   saveEstimate:request=>{if(config.showroomEstimateEnabled!==true)throw Error('Estimate service unavailable');return bridge.saveEstimate(request);},
   onExit:()=>showEmployeeHome(),report:value=>{status.textContent=value;}
  });
  showroomLock.addEventListener('click',()=>{if(showroom?.active()&&canUseRegister()&&!transition)try{lockHome()}catch(error){status.textContent=error.message}});
  // All employee-home handlers share the verified-shift guard.`);
 once(swivel,"    if(home.hidden||document.body.dataset.employeeHome!=='true'||transition||!canUseRegister()){","    if(home.hidden||document.body.dataset.employeeHome!=='true'||transition||showroom?.active()||bridge?.state?.().showroomPending||!canUseRegister()){");
 once(swivel,"  bind('employee-home-settings',()=>settings(true));",`  bind('employee-home-preorder',()=>{if(config.showroomPreviewEnabled!==true||!showroom||showroomCartBlocked||api.employeeHomeBlocker()||!window.PersenPOSPreorderView||!window.PersenPOSShowroomInquiryAdapter)throw Error('Preorder preview unavailable');void showroom.open('preorder');});
  bind('employee-home-estimate',()=>{if(config.showroomEstimateEnabled!==true||!showroom||showroomCartBlocked||api.employeeHomeBlocker()||typeof bridge?.saveEstimate!=='function')throw Error('Estimate unavailable');void showroom.open('estimate');});
  bind('employee-home-settings',()=>settings(true));`);
 once(swivel,' function hideEmployeeHome(){',' function hideEmployeeHome(){\n  showroom?.clear();');
 once(swivel,'  const home=ensureEmployeeHome();\n  if(!home)return false;',`  const home=ensureEmployeeHome();
  if(!home)return false;
  showroom?.clear();
  showroomCartBlocked=prepared?.unfinishedCart===true;
  const preorderTile=home.querySelector('#employee-home-preorder'),estimateTile=home.querySelector('#employee-home-estimate');
  preorderTile.disabled=!(config.showroomPreviewEnabled===true&&showroom&&!showroomCartBlocked&&!api.employeeHomeBlocker()&&window.PersenPOSPreorderView&&window.PersenPOSShowroomInquiryAdapter);
  estimateTile.disabled=!(config.showroomEstimateEnabled===true&&showroom&&!showroomCartBlocked&&!api.employeeHomeBlocker()&&typeof bridge?.saveEstimate==='function');
  preorderTile.querySelector('small').textContent=preorderTile.disabled?'Not available · resolve existing cart or integration gate':'Preview only · no payment or reservation';
  estimateTile.querySelector('small').textContent=estimateTile.disabled?'Not available · resolve existing cart or integration gate':'Owner badge and PIN required for each estimate';`);
 // On lock the new panel disappears while retail cart state is preserved.
 // Existing idle duration, post-sale lock, scanner and guest flow untouched.
 once(build,"'showroom-estimate-editor.mjs','showroom-estimate-model.mjs','showroom-estimate.css']","'showroom-estimate-editor.mjs','showroom-estimate-model.mjs','showroom-estimate.css','showroom-navigation.js','showroom-inquiry-adapter.js','preorder-checkout-model.js','preorder-checkout-view.js','preorder-receipt.js']");
 // Do not expose new feature flags to real deployments. Local/CI-only
 // opt-in enables preview/estimate mount for disposable mock browser tests.
 once(build,'JSON.stringify({guestEntryUrl:guestEntry})',`JSON.stringify({guestEntryUrl:guestEntry,showroomPreviewEnabled:ciDryRun&&process.env.POS_SHOWROOM_PREVIEW_TEST==='YES',showroomEstimateEnabled:ciDryRun&&process.env.POS_SHOWROOM_ESTIMATE_TEST==='YES'})`);
 once(build,"['register.js','secure-handoff-browser.js','swivel-mode.js']","['register.js','secure-handoff-browser.js','swivel-mode.js','showroom-navigation.js','showroom-inquiry-adapter.js','preorder-checkout-model.js','preorder-checkout-view.js','preorder-receipt.js']");
 once(html,'<link rel="stylesheet" href="christmas-cashier.css">','<link rel="stylesheet" href="christmas-cashier.css"><link rel="stylesheet" href="showroom-estimate.css">');
 once(html,'<script defer src="swivel-mode.js"></script>','<script defer src="showroom-navigation.js"></script><script defer src="showroom-inquiry-adapter.js"></script><script defer src="preorder-checkout-model.js"></script><script defer src="preorder-checkout-view.js"></script><script defer src="preorder-receipt.js"></script><script defer src="swivel-mode.js"></script>');
 // Preserve the register developer's existing navigation regression. Its
 // original placeholder assertion must now distinguish guarded CI-only tiles
 // from the still-inert returns/exchange placeholders.
 const navTest='pos/tests/combined-employee-home.test.cjs';
 once(navTest,"'renderIdleLock','transition',","'renderIdleLock','transition','showroom','showroomCartBlocked','config','window',");
 once(navTest,"()=>{},x=>calls.push('overlay:'+x),transition);","()=>{},x=>calls.push('overlay:'+x),transition,null,false,{},{});");
 once(navTest,"for(const id of ['preorder','estimate','returns','exchange']){","for(const id of ['returns','exchange']){");
 once(navTest,"test('layout scopes hidden and landscape rules to employee home;",`test('showroom placeholders remain guarded when CI flags are absent',()=>{
 const h=harness();
 for(const id of ['preorder','estimate']){
  assert.equal(h.click(id),false);
  assert.deepEqual(h.calls,[]);
 }
});
test('layout scopes hidden and landscape rules to employee home;`);
 return out;
}
module.exports={prepare};
if(require.main===module){
 const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'../..');
 const names=['pos/swivel-mode.js','pos/staging-handoff-bridge.cjs','pos/register.js','pos/build-pages.mjs','pos/register.html','pos/tests/combined-employee-home.test.cjs'];
 if(!['--check','--apply'].includes(process.argv[2])||process.argv.length!==3)throw Error('Use --check or --apply on disposable combined working tree.');
 const files=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(root,n),'utf8')]));
 for(const n of ['pos/showroom-navigation.js','pos/showroom-inquiry-adapter.js','pos/preorder-checkout-model.js','pos/preorder-checkout-view.js','pos/preorder-receipt.js','pos/showroom-estimate-editor.mjs','pos/showroom-estimate-model.mjs','pos/showroom-estimate.css'])if(!fs.existsSync(path.join(root,n)))throw Error('Missing combined module: '+n);
 const prepared=prepare(files);
 if(process.argv[2]==='--apply')for(const n of names)fs.writeFileSync(path.join(root,n),prepared[n]);
 console.log(process.argv[2]==='--apply'?'Prepared local combined files; review git diff and run tests.':'All integration anchors matched; no files changed.');
}
