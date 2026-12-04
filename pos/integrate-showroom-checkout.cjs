'use strict';
// MOCK-ONLY alternative to the backend integration script. Never apply both.
// All showroom feature switches are false outside the CI placeholder build.
// Apply only after the integration owner combines reviewed navigation and estimate branches. No Git, deploy or DB operations.
function integrate(sources){
 const out={...sources},changes=[];
 function replace(path,old,next){
  const s=out[path];if(typeof s!=='string'||s.split(old).length!==2)throw Error('Integration anchor missing or ambiguous: '+path+' / '+old.slice(0,100));
  out[path]=s.replace(old,()=>next);changes.push(path);
 }
 const reg='pos/register.js',bridge='pos/staging-handoff-bridge.cjs',swivel='pos/swivel-mode.js',build='pos/build-pages.mjs',html='pos/register.html',navTest='pos/tests/combined-employee-home.test.cjs';
 // This must run AFTER the navigation and estimate changes coexist.
 for(const [path,marker] of [[reg,'invokeEstimate:args=>'],[bridge,'async function saveEstimate(request)'],[swivel,"id=\"employee-home-preorder\""],[swivel,'saveEstimate:request=>'],[build,"'showroom-estimate-editor.mjs'"]])if(!out[path]?.includes(marker))throw Error('Missing merged prerequisite: '+path+' / '+marker);
 replace(reg," 'pos_staff_start_shift','pos_staff_resume_shift','pos_staff_begin_checkout','pos_handoff_claim',"," 'pos_showroom_preorder_status','pos_showroom_submit_inquiry',\n 'pos_staff_start_shift','pos_staff_resume_shift','pos_staff_begin_checkout','pos_handoff_claim',");
 replace(reg," getRegisterId:()=>register?.id||null,"," getRegisterId:()=>register?.id||null,\n getShowroomEventId:()=>{if(!db||!user||!register||checkout||pendingCash||cart.length||!window.PersenPOSSwivel?.canUseRegister?.())throw Error('Clear retail cart and unlock register first');return by('event-select').value||null},");
 replace(bridge," finishAuthoritativeSale, clearGuest, showHome\n}) {"," finishAuthoritativeSale, clearGuest, showHome, showroomMockEnabled=false\n}) {");
 replace(bridge," let estimateCall=null,estimatePending=false;"," let estimateCall=null,estimatePending=false;\n let inquiryCall=null,inquiryPending=false,showroomEpoch=0,inquiryRecovery=null;");
 replace(bridge,"   // Estimate transport alone receives the original shift proof, never the DOM or guest.","   // Only these two explicitly scoped inquiry RPCs receive staff credentials.\n   inquiryCall=(name,args,eventId)=>call(name,{...args,p_shift_id:auth.shift_id,p_shift_secret:auth.shift_secret,p_register:registerId,p_event:eventId});\n   // Estimate transport alone receives the original shift proof, never the DOM or guest.");
 replace(bridge,"if(preparing||current.pending||current.phase!=='cashier')throw Error('Checkout is not ready');","if(preparing||estimatePending||inquiryPending||inquiryRecovery||current.pending||current.phase!=='cashier')throw Error('Checkout is not ready');");
 replace(bridge,"  locked=true;idleLocked=true;","  locked=true;idleLocked=true;showroomEpoch++;");
 replace(bridge,"if(!estimateCall||locked||preparing||estimatePending||current.phase","if(!estimateCall||locked||preparing||estimatePending||inquiryPending||inquiryRecovery||current.phase");
 replace(bridge,"  estimatePending=true;\n  try{","  estimatePending=true;const epoch=showroomEpoch;\n  try{");
 replace(bridge,"if(locked||coordinator.state().phase!=='cashier')throw Error('Register locked; check Command Center before retrying');","if(locked||epoch!==showroomEpoch||coordinator.state().phase!=='cashier')throw Error('Register locked; check Command Center before retrying');");
 replace(bridge," return Object.freeze({saveEstimate,manualAdjustment,startShift,handToCustomer,confirmCustomerCompleted,",
 ` function showroomReady(){assertReady();const current=coordinator.state();if(!inquiryCall||locked||preparing||estimatePending||inquiryPending||inquiryRecovery||current.phase!=='cashier'||current.pending)throw Error('Showroom inquiry unavailable');}
 async function preorderStatus(eventId){showroomReady();const epoch=showroomEpoch;const result=await inquiryCall('pos_showroom_preorder_status',{},eventId);showroomReady();if(epoch!==showroomEpoch)throw Error('Register locked');return result}
 async function submitPreorderInquiry(args,eventId){
  showroomReady();
  if(showroomMockEnabled!==true)throw Error('Inquiry submission disabled until durable recovery is verified');
  if(!args||typeof args.p_request_id!=='string'||!UUID.test(args.p_request_id)||!Array.isArray(args.p_items)||!['pickup','shipping'].includes(args.p_fulfillment))throw Error('Invalid inquiry');
  const input={p_request_id:args.p_request_id,p_items:args.p_items,p_fulfillment:args.p_fulfillment,p_name:args.p_name,p_email:args.p_email,p_phone:args.p_phone};
  const epoch=showroomEpoch;inquiryPending=true;
  try{
   const result=await inquiryCall('pos_showroom_submit_inquiry',input,eventId);
   assertReady();if(locked||epoch!==showroomEpoch||coordinator.state().phase!=='cashier'||result.status!=='nonbinding_inquiry'||result.paid!==false||result.reserved!==false)throw Error('Inquiry not verified');
   return result;
  }catch{inquiryRecovery=Object.freeze({request_id:input.p_request_id,operation:'inquiry'});throw Error('Inquiry result unverified; owner recovery required')}
  finally{inquiryPending=false}
 }
 function requireInquiryRecovery(identity){if(identity?.operation==='inquiry'&&UUID.test(identity.request_id||''))inquiryRecovery=Object.freeze({request_id:identity.request_id,operation:'inquiry'});}
 return Object.freeze({preorderStatus,submitPreorderInquiry,requireInquiryRecovery,showroomBusy:()=>!!(estimatePending||inquiryPending||inquiryRecovery),inquiryRecovery:()=>inquiryRecovery,saveEstimate,manualAdjustment,startShift,handToCustomer,confirmCustomerCompleted,`);
 replace(swivel," let employeeHome=null,employeeHomeClock=null;"," let employeeHome=null,employeeHomeClock=null,showroomView=null,showroomHost=null,showroomOpening=false,showroomRevision=0;");
 replace(swivel,"  // All employee-home handlers share the verified-shift guard. Unintegrated\n  // preorder/estimate and adjustment buttons intentionally have no handler.\n  // Integration must wire them here, through homeAction, only after server\n  // authorization and availability are independently verified.","  // All employee-home handlers share the verified-shift guard. Paid preorders remain disabled.");
 replace(swivel,"    try{action();return true}catch(error){status.textContent=error.message||'Action unavailable.';return false}","    if((showroomView||showroomOpening||bridge?.showroomBusy?.())&&action!==lockHome){status.textContent='Close the current showroom action or resolve the outstanding inquiry first.';return false;}\n    try{const result=action();if(result&&typeof result.catch==='function')result.catch(()=>{status.textContent='Showroom action unavailable. Check authorization.'});return true}catch(error){status.textContent=error.message||'Action unavailable.';return false}");
 replace(swivel,"  bind('employee-home-settings',()=>settings(true));",`  bind('employee-home-preorder',()=>openShowroom('preorder',home,status));
  bind('employee-home-estimate',()=>openShowroom('estimate',home,status));
  bind('employee-home-settings',()=>settings(true));`);
 replace(swivel," function hideEmployeeHome(){",` function closeShowroom(){
  showroomRevision++;showroomOpening=false;
  const view=showroomView;showroomView=null;
  try{if(view){if(typeof view.dispose==='function')view.dispose();else view.destroy?.()}}catch{/* Never let a disposal failure prevent the opaque lock. */}
  showroomHost?.remove();showroomHost=null;
  if(employeeHome)employeeHome.querySelector('#employee-home-menu').hidden=false;
 }
 async function openShowroom(kind,home,status){
  if(!canUseRegister()||document.hidden||home.hidden||bridge?.showroomBusy?.()||showroomView||showroomOpening)throw Error('Employee register not ready');
  if((kind==='preorder'&&config.showroomPreviewEnabled!==true)||(kind==='estimate'&&config.showroomEstimateEnabled!==true))throw Error('Showroom test feature disabled');
  // Reject unfinished retail cart rather than silently clearing it.
  api.closeEmployeeSalesViewForHome({preserveUnfinishedCart:false});
  document.body.dataset.employeeHome='true';
  const eventId=api.getShowroomEventId();
  const revision=++showroomRevision;showroomOpening=true;
  const current=()=>revision===showroomRevision&&canUseRegister()&&!home.hidden&&document.body.dataset.employeeHome==='true';
  try{
   let mount,options;
   if(kind==='preorder'){
    const inquiry=window.PersenPOSShowroomInquiry,view=window.PersenPOSPreorderView;
    if(!inquiry||!view||!bridge?.preorderStatus||!inquiry.statusAllowed(await bridge.preorderStatus(eventId)))throw Error('Inquiry unavailable');
    mount=view.mount;options={isAuthorized:current,adapter:config.showroomMockEnabled===true?inquiry.adapter({status:()=>bridge.preorderStatus(eventId),submit:args=>bridge.submitPreorderInquiry(args,eventId),isAuthorized:current}):Object.freeze({inquiryOnly:true}),onExit:()=>closeShowroom(),onRecoveryRequired:identity=>{bridge.requireInquiryRecovery(identity);status.textContent='Inquiry result unverified. Owner recovery required before another sale.'}};
   }else if(kind==='estimate'){
    if(typeof bridge?.saveEstimate!=='function')throw Error('Estimate unavailable');
    const mod=await import('./showroom-estimate-editor.mjs');
    mount=opts=>mod.mountEstimateEditor(opts.host,opts);
    options={canUseRegister:current,saveEstimate:request=>window.PersenPOSSwivel.saveEstimate(request),onClose:()=>closeShowroom()};
   }else throw Error('Unknown showroom action');
   if(!current())throw Error('Employee shift locked');
   showroomHost=document.createElement('div');showroomHost.className='employee-showroom-host';home.append(showroomHost);
   home.querySelector('#employee-home-menu').hidden=true;
   showroomView=mount({host:showroomHost,...options});
  }catch(error){if(revision===showroomRevision)closeShowroom();throw error}
  finally{if(revision===showroomRevision)showroomOpening=false}
 }
 function hideEmployeeHome(){
  closeShowroom();`);
 replace(swivel,"  home.querySelector('#employee-home-settings-panel').hidden=true;\n  home.querySelector('#employee-home-menu').hidden=false;\n  home.hidden=false;","  closeShowroom();\n  home.querySelector('#employee-home-settings-panel').hidden=true;\n  home.querySelector('#employee-home-menu').hidden=false;\n  home.hidden=false;\n  const preorderButton=home.querySelector('#employee-home-preorder'),estimateButton=home.querySelector('#employee-home-estimate');\n  preorderButton.disabled=!(config.showroomPreviewEnabled===true&&window.PersenPOSShowroomInquiry&&window.PersenPOSPreorderView&&bridge?.preorderStatus);\n  preorderButton.querySelector('small').textContent=preorderButton.disabled?'Unavailable':'CI preview · no payment or reservation';\n  estimateButton.disabled=!(config.showroomEstimateEnabled===true&&typeof bridge?.saveEstimate==='function');\n  estimateButton.querySelector('small').textContent=estimateButton.disabled?'Unavailable':'Fresh owner badge + PIN required to save';");
 replace(swivel," function renderIdleLock(reason='idle'){"," function renderIdleLock(reason='idle'){\n  closeShowroom();");
 replace(swivel," function renderCustomerLock(){"," function renderCustomerLock(){\n  closeShowroom();");
 replace(swivel," function renderNextSaleLock(){"," function renderNextSaleLock(){\n  closeShowroom();");
 replace(swivel,"   client:api.secureHandoffClient,","   client:api.secureHandoffClient,\n   showroomMockEnabled:config.showroomMockEnabled===true,");
 replace(build,"JSON.stringify({guestEntryUrl:guestEntry})","JSON.stringify({guestEntryUrl:guestEntry,showroomPreviewEnabled:ciDryRun&&process.env.POS_SHOWROOM_PREVIEW_TEST==='YES',showroomEstimateEnabled:ciDryRun&&process.env.POS_SHOWROOM_ESTIMATE_TEST==='YES',showroomMockEnabled:ciDryRun&&process.env.POS_SHOWROOM_MOCK_TEST==='YES'})");
 replace(build,"'showroom-estimate-editor.mjs','showroom-estimate-model.mjs','showroom-estimate.css'","'showroom-estimate-editor.mjs','showroom-estimate-model.mjs','showroom-estimate.css','preorder-checkout-model.js','preorder-checkout-view.js','preorder-receipt.js','preorder-inquiry-contract.js'");
 replace(build,"['register.js','secure-handoff-browser.js','swivel-mode.js']","['register.js','secure-handoff-browser.js','swivel-mode.js','preorder-checkout-model.js','preorder-checkout-view.js','preorder-receipt.js','preorder-inquiry-contract.js']");
 replace(html,'<script defer src="swivel-mode.js"></script>','<link rel="stylesheet" href="showroom-estimate.css"><script defer src="preorder-checkout-model.js"></script><script defer src="preorder-checkout-view.js"></script><script defer src="preorder-receipt.js"></script><script defer src="preorder-inquiry-contract.js"></script><script defer src="swivel-mode.js"></script>');
 // Update the navigation owner's extracted-handler test to assert the intentional change,
 // not a false regression from expecting showroom buttons to remain disabled forever.
 replace(navTest,"'renderIdleLock','transition',","'renderIdleLock','transition','showroomView','showroomOpening','openShowroom',");
 replace(navTest,"x=>calls.push('overlay:'+x),transition);","x=>calls.push('overlay:'+x),transition,null,false,kind=>calls.push(kind));");
 replace(navTest,"'sales','inventory','settings','settings-back','lock','settings-lock','badge-setup','recover'","'sales','inventory','preorder','estimate','settings','settings-back','lock','settings-lock','badge-setup','recover'");
 replace(navTest,"test('unfinished modules are natively disabled with no executable action',()=>{","test('showroom buttons use guarded handlers and adjustments remain disabled',()=>{");
 replace(navTest,"for(const id of ['preorder','estimate','returns','exchange']){","for(const id of ['returns','exchange']){");
 replace(navTest,"  assert.equal(h.handlers['#employee-home-'+id],undefined);\n }","  assert.equal(h.handlers['#employee-home-'+id],undefined);\n }\n for(const id of ['preorder','estimate']){assert.equal(h.click(id),true);assert.equal(h.calls.at(-1),id)}");
 return Object.fromEntries([...new Set(changes)].map(path=>[path,out[path]]));
}
module.exports={integrate};
if(require.main===module){const fs=require('node:fs'),paths=['pos/register.js','pos/staging-handoff-bridge.cjs','pos/swivel-mode.js','pos/build-pages.mjs','pos/register.html','pos/tests/combined-employee-home.test.cjs'];const input=Object.fromEntries(paths.map(p=>[p,fs.readFileSync(p,'utf8')]));const output=integrate(input);if(process.argv.includes('--apply')){if(process.env.POS_SHOWROOM_DISPOSABLE_TREE!=='YES')throw Error('Apply only in a disposable combined test tree; set POS_SHOWROOM_DISPOSABLE_TREE=YES');for(const [p,s] of Object.entries(output))fs.writeFileSync(p,s);console.log('Integrated showroom files; review diff and run tests before any release.')}else console.log('All integration anchors verified; use --apply on integration worktree only.');}
