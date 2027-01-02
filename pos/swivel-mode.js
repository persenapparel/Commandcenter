'use strict';
/* Staging-only one-swivel customer handoff. The customer runs only in a
 * sandboxed, credential-free frame on the separate commandcenter Pages
 * origin; the authenticated cashier session stays inaccessible at its own
 * origin and is covered by a badge/PIN gate before and after customer use.
 */
(()=>{
 const $=id=>document.getElementById(id);
 const start=$('start'),overlay=$('swivel-overlay'),host=$('swivel-guest-host');
 const shiftDialog=$('swivel-shift-dialog'),shiftForm=$('swivel-shift-form');
 const shiftBadge=$('swivel-badge'),shiftPin=$('swivel-pin'),shiftMessage=$('swivel-shift-message');
 const returnForm=$('swivel-return-form'),returnBadge=$('swivel-return-badge');
 const returnMessage=$('swivel-return-message'),lock=$('swivel-lock');
 const manualLock=$('lock-register');
 const keepCustomer=$('swivel-keep-customer'),resume=$('swivel-resume');
 const workspace=$('workspace'),launch=$('register-launch');
 const api=window.PersenPOSRegister,secure=window.PersenPOSSecureHandoff;
 const config=window.PersenPOSHandoffConfig;
 const production=config?.environment==='production';
 const blocked='Customer handoff is unavailable until the isolated checkout connection is verified. Do not turn this signed-in iPad toward a customer.';
 if(!start||!overlay||!host||!shiftDialog||!shiftForm||!shiftBadge||!shiftPin||
    !returnForm||!returnBadge||!lock||!manualLock||!api||!secure||!config)
  throw Error('Single-iPad POS needs the secured handoff layout.');
 function message(value){api.notice(value)}
 function cashierOrigin(){
  const url=new URL(location.origin),host=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
     url.pathname!=='/'||
     !(production?url.origin==='https://pos.persenapparel.com':
       host==='pos.persenapparel.com'||host==='persen-pos-staging.pages.dev'||host.endsWith('.persen-pos-staging.pages.dev')))
   throw Error('Cashier must run on the approved POS origin');
  return url.origin;
 }
 function guestEntry(value){
  const url=new URL(value),host=url.hostname.toLowerCase();
  const path='/pos-guest/';
  const approved=production?/^[a-f0-9]{8}\.commandcenter-4yg\.pages\.dev$/.test(url.host):
   host==='commandcenter-4yg.pages.dev'||host.endsWith('.commandcenter-4yg.pages.dev');
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||
     ![path,path+'index.html'].includes(url.pathname)||!approved)
   throw Error('Customer frame must use the approved isolated customer origin');
  return url;
 }
 let cashier=null,entry=null,bridge=null,guestFrame=null,transition=false;
 // Owner-approved idle window before the register relocks (was 30 seconds).
 const IDLE_LOCK_MS=120000;
 // The owner can change it in POS Settings (1 to 15 minutes); the default stays 2 minutes.
 function idleLockMs(){const m=Number(window.PersenPOSSettings?.current?.()?.autoLockMinutes);return Number.isInteger(m)&&m>=1&&m<=15?m*60000:IDLE_LOCK_MS}
 let lastActivity=Date.now(),idleDeadlineTimer=null;
 function armIdleDeadline(){
  // The interval remains a fallback for Safari suspension and asynchronous
  // transitions. A one-shot timer also locks at the actual activity deadline,
  // rather than waiting for the next unrelated one-second polling tick.
  if(typeof window.setTimeout!=='function'||typeof window.clearTimeout!=='function')return;
  if(idleDeadlineTimer!==null)window.clearTimeout(idleDeadlineTimer);
  idleDeadlineTimer=null;
  if(!bridge?.state?.().employee)return;
  const remaining=Math.max(0,idleLockMs()-(Date.now()-lastActivity));
  idleDeadlineTimer=window.setTimeout(()=>{
   idleDeadlineTimer=null;
   if(Date.now()-lastActivity<idleLockMs()){armIdleDeadline();return;}
   checkIdle();
  },remaining);
 }
 function markActivity(){lastActivity=Date.now();armIdleDeadline();}
 let employeeHome=null,employeeHomeClock=null,showroom=null;
 // Local cashier-only lifecycle. The release object is frozen OFF; no URL,
 // storage or mutable build toggle grants access to unverified endpoints.
 const showroomBlocked=()=>showroom?.recoveryBlocked()===true||bridge?.state?.().estimateRecoveryRequired===true||bridge?.state?.().estimatePending===true;
 const closeShowroom=()=>{invalidateDocuments();showroom?.close({silent:true});};
 const documentFeatures={estimate:false,invoice:false,preorder:false,paidPreorder:false};
 let documentCheck=0;
 // Owner switches in POS Settings (features.estimates / invoices / preorders). The server keeps its own checks.
 function featureOn(kind){return window.PersenPOSSettings?.current?.()?.features?.[kind+'s']!==false}
 function invalidateDocuments(){
  documentCheck++;
  documentFeatures.estimate=documentFeatures.invoice=false;
  refreshShowroomTiles();
 }
 async function checkDocuments(){
  const check=++documentCheck;
  documentFeatures.estimate=documentFeatures.invoice=false;
  refreshShowroomTiles();
  let flags;
  try{flags=await bridge?.documentAvailability?.()}catch{flags=null}
  if(check!==documentCheck||!employeeHome||employeeHome.hidden||!canUseRegister())return;
  for(const kind of ['estimate','invoice']){
   const switchedOn=featureOn(kind);
   documentFeatures[kind]=flags?.[kind]===true&&switchedOn;
   const label=employeeHome.querySelector('#employee-home-'+kind)?.querySelector?.('small');
   if(label)label.textContent=!switchedOn?'Turned off in Settings':documentFeatures[kind]?(kind==='estimate'?'Create a custom estimate':'Draft invoice · you approve it in Command Center'):'Document service unavailable or recovery required';
  }
  refreshShowroomTiles();
 }
 function refreshShowroomTiles(){
  if(!employeeHome)return;
  for(const kind of ['estimate','invoice'])employeeHome.querySelector('#employee-home-'+kind).disabled=showroom?.available(kind)!==true;
  // Register orders are sold like normal sales (register-orders.js).
  employeeHome.querySelector('#employee-home-preorder').disabled=!globalThis.PersenPOSOrders||!featureOn('preorder');
 }
 const cashierSurfaces=Array.from(document.querySelectorAll('body > main, body > header'));
 function coverCashier(covered){
  for(const surface of cashierSurfaces)surface.inert=covered;
 }
 function state(){return bridge?.state?.().checkout||null}
 function updateEmployeeHomeClock(){
  if(!employeeHomeClock)return;
  employeeHomeClock.textContent=new Intl.DateTimeFormat('en-US',{
   hour:'numeric',minute:'2-digit',weekday:'long'
  }).format(new Date());
 }
 function ensureEmployeeHome(){
  if(employeeHome)return employeeHome;
  if(!workspace||!launch||typeof document.createElement!=='function')return null;
  const home=document.createElement('section');
  home.id='employee-home';home.className='employee-home panel';home.hidden=true;
  home.setAttribute('aria-label','Employee home');
  home.innerHTML=`<div class="employee-home-brand"><img src="assets/brand/soundside-mark.svg" alt="Soundside Print Co. logo" onerror="this.hidden=true"><div><span class="eyebrow">SOUNDSIDE PRINT CO. · EMPLOYEE REGISTER</span><h2 id="employee-home-greeting">Welcome to Soundside Print Co.</h2><p id="employee-home-role" class="employee-home-role"></p></div></div>
   <div class="employee-home-idle"><span aria-hidden="true">❄</span><time id="employee-home-clock"></time><span aria-hidden="true">✦</span></div>
   <p class="employee-home-intro">One register for retail and showroom. Choose your next action.</p>
   <div id="employee-home-menu">
    <div class="employee-home-actions" aria-label="Register actions">
     <button id="employee-home-sales" type="button"><span aria-hidden="true">🛍️</span><strong>Normal Retail Sale</strong><small>Sell available, in-stock products</small></button>
     <button id="employee-home-quote" type="button"><span aria-hidden="true">🧮</span><strong>Quick Quote</strong><small>Price custom printing in seconds</small></button>
     <button id="employee-home-preorder" type="button"><span aria-hidden="true">📦</span><strong>Order · Pickup or Ship</strong><small>Sell it like a sale · prints an order number</small></button>
     <button id="employee-home-estimate" type="button" disabled hidden><span aria-hidden="true">▤</span><strong>Custom Estimates</strong><small>Checking…</small></button>
     <button id="employee-home-invoice" type="button" disabled hidden><span aria-hidden="true">▧</span><strong>Invoice Management</strong><small>Checking…</small></button>
     <button id="employee-home-inventory" type="button"><span aria-hidden="true">⌁</span><strong>Inventory Check</strong><small>Scan without adding to a sale</small></button>
     <button id="employee-home-settings" type="button"><span aria-hidden="true">⚙</span><strong>Register Settings</strong><small>Shift details and register controls</small></button>
     <button id="employee-home-returns" type="button" disabled><span aria-hidden="true">↩</span><strong>Returns / Refunds</strong><small>Owner shift required</small></button>
     <button id="employee-home-exchange" type="button" disabled><span aria-hidden="true">↺</span><strong>Exchange</strong><small>Owner shift required</small></button>
     <button id="employee-home-void" type="button" disabled><span aria-hidden="true">⊘</span><strong>Void a Sale</strong><small>Owner shift required</small></button>
     <button id="employee-home-drawer" type="button" disabled><span aria-hidden="true">💵</span><strong>Open Cash Drawer</strong><small>Owner shift required</small></button>
    </div>
    <div class="employee-home-footer"><button id="employee-home-lock" type="button">🔒 Lock Register</button></div>
   </div>
   <div id="employee-home-showroom-toolbar" class="employee-home-showroom-toolbar" hidden><button id="employee-home-showroom-lock" type="button">🔒 Lock Register</button></div>
   <section id="employee-home-showroom-host" hidden aria-label="Employee showroom"></section>
   <section id="employee-home-settings-panel" class="employee-home-settings-panel" hidden aria-label="Register settings">
    <h3>Register Settings</h3><p id="employee-home-shift-details"></p><p id="employee-home-lock-text">Automatic lock: 2 minutes. The original staff badge is required to unlock during a verified shift.</p>
    <div class="employee-home-settings-actions"><button id="employee-home-settings-back" type="button">← Employee Home</button>
     <button id="employee-home-settings-lock" type="button">🔒 Lock Register</button>
     <button id="employee-home-badge-setup" class="employee-home-badge-setup" type="button" hidden>Manage employee badges (owner only)</button>
     <button id="employee-home-recover" class="employee-home-recover" type="button" hidden>Recover unfinished checkout (owner only)</button>
     <a id="employee-home-pos-settings" class="employee-home-pos-settings" href="settings.html" hidden>⚙ POS Settings: prices, buttons, lock time (owner)</a>
    </div>
   </section>
   <p id="employee-home-status" class="employee-home-status" role="status" aria-live="polite"></p>`;
  if(typeof launch.insertAdjacentElement==='function')launch.insertAdjacentElement('afterend',home);
  else workspace.append(home);
  const status=home.querySelector('#employee-home-status');
  const navigation=window.PersenPOSShowroomNavigation;
  if(navigation){
   const save=request=>bridge.saveEstimate(request),recover=()=>bridge.estimateRecoveryStatus(),ack=request=>bridge.acknowledgeEstimate(request);
   const methodsAvailable=()=>typeof bridge?.saveEstimate==='function'&&typeof bridge?.estimateRecoveryStatus==='function'&&typeof bridge?.acknowledgeEstimate==='function';
   showroom=navigation.create({host:home.querySelector('#employee-home-showroom-host'),
    isAuthorized:()=>!home.hidden&&document.body.dataset.employeeHome==='true'&&!transition&&canUseRegister(),
    isCartClear:()=>api.isShowroomCartClear?.()===true,
    getEstimateSave:()=>methodsAvailable()?save:null,getEstimateRecovery:()=>methodsAvailable()?recover:null,getEstimateAcknowledge:()=>methodsAvailable()?ack:null,
    getPreorderAdapter:()=>null, // Existing checkout view is preview-only until paid/inquiry server routing is verified.
    features:documentFeatures,
    onView:kind=>{if(kind)home.querySelector('.manual-adjustment')?.remove?.();home.querySelector('#employee-home-menu').hidden=!!kind;home.querySelector('#employee-home-showroom-toolbar').hidden=!kind;refreshShowroomTiles();},
    onNotice:msg=>{status.textContent=msg;},
    onEstimateRecoveryRequired:()=>{status.textContent='Document recovery required. Ask the owner to reconcile before another transaction.';},
    onRecoveryRequired:()=>{status.textContent='Preorder recovery required. Ask the owner to reconcile before another transaction.';}
   });
  }
  function adjustmentAuthorized(){
   return !home.hidden&&document.body.dataset.employeeHome==='true'&&!transition&&canUseRegister()&&
    bridge?.state?.().employee?.role==='owner'&&typeof bridge.manualAdjustment==='function'&&
    api.isShowroomCartClear?.()===true&&!showroomBlocked()&&!showroom?.active();
  }
  let drawerBusy=false;
  async function openDrawer(){
   if(drawerBusy)return;
   if(!adjustmentAuthorized()){status.textContent='Unlock an owner shift and clear or reconcile the current order first.';return}
   drawerBusy=true;status.textContent='Opening the cash drawer…';
   try{
    const result=await bridge.manualAdjustment({p_action:'open_drawer'});
    if(!result?.ok)throw Error();
    status.textContent='Drawer request sent to the Epson station. Check the drawer. If it stays shut, use the key.';
   }catch{status.textContent='Could not send the drawer request. Use the key.'}
   finally{drawerBusy=false}
  }
  async function openExchange(){
   if(!adjustmentAuthorized()){status.textContent='Unlock an owner shift and clear or reconcile the current order first.';return}
   home.querySelector('.manual-adjustment')?.remove();
   const form=document.createElement('form');form.className='manual-adjustment panel';
   form.innerHTML='<h3>Exchange one item</h3><label>Original sale <select name="sale" required></select></label><label>Item received <select name="original" required></select></label><label>Replacement <select name="replacement" required></select></label><label><input name="confirmed" type="checkbox" required> I received the original item in sellable condition and handed over the replacement.</label><button type="submit" disabled>Record exchange</button><button type="button">Cancel</button><p role="status"></p>';
   form.onsubmit=event=>event.preventDefault();
   home.append(form);form.scrollIntoView?.({block:'start'});
   const fields=form.elements, submit=form.querySelector('[type=submit]'), feedback=form.querySelector('[role=status]');
   form.querySelector('[type=button]').onclick=()=>form.remove();
   const request=crypto.randomUUID();let revision=0;
   async function selectSale(){
    const version=++revision;submit.disabled=true;fields.confirmed.checked=false;
    fields.original.replaceChildren();fields.replacement.replaceChildren();
    try{
     const {originals,choices}=await bridge.manualAdjustment({p_action:'exchange_options',p_sale:fields.sale.value});
     if(version!==revision)return;
     for(const o of originals)fields.original.add(new Option([o.name,o.color,o.size,(o.unit_cents/100).toFixed(2)].join(' · '),o.stock_id));
     const selectOriginal=()=>{
      fields.replacement.replaceChildren();fields.confirmed.checked=false;
      const o=originals.find(i=>i.stock_id===fields.original.value);
      for(const v of choices.filter(v=>o&&v.id!==o.stock_id&&v.price===o.unit_cents&&v.taxable===o.taxable))fields.replacement.add(new Option([v.name,v.color,v.size,(v.price/100).toFixed(2)].join(' · '),v.id));
      submit.disabled=!fields.replacement.length;feedback.textContent=submit.disabled?'No eligible equal-value replacement.':'';
     };
     fields.original.onchange=selectOriginal;selectOriginal();
    }catch{if(version===revision)feedback.textContent='This sale needs manual review.'}
   }
   try{
    const {sales}=await bridge.manualAdjustment({p_action:'list'});
    for(const s of sales.filter(s=>!s.returned&&s.available===s.total_cents))fields.sale.add(new Option(new Date(s.created_at).toLocaleString()+' · '+(s.total_cents/100).toFixed(2)+' · '+s.id.slice(-8),s.id));
    fields.sale.onchange=selectSale;fields.replacement.onchange=()=>{fields.confirmed.checked=false};
    if(fields.sale.length)await selectSale();else feedback.textContent='No eligible recent sales.';
   }catch{feedback.textContent='Unable to load sales.'}
   form.onsubmit=async event=>{
    event.preventDefault();if(!form.isConnected||!adjustmentAuthorized()||submit.disabled||!fields.confirmed.checked)return;submit.disabled=true;
    try{
     const result=await bridge.manualAdjustment({p_action:'exchange',p_sale:fields.sale.value,p_original:fields.original.value,p_replacement:fields.replacement.value,p_request:request,p_confirmed:true});
     if(!result.ok)throw Error();
     form.remove();status.textContent='Exchange recorded. Both stock quantities were updated.';
    }catch{feedback.textContent='Exchange could not be confirmed. Check stock and retry the same swap.';submit.disabled=false}
   };
  }
  async function openAdjustment(action){
   if(!adjustmentAuthorized()){status.textContent='Unlock an owner shift and clear or reconcile the current order first.';return}
   const refund=action==='refund',voiding=action==='void';
   home.querySelector('.manual-adjustment')?.remove();
   const form=document.createElement('form');
   form.className='manual-adjustment panel';
   form.innerHTML='<h3></h3><label>Scan receipt barcode <input name="receiptCode" autocomplete="off" inputmode="none"></label><button type="button" name="findReceipt">Find receipt</button><label>Original sale <select name="sale" required></select></label><div class="refund-fields"><label>Refund amount ($) <input name="amount" type="number" step="0.01" min="0.01"></label><label>How was the customer repaid? <select name="method"><option value="cash">Cash</option><option value="venmo">Venmo</option><option value="apple_pay">Apple Pay</option></select></label></div><label>Reason <input name="reason" required maxlength="250"></label><label><input name="confirmed" type="checkbox" required> <span></span></label><button type="submit">Record</button> <button type="button">Cancel</button><p role="status"></p>';
   form.onsubmit=event=>event.preventDefault();
   home.append(form);form.scrollIntoView?.({block:'start'});
   if(!voiding){const toggle=document.createElement('button');toggle.type='button';toggle.textContent=refund?'Switch to merchandise return':'Switch to manual refund';toggle.onclick=()=>openAdjustment(refund?'return':'refund');form.prepend(toggle);}
   const fields=form.elements, feedback=form.querySelector('[role=status]');
   const money=cents=>(cents/100).toFixed(2);
   form.querySelector('h3').textContent=voiding?'Void a whole sale':refund?'Record a manual refund':'Record a full-order merchandise return';
   const payName=m=>m==='venmo'?'Venmo':m==='apple_cash'||m==='apple_pay'?'Apple Cash':'cash';
   form.querySelector('.refund-fields').hidden=!refund;
   fields.amount.required=refund;
   const confirmLabel=()=>{fields.confirmed.checked=false;const pick=fields.sale.selectedOptions?.[0];form.querySelector('span').textContent=voiding?(pick?'I got all the items back and gave the customer $'+money(Number(pick.dataset.available))+' back in '+payName(pick.dataset.method)+'.':'Choose the sale first.'):!refund?'I received all merchandise from this sale.':fields.method.value==='cash'?'I took this amount from the cash drawer and handed it to the customer.':'I already sent this amount back via '+fields.method.selectedOptions[0].textContent+'.'};
   confirmLabel();fields.method.onchange=confirmLabel;fields.amount.oninput=confirmLabel;
   form.querySelector('button[type=submit] + button').onclick=()=>form.remove();
   const submit=form.querySelector('[type=submit]');submit.disabled=true;
   const eligible=s=>voiding?!s.returned&&s.available===s.total_cents:refund?s.available>0:!s.returned;
   function addSale(sale){
    const label=new Date(sale.created_at).toLocaleString()+' · $'+money(sale.total_cents)+' · '+sale.payment_method+' · '+sale.id.slice(-8);
    const option=new Option(label,sale.id);option.dataset.available=sale.available;option.dataset.method=sale.payment_method;fields.sale.add(option);
   }
   function selectSale(){
    const selected=fields.sale.selectedOptions[0];
    submit.disabled=!selected;fields.amount.value=selected?money(Number(selected.dataset.available)):'';
    fields.amount.max=fields.amount.value;confirmLabel();
   }
   fields.sale.onchange=selectSale;
   let searching=false;
   async function findReceipt(){
    if(searching)return;
    const digits=fields.receiptCode.value.trim();
    fields.sale.selectedIndex=-1;selectSale();
    if(!/^\d{40}$/.test(digits)){feedback.textContent='Scan the barcode marked Scan for returns.';return}
    const hex=BigInt(digits).toString(16).padStart(32,'0');
    if(hex.length!==32){feedback.textContent='Invalid receipt barcode.';return}
    const id=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
    searching=true;fields.sale.disabled=true;fields.receiptCode.readOnly=true;
    try{
     const {sales}=await bridge.manualAdjustment({p_action:'list',p_sale:id});
     const sale=sales.find(s=>s.id===id&&eligible(s));
     if(!sale){feedback.textContent='No eligible sale found for this receipt.';return}
     if(!Array.from(fields.sale.options).some(o=>o.value===id))addSale(sale);
     fields.sale.value=id;selectSale();feedback.textContent='Receipt found. Review the original sale.';
    }catch{feedback.textContent='Receipt lookup failed. Scan again.'}
    finally{searching=false;fields.sale.disabled=false;fields.receiptCode.readOnly=false;fields.receiptCode.select()}
   }
   try{
    const {sales}=await bridge.manualAdjustment({p_action:'list'});
    for(const sale of sales.filter(eligible))addSale(sale);
   }catch{feedback.textContent='Unable to load recent sales.'}
   selectSale();
   fields.receiptCode.oninput=()=>{fields.sale.selectedIndex=-1;selectSale()};
   fields.receiptCode.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();void findReceipt()}};
   fields.findReceipt.onclick=findReceipt;fields.receiptCode.focus();
   let request=crypto.randomUUID();
   form.onsubmit=async event=>{
    event.preventDefault();if(!form.isConnected||!adjustmentAuthorized()||submit.disabled||!fields.confirmed.checked)return;
    submit.disabled=true;
    try{
     const result=await bridge.manualAdjustment({p_action:voiding?'void':action,p_sale:fields.sale.value,p_request:request,p_amount:refund?Math.round(Number(fields.amount.value)*100):null,p_method:refund?fields.method.value:null,p_reason:fields.reason.value.trim(),p_confirmed:true});
     if(!result.ok)throw Error();
     form.remove();status.textContent=voiding?'Sale voided. Items are back in stock'+(fields.sale.selectedOptions?.[0]?.dataset.method==='cash'?' and the drawer is opening for the cash.':'.'):refund?'Manual refund recorded.':'Full-order return recorded. The items are back in stock.';
    }catch{feedback.textContent='Could not confirm the record. Retry with the same details before issuing any money.';submit.disabled=false}
   };
  }
  // All employee-home handlers share the verified-shift guard. Disabled
  // showroom actions are additionally checked by the canonical navigation.
  function homeAction(action,{ownerOnly=false,allowRecovery=false,allowActive=false}={}){
   return ()=>{
    if(home.hidden||document.body.dataset.employeeHome!=='true'||transition||!canUseRegister()){
     status.textContent='Verified employee shift required.';return false;
    }
    if((!allowRecovery&&showroomBlocked())||(!allowActive&&showroom?.active())){status.textContent='Close or reconcile the showroom transaction first.';return false;}
    if(ownerOnly&&bridge?.state?.().employee?.role!=='owner'){
     status.textContent='Owner approval is required.';return false;
    }
    try{action();return true}catch(error){status.textContent=error.message||'Action unavailable.';return false}
   };
  }
  function bind(id,action,options){
   home.querySelector('#'+id).addEventListener('click',homeAction(action,options));
  }
  function settings(open){
   home.querySelector('.manual-adjustment')?.remove?.();
   home.querySelector('#employee-home-menu').hidden=open;
   home.querySelector('#employee-home-settings-panel').hidden=!open;
   if(open){
    const employee=bridge.state().employee;
    home.querySelector('#employee-home-shift-details').textContent=employee.role==='owner'?'Verified owner shift':'Verified cashier shift';
    const minutes=Math.round(idleLockMs()/60000);
    home.querySelector('#employee-home-lock-text').textContent='Automatic lock: '+minutes+(minutes===1?' minute':' minutes')+'. The original staff badge is required to unlock during a verified shift.';
    home.querySelector('#employee-home-pos-settings').hidden=employee.role!=='owner';
   }
  }
  function lockHome(){
   if(!bridge.lockForIdle())throw Error('The register cannot lock during a checkout transition.');
   settings(false);
   renderIdleLock('manual');
  }
  bind('employee-home-sales',()=>{
   api.openEmployeeMode('sales');hideEmployeeHome();message('Sales register ready. Scan products to start a sale.');
  });
  bind('employee-home-inventory',()=>{
   api.openEmployeeMode('inventory');hideEmployeeHome();message('Inventory Check is ready. Scan a product barcode; nothing will be added to a sale.');
  });
  bind('employee-home-returns',()=>void openAdjustment('return'),{ownerOnly:true});
  bind('employee-home-exchange',()=>void openExchange(),{ownerOnly:true});
  bind('employee-home-void',()=>void openAdjustment('void'),{ownerOnly:true});
  bind('employee-home-drawer',()=>void openDrawer(),{ownerOnly:true});
  bind('employee-home-quote',()=>{
   if(window.PersenPOSSettings?.current?.()?.quickQuote?.enabled===false)throw Error('Quick Quote is turned off in Settings.');
   api.openQuickQuote({beforeAdd:()=>{if(!home.hidden){api.openEmployeeMode('sales');hideEmployeeHome();}}});
  });
  bind('employee-home-estimate',()=>{void showroom?.open('estimate')});
  bind('employee-home-invoice',()=>{void showroom?.open('invoice')});
  bind('employee-home-preorder',()=>{
   const orders=globalThis.PersenPOSOrders;
   if(!orders)throw Error('Orders are unavailable. Reload the register.');
   if(!featureOn('preorder'))throw Error('Orders are turned off in Settings.');
   orders.open({onSaved:()=>{if(!home.hidden){api.openEmployeeMode('sales');hideEmployeeHome();}}});
  });
  bind('employee-home-settings',()=>settings(true),{allowRecovery:true});
  bind('employee-home-settings-back',()=>settings(false),{allowRecovery:true});
  bind('employee-home-lock',lockHome,{allowRecovery:true,allowActive:true});
  bind('employee-home-settings-lock',lockHome,{allowRecovery:true,allowActive:true});
  bind('employee-home-showroom-lock',lockHome,{allowRecovery:true,allowActive:true});
  bind('employee-home-badge-setup',()=>api.openEmployeeBadgeSetup(),{ownerOnly:true});
  bind('employee-home-recover',()=>api.openUnpaidRecoveryDialog(),{ownerOnly:true});
  employeeHome=home;employeeHomeClock=home.querySelector('#employee-home-clock');
  updateEmployeeHomeClock();
  return home;
 }
 function hideEmployeeHome(){
  employeeHome?.querySelector('.manual-adjustment')?.remove?.();
  closeShowroom();
  if(employeeHome){employeeHome.hidden=true;employeeHome.querySelector('#employee-home-settings-panel').hidden=true;employeeHome.querySelector('#employee-home-menu').hidden=false;}
  delete document.body.dataset.employeeHome;
 }
 function showEmployeeHome(employee=bridge?.state?.().employee){
  if(!employee||bridge?.state?.().locked||state()?.phase!=='cashier'||!canUseRegister())return false;
  // Clear the compact Sales layout only after a verified shift, without
  // clearing the cart or bypassing the authorization boundary.
  let prepared;
  try{prepared=api.prepareEmployeeHomeAfterShift()}catch(error){
   message(error.message||'Unable to return to Employee Home.');
   return false;
  }
  const home=ensureEmployeeHome();
  if(!home)return false;
  home.querySelector('.manual-adjustment')?.remove?.();
  closeShowroom();
  home.querySelector('#employee-home-settings-panel').hidden=true;
  home.querySelector('#employee-home-menu').hidden=false;
  home.hidden=false;
  home.querySelector('#employee-home-greeting').textContent='Hello, '+employee.firstName+'!';
  for(const [id,label] of [['returns','Record a return or an already issued refund'],['exchange','Exchange one item of equal value'],['void','Undo a whole sale · items go back in stock'],['drawer','Pops the drawer at the Epson station']]){
   const tile=home.querySelector('#employee-home-'+id);
   tile.disabled=employee.role!=='owner'||typeof bridge.manualAdjustment!=='function';
   tile.querySelector('small').textContent=tile.disabled?'Owner shift required':label;
  }
  home.querySelector('#employee-home-badge-setup').hidden=employee.role!=='owner';
  home.querySelector('#employee-home-recover').hidden=employee.role!=='owner';
  home.querySelector('#employee-home-role').textContent=employee.role==='owner'
   ? 'Verified owner shift · select an action'
   : 'Verified cashier shift · select an action';
  home.querySelector('#employee-home-status').textContent=prepared?.unfinishedCart
   ?'An unfinished cart is preserved. Open Sales and review or clear it before starting a new order.'
   :'Ready for your next action.';
  document.body.dataset.employeeHome='true';
  document.body.dataset.staffRole=employee.role||'cashier';
  void checkDocuments();
  updateEmployeeHomeClock();markActivity();
  return true;
 }
 setInterval(updateEmployeeHomeClock,30000);
 function resetOverlay(){
  returnForm.hidden=true;
  overlay.hidden=true;
  document.body.classList.remove('swivel-customer-active');
  coverCashier(false);
  markActivity();
 }
 function clearGuest({keepLocked=false}={}){
  try{guestFrame?.dispose?.()}catch(_){}
  guestFrame=null;
  host.replaceChildren();
  if(!keepLocked)resetOverlay();
  else{
   overlay.hidden=false;
   lock.hidden=true;
   returnForm.hidden=true;
   document.body.classList.add('swivel-customer-active');
  }
 }
 function renderCustomerLock(){
  employeeHome?.querySelector('.manual-adjustment')?.remove?.();
  closeShowroom();
  coverCashier(true);
  keepCustomer.hidden=false;
  lock.hidden=false;
  returnForm.querySelector('h2').textContent='Cashier access';
  returnForm.querySelector('p').textContent='Turn the iPad back toward the cashier and scan the original staff badge to continue to payment.';
  $('swivel-return-submit').textContent='Resume cashier';
  overlay.hidden=false;
  document.body.classList.add('swivel-customer-active');
  returnForm.hidden=true;
  returnMessage.textContent='';
 }
 function renderNextSaleLock(){
  employeeHome?.querySelector('.manual-adjustment')?.remove?.();
  closeShowroom();
  coverCashier(true);
  keepCustomer.hidden=true;
  clearGuest({keepLocked:true});
  overlay.hidden=false;
  lock.hidden=true;
  document.body.classList.add('swivel-customer-active');
  returnForm.hidden=false;
  returnForm.querySelector('h2').textContent='Soundside Print Co. · Register locked';
  returnForm.querySelector('p').textContent='Thank you! Sale completed. Scan your staff badge to unlock the next order. No PIN required again this shift.';
  $('swivel-return-submit').textContent='Unlock register';
  returnMessage.textContent='Your checkout is finished. Employee badge required for the next sale.';
  returnBadge.value='';
  returnBadge.focus();
 }
 function renderIdleLock(reason='idle'){
  employeeHome?.querySelector('.manual-adjustment')?.remove?.();
  closeShowroom();
  // Close top-layer cashier dialogs before covering the page; a modal
  // dialog otherwise remains above even the highest z-index overlay.
  for(const dialog of document.querySelectorAll('main dialog[open]'))dialog.close();
  if(employeeHome){employeeHome.querySelector('#employee-home-settings-panel').hidden=true;employeeHome.querySelector('#employee-home-menu').hidden=false;}
  coverCashier(true);
  overlay.hidden=false;
  lock.hidden=true;
  returnForm.hidden=false;
  keepCustomer.hidden=true;
  document.body.classList.add('swivel-customer-active');
  returnForm.querySelector('h2').textContent='Soundside Print Co. · Register locked';
  returnForm.querySelector('p').textContent=reason==='manual'
   ?'You locked the register. Your current cart and checkout are preserved. Scan your staff badge to continue.'
   :'The register locked after 2 minutes without activity. Your current order is still here. Scan your staff badge to continue.';
  $('swivel-return-submit').textContent='Unlock register';
  returnMessage.textContent=reason==='manual'
   ?'Register locked by employee. Original badge required to unlock; no PIN needed again this shift.'
   :'Employee badge required. No PIN required again this shift.';
  returnBadge.value='';returnBadge.focus();
 }
 manualLock.addEventListener('click',()=>{
  // Use the same verified gate as the idle lock; never merely hide the UI.
  // Preserve the cart and original employee shift, including a resumed payment.
  if(transition||!bridge?.state?.().employee||document.body.classList.contains('pos-register-closed')){
   message('Open an authorized employee register before locking it.');
   return;
  }
  if(!bridge.lockForIdle()){
   message('The register cannot lock while a checkout or payment transition is in progress.');
   return;
  }
  renderIdleLock('manual');
 });
 function checkIdle(force=false){
  if(showroom?.active()&&!canUseRegister())closeShowroom();
  if(transition||(!force&&Date.now()-lastActivity<idleLockMs()))return false;
  if(!bridge?.lockForIdle())return false;
  renderIdleLock();
  return true;
 }
 // Check elapsed wall time before accepting a tap/scan: Safari can suspend
 // timers in the background. The first returning event must not edit a cart.
 for(const type of ['pointerdown','keydown','input','click']){
  document.addEventListener(type,event=>{
   if(checkIdle()){
    event.preventDefault();event.stopImmediatePropagation();return;
   }
   if(!bridge?.state?.().locked)markActivity();
  },true);
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden)checkIdle(true);else checkIdle();
 });
 window.addEventListener('pageshow',()=>checkIdle());
 setInterval(()=>checkIdle(),1000);
 function ensureFreshGuestFrame(){
  if(guestFrame)return guestFrame;
  cashier=cashierOrigin();
  entry=guestEntry(config.guestEntryUrl);
  guestFrame=secure.createIsolatedGuestFrame({
   window,container:host,cashierOrigin:cashier,guestOrigin:entry.origin,guestEntryUrl:entry.href
  });
  return guestFrame;
 }
 function ensureBridge(){
  if(bridge)return bridge;
  // Employee authentication must not depend on guest iframe availability.
  // Guest origin validation still runs before any customer handoff.
  cashier=cashierOrigin();
  bridge=secure.createStagingHandoffBridge({
   client:api.secureHandoffClient,
   getRegisterId:()=>api.getRegisterId(),
   getStaffCheckoutRequest:()=>api.getStaffCheckoutRequest(),
   lockAndVerifyCashier:async checkoutId=>{
    ensureFreshGuestFrame(); // Validate customer isolation before locking the cashier.
    api.lockHandoffCheckout(checkoutId);
    renderCustomerLock();
    return guestFrame&&entry.origin!==cashier;
   },
   openGuest:async payload=>{
    ensureFreshGuestFrame();
    if(!guestFrame)throw Error('Customer frame is unavailable');
    await guestFrame.open(payload);
   },
   restoreCashier:async payload=>{
    await api.restoreHandoffCheckout(payload);
    resetOverlay();
   },
   unlockRegisterForNextSale:()=>api.reopenRegisterAfterVerifiedBadge(),
   finishAuthoritativeSale:payload=>api.finishHandoffSale(payload),
   clearGuest:async()=>{clearGuest({keepLocked:true});},
   showHome:async()=>{
    await api.showHandoffHome();
    renderNextSaleLock();
   }
  });
  return bridge;
 }
 function canUseRegister(){
  const current=bridge?.state?.();
  return !!current?.employee&&!current.locked&&current.checkout?.phase==='cashier'&&
   !current.checkout.pending&&Date.parse(current.employee.expiresAt)>Date.now();
 }
 // An old checkout is not a badge failure. Require the existing owner-only
 // recovery action instead of starting a new shift above unpaid customer data.
 function showBlockedCheckout(blocker){
  if(shiftDialog.open)shiftDialog.close();
  shiftBadge.value='';shiftPin.value='';
  const employee=bridge?.state?.().employee;
  if(blocker==='unpaid_checkout'&&(!employee||employee.role==='owner')){
   message('SHIFT-RECOVERY: An unfinished unpaid checkout needs owner review before another sale.');
   api.openUnpaidRecoveryDialog();
  }else{
   message(blocker==='paid_checkout'||blocker==='pending_payment'
    ?'SHIFT-PAYMENT: An earlier payment or Finish Order needs owner review before opening a new shift.'
    :'SHIFT-RECOVERY: Only the owner may recover an unfinished checkout.');
  }
 }
 function openShiftDialog(){
  if(!api.ready())return message('Sign in as the owner before starting your employee shift.');
  const blocker=api.employeeHomeBlocker();
  if(blocker)return showBlockedCheckout(blocker);
  const employee=bridge?.state?.().employee;
  if(employee){
   if(showEmployeeHome(employee)){
    if(shiftDialog.open)shiftDialog.close();
    return message('Hello, '+employee.firstName+'! Continue your verified shift.');
   }
   return message('SHIFT-HOME: A verified employee shift exists, but Employee Home is unavailable.');
  }
  shiftMessage.textContent='';
  shiftBadge.value='';shiftPin.value='';
  if(typeof shiftDialog.showModal!=='function')return message(blocked);
  if(!shiftDialog.open)shiftDialog.showModal();
  shiftBadge.focus();
 }
 async function handToCustomer(){
  if(transition)return;
  if(showroom?.active()||showroomBlocked())return message('Resolve the showroom transaction before customer checkout.');
  transition=true;start.disabled=true;
  try{
   // The previous customer's frame was destroyed after the verified sale.
   // Always prepare a fresh, credential-free frame for each next order.
   ensureFreshGuestFrame();
   const active=ensureBridge();
   await active.handToCustomer();
   message('Customer checkout is ready. Turn the iPad toward the customer.');
  }catch(_){
   const phase=state()?.phase;
   if(phase!=='locked')clearGuest();
   else{
    overlay.hidden=false;
    document.body.classList.add('swivel-customer-active');
    coverCashier(true);
    lock.hidden=true;keepCustomer.hidden=true;
    returnForm.hidden=false;
    returnForm.querySelector('h2').textContent='Customer checkout could not start';
    returnForm.querySelector('p').textContent='Return the iPad to the owner. Reload the register and select Open Register to review any unfinished checkout.';
    returnBadge.disabled=true;$('swivel-return-submit').disabled=true;
    returnMessage.textContent='Payment has not been authorized. This screen cannot resume the order with a badge.';
   }
   message(phase==='cashier'
    ?'Check your cart and discount, then retry Hand to Customer. Only the owner badge can give a discount.'
    :'Secure customer handoff could not start. The cashier screen remains locked.');
  }finally{
   transition=false;start.disabled=false;
  }
 }
 start.onclick=()=>{
  const blocker=api.employeeHomeBlocker();
  if(blocker)return showBlockedCheckout(blocker);
  if(!bridge?.state?.().employee)return openShiftDialog();
  void handToCustomer();
 };
 shiftForm.addEventListener('submit',async event=>{
  event.preventDefault();
  if(transition)return;
  const blocker=api.employeeHomeBlocker();
  if(blocker)return showBlockedCheckout(blocker);
  const existing=bridge?.state?.().employee;
  if(existing){
   if(showEmployeeHome(existing)){
    if(shiftDialog.open)shiftDialog.close();
    return message('Hello, '+existing.firstName+'! Continue your verified shift.');
   }
   shiftMessage.textContent='SHIFT-HOME: A verified shift exists, but Employee Home could not open. Do not re-enroll your badge.';
   return;
  }
  const badge=shiftBadge.value.trim(),pin=shiftPin.value;
  if(!badge||!pin){shiftMessage.textContent='Scan a badge and enter the staff PIN.';return}
  transition=true;shiftMessage.textContent='Verifying staff access…';
  let step='setup';
  try{
   const active=ensureBridge();
   step='verification';
   const employee=await active.startShift({badge,pin});
   step='home';
   shiftBadge.value='';shiftPin.value='';
   shiftMessage.textContent='';
   // In case a checkout appeared during the async badge verification, the
   // signed-in owner can recover it without ever opening cashier controls.
   const pending=api.employeeHomeBlocker();
   if(pending){
    showBlockedCheckout(pending);
    transition=false;
    return;
   }
   if(!showEmployeeHome(employee))throw Error('Employee home is unavailable');
   shiftDialog.close();
   markActivity();
   message('Hello, '+employee.firstName+'! Choose your next register action.');
   transition=false;refreshShowroomTiles();
  }catch(error){
   shiftBadge.value='';shiftPin.value='';
   // Never display or log badge/PIN values or raw server errors.
   // Distinct codes let the owner report a failure without revealing secrets.
   const reason=String(error?.message||'');
   shiftMessage.textContent=step==='setup'
    ?'SHIFT-SETUP: Secure POS sign-in could not initialize. Your badge was not checked.'
    :step==='home'
     ?'SHIFT-HOME: Badge sign-in succeeded, but the employee home did not open. Refresh the register.'
     :reason.includes('Register is not ready')
      ?'SHIFT-REGISTER: The register is not ready for employee sign-in.'
      :reason==='Invalid employee credentials'
       ?'SHIFT-FORMAT: Scanned badge or PIN format was not accepted. Do not re-enroll your badge.'
       :reason.includes('Staff access was not verified')
        ?'SHIFT-DENIED: The sign-in server rejected the badge/PIN. After 5 wrong tries, badge sign-in pauses for 15 minutes. Do not re-enroll your badge.'
        :'SHIFT-CONNECTION: The staff sign-in service could not finish the request. Your credentials were not changed.';
   transition=false;
  }
 });
 $('swivel-shift-cancel').onclick=()=>{shiftBadge.value='';shiftPin.value='';shiftMessage.textContent='';shiftDialog.close();};
 lock.onclick=async()=>{
  const active=bridge;
  if(!active)return message(blocked);
  try{
   const phase=state()?.phase;
   if(phase==='guest')await active.confirmCustomerCompleted();
   if(state()?.phase==='customer_complete')active.requireBadge();
   if(state()?.phase!=='locked')throw Error('Customer checkout is not ready to return');
   returnForm.hidden=false;
   returnMessage.textContent='Customer information is saved. Scan the original staff badge to continue.';
   returnBadge.value='';returnBadge.focus();
  }catch(_){
   returnMessage.textContent='The customer has not finished yet. Leave the iPad with the customer, or check the customer screen.';
  }
 };
 returnForm.addEventListener('submit',async event=>{
  event.preventDefault();
  if(transition)return;
  const badge=returnBadge.value.trim();
  if(!badge){returnMessage.textContent='Scan the original staff badge to continue.';return}
  transition=true;returnMessage.textContent='Verifying badge…';
  try{
   if(bridge?.state?.().idleLocked){
    const verified=await bridge.unlockIdle(badge);
    returnBadge.value='';
    resetOverlay();
    api.refreshExternalApprovalUI?.();
    // Recheck authenticated document availability after a register lock.
    if(employeeHome&&!employeeHome.hidden&&document.body.dataset.employeeHome==='true'&&state()?.phase==='cashier')void checkDocuments();
    message('Hello, '+verified.firstName+'! Continue your current order.');
   }else if(state()?.phase==='home'&&bridge?.state?.().locked){
    const verified=await bridge.unlockNextSale(badge);
    if(!showEmployeeHome(bridge?.state?.().employee))
     throw Error('Employee home is unavailable');
    returnBadge.value='';
    resetOverlay();
    message('Hello, '+verified.firstName+'! Choose your next action.');
   }else{
    await bridge.resumeWithBadge(badge);
    api.refreshExternalApprovalUI?.();
    returnBadge.value='';
    message('Cashier resumed. Confirm cash only after you receive it.');
   }
  }catch(_){
   returnBadge.value='';
   returnMessage.textContent='Badge was not authorized for this checkout.';
  }finally{transition=false;refreshShowroomTiles()}
 });
 keepCustomer.onclick=()=>{returnForm.hidden=true;returnMessage.textContent='';};
 if(resume)resume.hidden=true;
 document.body.dataset.checkoutDeviceMode='swivel';
 const hint=document.querySelector('.live-cart-hint');
 if(hint)hint.textContent='Sign in with your staff badge and PIN, scan products, then select Hand to Customer.';
 resetOverlay();
 window.PersenPOSSwivel=Object.freeze({
  mode:()=> 'swivel',
  canUseRegister,
  showroomBlocksRetail:()=>showroom?.active()===true||showroomBlocked(),
  employee:()=>bridge?.state?.().employee||null,
  showEmployeeHome:()=>showEmployeeHome(),
  // Quick Quote -> estimate: opens the estimate screen on Employee Home with the quote's items filled in.
  estimateAvailable:()=>canUseRegister()&&documentFeatures.estimate===true&&featureOn('estimate')&&api.isShowroomCartClear?.()===true&&!showroomBlocked()&&showroom?.active()!==true,
  openEstimate:async prefill=>{
   if(!canUseRegister()||documentFeatures.estimate!==true||!featureOn('estimate')||api.isShowroomCartClear?.()!==true||showroomBlocked()||showroom?.active())return false;
   if(employeeHome?.hidden)showEmployeeHome();
   if(employeeHome)employeeHome.querySelector('#employee-home-settings-panel').hidden=true,employeeHome.querySelector('#employee-home-menu').hidden=false;
   return await showroom?.open('estimate',{prefill})===true;
  },
  requestRegisterOpen:openShiftDialog,
  active:()=>!!state(),
  ownsCheckout:checkoutId=>state()?.checkoutId===checkoutId&&state()?.phase==='payment',
  recordCash:payment=>{
   const pending=state();
   if(!bridge||!pending||pending.phase!=='payment'||!pending.checkoutId)
    throw Error('Secure cashier payment is unavailable');
   return bridge.recordCash({checkoutId:pending.checkoutId,payment});
  },
  finishSale:payment=>bridge?.finishSale(payment)
 });
})();
