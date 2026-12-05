// Standalone estimate editor. The register owner must mount it only inside its authenticated cashier view.
import {normalizeEstimate,parseMoney} from './showroom-estimate-model.mjs';

// A manual, customer-facing copy only after the server confirms an Estimate.
// Never include approval credentials or invoke payment, drawer or queue RPCs.
export function formatConfirmedEstimateCopy(estimate,answer){
 const e=normalizeEstimate(estimate);
 if(answer?.document_type!=='Estimate'||!/^EST-POS-[A-F0-9]{48}$/.test(answer.invoice_number||'')||answer.total_cents!==e.total_cents)throw Error('Confirmed estimate required');
 const money=n=>'(host,{canUseRegister,saveEstimate,loadRecovery,acknowledgeEstimate,onClose=()=>{},allowDraftInvoice=false,documentKind='Estimate'}){
 if(!(host instanceof HTMLElement)||typeof canUseRegister!=='function'||typeof saveEstimate!=='function'||typeof loadRecovery!=='function'||typeof acknowledgeEstimate!=='function'||!canUseRegister())throw Error('Unlocked employee register required');
 const invoiceOnly=documentKind==='Invoice';
 if(!['Estimate','Invoice'].includes(documentKind)||(invoiceOnly&&!allowDraftInvoice))throw Error('Document view unavailable');
 const root=document.createElement('section');root.className='showroom-estimate';host.replaceChildren(root);
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b};
 const field=(parent,label,type='text',value='',max=300)=>{const l=el('label',label),i=el('input');i.type=type;i.value=value;i.maxLength=max;if(type==='text'&&label.includes('$'))i.inputMode='decimal';l.append(i);parent.append(l);return i};
 let closed=false,busy=false,pending=null,saved=null,attempted=false,recoveryReady=false,recovery=null,printWindow=null;
 const head=el('div');head.className='estimate-head';const heading=el('h2',invoiceOnly?'Invoice management · create draft':'Custom estimate'),kindLabel=el('strong',invoiceOnly?'DRAFT INVOICE — NOT PAID':'ESTIMATE — NOT PAID');head.append(heading,kindLabel);root.append(head);
 if(invoiceOnly)root.append(el('p','Create an unsigned invoice draft. Existing invoice lookup, conversion, signatures, sending and payments must be handled in Command Center until verified register management is available.'));
 const form=el('form');form.addEventListener('submit',e=>e.preventDefault());root.append(form);
 const contact=el('div');contact.className='estimate-grid';form.append(contact);
 const name=field(contact,'Customer name','text','',150),phone=field(contact,'Phone','tel','',40),email=field(contact,'Email','email','',250);
 const rows=el('div');form.append(rows);let items=[];
 const status=el('p');status.setAttribute('role','status');const total=el('strong','Total: —');
 function allowed(){if(closed||!canUseRegister()){destroy();return false}return true}
 function read(){return normalizeEstimate({customer_name:name.value,customer_phone:phone.value,customer_email:email.value,shipping_cents:parseMoney(shipping.value),items:items.map(i=>({name:i.name.value,description:i.description.value,size:i.size.value,design:i.design.value,qty:Number(i.qty.value),unit_cents:parseMoney(i.unit.value)}))})}
 function preview(){if(!allowed()||busy||pending||saved)return;try{const subtotal=items.reduce((n,i)=>{const q=Number(i.qty.value);if(!Number.isSafeInteger(q)||q<1||q>999)throw Error('quantity');return n+q*parseMoney(i.unit.value)},0);const cents=subtotal+parseMoney(shipping.value);total.textContent=cents<=100000000?'Total: $'+(cents/100).toFixed(2):'Total exceeds limit'}catch{total.textContent='Total: —'}}
 function add(){if(!allowed()||busy||pending||saved||items.length>=40)return;const row=el('fieldset');row.className='estimate-grid';row.append(el('legend','Product / size'));
  const i={name:field(row,'Product name','text','',160),description:field(row,'Description'),size:field(row,'Size','text','',80),design:field(row,'Design notes'),qty:field(row,'Quantity','number','1'),unit:field(row,'Unit price ($)','text','0.00')};i.qty.min='1';i.qty.max='999';i.qty.step='1';
  row.append(button('Remove item',()=>{if(!allowed()||busy||pending||saved||items.length<=1)return;items=items.filter(x=>x!==i);row.remove();preview()}));items.push(i);rows.append(row);preview()}
 const addButton=button('+ Add item / size',add);form.append(addButton);
 const shipping=field(form,'Shipping ($)','text','0.00');form.append(total,status);
 const approval=el('fieldset');approval.className='estimate-grid';approval.hidden=true;approval.append(el('legend','Owner approval for this exact document'));
 const badge=field(approval,'Owner badge','password','',256),pin=field(approval,'Owner PIN','password','',128);
 badge.autocomplete='off';pin.autocomplete='off';pin.inputMode='numeric';
 approval.append(el('p','Owner: review the customer, every item, shipping and total before approving. Approval is not reused for another estimate.'));
 root.append(approval);
 const actions=el('div');actions.className='estimate-actions';root.append(actions);
 const saveButton=button('Review estimate',()=>review(false,false)),printButton=button('Review estimate & print',()=>review(true,false)),emailButton=button('Review estimate & email',()=>review(false,true)),bothButton=button('Review, print & email',()=>review(true,true));
 const invoiceButton=button('Review draft invoice',()=>review(false,false,'Invoice'));invoiceButton.hidden=!allowDraftInvoice;
 if(invoiceOnly)for(const b of [saveButton,printButton,emailButton,bothButton])b.hidden=true;
 const reviewButtons=[saveButton,printButton,emailButton,bothButton,invoiceButton];
 const disableReview=on=>reviewButtons.forEach(b=>b.disabled=on);
 const editButton=button('Edit before approval',()=>{if(!allowed()||busy||attempted||saved)return;badge.value='';pin.value='';pending=null;heading.textContent=invoiceOnly?'Invoice management · create draft':'Custom estimate';kindLabel.textContent=invoiceOnly?'DRAFT INVOICE — NOT PAID':'ESTIMATE — NOT PAID';approval.hidden=confirmButton.hidden=editButton.hidden=true;disableReview(false);freeze(false);status.textContent='';preview()});
 const confirmButton=button('Owner: approve & save',()=>void submit());confirmButton.hidden=editButton.hidden=true;
 const close=button('Close',()=>{if(busy)return;if((attempted&&!saved)||recovery||saved){status.textContent='Resolve or acknowledge this estimate before closing. Locking the register remains available.';return}destroy();onClose()});
 const acknowledgeButton=button('Acknowledge saved document',()=>void acknowledge());acknowledgeButton.hidden=true;
 const copyButton=button('Print saved estimate copy',printCopy);copyButton.hidden=true;
 const recoveryButton=button('Check recovery status',()=>void checkRecovery());recoveryButton.hidden=true;
 actions.append(...reviewButtons,editButton,confirmButton,copyButton,acknowledgeButton,recoveryButton,close);
 function freeze(on){for(const control of form.querySelectorAll('input,button'))control.disabled=on;}
 function review(print,email,kind='Estimate'){
  if(!allowed()||!recoveryReady||recovery||busy||pending||saved)return;
  try{
   if((kind==='Invoice'&&!allowDraftInvoice)||(invoiceOnly&&kind!=='Invoice'))return;
   pending={request_id:crypto.randomUUID(),estimate:read(),print,email,...(kind==='Invoice'?{document_kind:kind}:{})};
   heading.textContent=kind==='Invoice'?'Draft invoice':'Custom estimate';kindLabel.textContent=kind==='Invoice'?'DRAFT INVOICE — NOT PAID':'ESTIMATE — NOT PAID';
   freeze(true);disableReview(true);
   badge.value='';pin.value='';approval.hidden=confirmButton.hidden=editButton.hidden=false;
   total.textContent='Total: $'+(pending.estimate.total_cents/100).toFixed(2);
   confirmButton.textContent=kind==='Invoice'?'Owner: approve & save draft invoice':print&&email?'Owner: approve, save, print & email':email?'Owner: approve, save & email':print?'Owner: approve, save & queue print':'Owner: approve & save';
   status.textContent=kind==='Invoice'?'Draft only. Both invoice agreement signatures are required before sending or collecting payment.':'Details locked for owner review. Confirm customer, items, shipping and total.';
   badge.focus();
  }catch{pending=null;status.textContent='Check the customer details and item amounts.'}
 }
 async function submit(){if(!allowed()||busy||saved||!pending)return;
  let owner_badge=badge.value.trim(),owner_pin=pin.value;
  badge.value='';pin.value='';
  if(owner_badge.length<8||owner_badge.length>256||owner_pin.length<6||owner_pin.length>128){status.textContent='Owner badge and PIN are required for each estimate.';return}
  try{
   attempted=true;busy=true;editButton.disabled=confirmButton.disabled=close.disabled=badge.disabled=pin.disabled=true;status.textContent='Verifying owner approval and saving estimate…';
   const promise=saveEstimate({...pending,owner_badge,owner_pin});owner_badge=owner_pin='';
   const answer=await promise;
   if(!allowed())return;
   if(!answer||answer.document_type!==(pending.document_kind||'Estimate')||typeof answer.invoice_number!=='string'||!answer.invoice_number||answer.total_cents!==pending.estimate.total_cents)throw Error('Save not confirmed');
   saved=answer;acknowledgeButton.hidden=false;copyButton.hidden=answer.document_type!=='Estimate';status.textContent='Saved '+answer.invoice_number+(pending.print?(answer.print_queued?' · Print queued':' · Print not confirmed; check printer queue before printing a copy'):'')+(pending.email?(answer.email_submitted?' · Email submitted (delivery not verified)':' · Email not confirmed; check Command Center before resending'):'')+(answer.document_type==='Invoice'?' · DRAFT — NOT PAID. Complete both agreement signatures in Command Center before sending or payment.':' · NOT PAID · Track at https://persenapparel.com/track-estimate');
  }catch{if(!closed){status.textContent=pending?'Approval or save not confirmed. Re-enter owner badge and PIN, retry the same action; do not create a second estimate.':'Check the customer details and item amounts.'}}
  finally{owner_badge=owner_pin='';busy=false;if(!closed){confirmButton.disabled=badge.disabled=pin.disabled=!!saved;close.disabled=false;}}
 }
 function closePrintWindow(){if(printWindow){try{printWindow.close()}catch{}printWindow=null;}}
 function printCopy(){
  if(!allowed()||busy||!pending||saved?.document_type!=='Estimate')return;
  if(pending.print&&!window.confirm('Check the Epson printer and queue first. Print a separate copy only if needed?'))return;
  try{
   const content=formatConfirmedEstimateCopy(pending.estimate,saved);
   closePrintWindow();
   const popup=window.open('','_blank','popup');
   if(!popup)throw Error('Print window blocked');
   printWindow=popup;popup.opener=null;
   popup.document.title='Persen Apparel estimate';
   const paper=popup.document.createElement('pre');
   paper.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;font:14px monospace;color:#000;background:#fff;margin:12px';
   paper.textContent=content;
   popup.document.body.replaceChildren(paper);
   popup.addEventListener('afterprint',()=>{if(printWindow===popup)closePrintWindow()},{once:true});
   if(!allowed()){closePrintWindow();return;}
   popup.focus();popup.print();
  }catch{closePrintWindow();if(!closed)status.textContent='Saved '+saved.invoice_number+' · Browser print unavailable. Locate this estimate in Command Center and print there. Do not create another estimate.';}
 }
 async function checkRecovery(){
  if(!allowed()||busy||pending||saved)return;
  busy=true;recoveryReady=false;disableReview(true);freeze(true);status.textContent='Checking unresolved estimates…';recoveryButton.disabled=true;
  try{
   const r=await loadRecovery();if(!allowed())return;
   if(!r||!['clear','owner_required','uncertain','confirmed'].includes(r.state))throw Error('Recovery unavailable');
   recovery=r.state==='clear'?null:r;
   recoveryReady=!recovery;recoveryButton.hidden=!recovery;acknowledgeButton.hidden=r.state!=='confirmed';
   if(recovery)status.textContent=r.state==='confirmed'?'Recovered saved estimate '+r.invoice_number+' — acknowledge before continuing.':r.state==='owner_required'?'An earlier estimate requires owner reconciliation.':'Unresolved estimate '+(r.invoice_number||r.request_id||'')+' — do not create another; owner reconciliation required.';
   else{status.textContent='';freeze(false);disableReview(false);preview();}
  }catch{if(!closed){status.textContent='Recovery check failed. New estimates remain blocked.';recoveryButton.hidden=false;}}
  finally{busy=false;recoveryButton.disabled=false;}
 }
 async function acknowledge(){
  if(!allowed()||busy)return;
  const r=saved?{request_id:pending.request_id,invoice_number:saved.invoice_number}:recovery;
  if(!r||(!saved&&r.state!=='confirmed'))return;
  busy=true;acknowledgeButton.disabled=true;
  try{
   if(await acknowledgeEstimate({request_id:r.request_id,invoice_number:r.invoice_number})!==true)throw Error('Not confirmed');
   if(!allowed())return;destroy();onClose();
  }catch{if(!closed){status.textContent='Acknowledgement not confirmed. Retry; do not create a duplicate estimate.';}}
  finally{busy=false;acknowledgeButton.disabled=false;}
 }
 function destroy(){if(closed)return;closed=true;closePrintWindow();clearInterval(timer);badge.value='';pin.value='';for(const control of form.querySelectorAll('input'))control.value='';root.replaceChildren();root.remove();items=[];pending=null;saved=null;}
 form.addEventListener('input',preview);const timer=setInterval(()=>{if(!canUseRegister())destroy()},100);add();void checkRecovery();
 return Object.freeze({destroy});
}
+(n/100).toFixed(2);
 return ['PERSEN APPAREL','ESTIMATE — NOT PAID',answer.invoice_number,'persenapparel.com','',
 e.customer_name,e.customer_email,e.customer_phone,'',
 ...e.items.flatMap(i=>[i.name,...(i.description?[i.description]:[]),...(i.size?['Size: '+i.size]:[]),...(i.design?['Design: '+i.design]:[]),i.qty+' × '+money(i.unit_cents)+' = '+money(i.line_cents),'']),
 'Subtotal: '+money(e.subtotal_cents),'Shipping: '+money(e.shipping_cents),'TOTAL ESTIMATE: '+money(e.total_cents),'',
 'No payment has been collected.','Track with email verification:','https://persenapparel.com/track-estimate'].join('\n');
}

export function mountEstimateEditor(host,{canUseRegister,saveEstimate,loadRecovery,acknowledgeEstimate,onClose=()=>{},allowDraftInvoice=false,documentKind='Estimate'}){
 if(!(host instanceof HTMLElement)||typeof canUseRegister!=='function'||typeof saveEstimate!=='function'||typeof loadRecovery!=='function'||typeof acknowledgeEstimate!=='function'||!canUseRegister())throw Error('Unlocked employee register required');
 const invoiceOnly=documentKind==='Invoice';
 if(!['Estimate','Invoice'].includes(documentKind)||(invoiceOnly&&!allowDraftInvoice))throw Error('Document view unavailable');
 const root=document.createElement('section');root.className='showroom-estimate';host.replaceChildren(root);
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b};
 const field=(parent,label,type='text',value='',max=300)=>{const l=el('label',label),i=el('input');i.type=type;i.value=value;i.maxLength=max;if(type==='text'&&label.includes('$'))i.inputMode='decimal';l.append(i);parent.append(l);return i};
 let closed=false,busy=false,pending=null,saved=null,attempted=false,recoveryReady=false,recovery=null;
 const head=el('div');head.className='estimate-head';const heading=el('h2',invoiceOnly?'Invoice management · create draft':'Custom estimate'),kindLabel=el('strong',invoiceOnly?'DRAFT INVOICE — NOT PAID':'ESTIMATE — NOT PAID');head.append(heading,kindLabel);root.append(head);
 if(invoiceOnly)root.append(el('p','Create an unsigned invoice draft. Existing invoice lookup, conversion, signatures, sending and payments must be handled in Command Center until verified register management is available.'));
 const form=el('form');form.addEventListener('submit',e=>e.preventDefault());root.append(form);
 const contact=el('div');contact.className='estimate-grid';form.append(contact);
 const name=field(contact,'Customer name','text','',150),phone=field(contact,'Phone','tel','',40),email=field(contact,'Email','email','',250);
 const rows=el('div');form.append(rows);let items=[];
 const status=el('p');status.setAttribute('role','status');const total=el('strong','Total: —');
 function allowed(){if(closed||!canUseRegister()){destroy();return false}return true}
 function read(){return normalizeEstimate({customer_name:name.value,customer_phone:phone.value,customer_email:email.value,shipping_cents:parseMoney(shipping.value),items:items.map(i=>({name:i.name.value,description:i.description.value,size:i.size.value,design:i.design.value,qty:Number(i.qty.value),unit_cents:parseMoney(i.unit.value)}))})}
 function preview(){if(!allowed()||busy||pending||saved)return;try{const subtotal=items.reduce((n,i)=>{const q=Number(i.qty.value);if(!Number.isSafeInteger(q)||q<1||q>999)throw Error('quantity');return n+q*parseMoney(i.unit.value)},0);const cents=subtotal+parseMoney(shipping.value);total.textContent=cents<=100000000?'Total: $'+(cents/100).toFixed(2):'Total exceeds limit'}catch{total.textContent='Total: —'}}
 function add(){if(!allowed()||busy||pending||saved||items.length>=40)return;const row=el('fieldset');row.className='estimate-grid';row.append(el('legend','Product / size'));
  const i={name:field(row,'Product name','text','',160),description:field(row,'Description'),size:field(row,'Size','text','',80),design:field(row,'Design notes'),qty:field(row,'Quantity','number','1'),unit:field(row,'Unit price ($)','text','0.00')};i.qty.min='1';i.qty.max='999';i.qty.step='1';
  row.append(button('Remove item',()=>{if(!allowed()||busy||pending||saved||items.length<=1)return;items=items.filter(x=>x!==i);row.remove();preview()}));items.push(i);rows.append(row);preview()}
 const addButton=button('+ Add item / size',add);form.append(addButton);
 const shipping=field(form,'Shipping ($)','text','0.00');form.append(total,status);
 const approval=el('fieldset');approval.className='estimate-grid';approval.hidden=true;approval.append(el('legend','Owner approval for this exact document'));
 const badge=field(approval,'Owner badge','password','',256),pin=field(approval,'Owner PIN','password','',128);
 badge.autocomplete='off';pin.autocomplete='off';pin.inputMode='numeric';
 approval.append(el('p','Owner: review the customer, every item, shipping and total before approving. Approval is not reused for another estimate.'));
 root.append(approval);
 const actions=el('div');actions.className='estimate-actions';root.append(actions);
 const saveButton=button('Review estimate',()=>review(false,false)),printButton=button('Review estimate & print',()=>review(true,false)),emailButton=button('Review estimate & email',()=>review(false,true)),bothButton=button('Review, print & email',()=>review(true,true));
 const invoiceButton=button('Review draft invoice',()=>review(false,false,'Invoice'));invoiceButton.hidden=!allowDraftInvoice;
 if(invoiceOnly)for(const b of [saveButton,printButton,emailButton,bothButton])b.hidden=true;
 const reviewButtons=[saveButton,printButton,emailButton,bothButton,invoiceButton];
 const disableReview=on=>reviewButtons.forEach(b=>b.disabled=on);
 const editButton=button('Edit before approval',()=>{if(!allowed()||busy||attempted||saved)return;badge.value='';pin.value='';pending=null;heading.textContent=invoiceOnly?'Invoice management · create draft':'Custom estimate';kindLabel.textContent=invoiceOnly?'DRAFT INVOICE — NOT PAID':'ESTIMATE — NOT PAID';approval.hidden=confirmButton.hidden=editButton.hidden=true;disableReview(false);freeze(false);status.textContent='';preview()});
 const confirmButton=button('Owner: approve & save',()=>void submit());confirmButton.hidden=editButton.hidden=true;
 const close=button('Close',()=>{if(busy)return;if((attempted&&!saved)||recovery||saved){status.textContent='Resolve or acknowledge this estimate before closing. Locking the register remains available.';return}destroy();onClose()});
 const acknowledgeButton=button('Acknowledge saved document',()=>void acknowledge());acknowledgeButton.hidden=true;
 const recoveryButton=button('Check recovery status',()=>void checkRecovery());recoveryButton.hidden=true;
 actions.append(...reviewButtons,editButton,confirmButton,acknowledgeButton,recoveryButton,close);
 function freeze(on){for(const control of form.querySelectorAll('input,button'))control.disabled=on;}
 function review(print,email,kind='Estimate'){
  if(!allowed()||!recoveryReady||recovery||busy||pending||saved)return;
  try{
   if((kind==='Invoice'&&!allowDraftInvoice)||(invoiceOnly&&kind!=='Invoice'))return;
   pending={request_id:crypto.randomUUID(),estimate:read(),print,email,...(kind==='Invoice'?{document_kind:kind}:{})};
   heading.textContent=kind==='Invoice'?'Draft invoice':'Custom estimate';kindLabel.textContent=kind==='Invoice'?'DRAFT INVOICE — NOT PAID':'ESTIMATE — NOT PAID';
   freeze(true);disableReview(true);
   badge.value='';pin.value='';approval.hidden=confirmButton.hidden=editButton.hidden=false;
   total.textContent='Total: $'+(pending.estimate.total_cents/100).toFixed(2);
   confirmButton.textContent=kind==='Invoice'?'Owner: approve & save draft invoice':print&&email?'Owner: approve, save, print & email':email?'Owner: approve, save & email':print?'Owner: approve, save & queue print':'Owner: approve & save';
   status.textContent=kind==='Invoice'?'Draft only. Both invoice agreement signatures are required before sending or collecting payment.':'Details locked for owner review. Confirm customer, items, shipping and total.';
   badge.focus();
  }catch{pending=null;status.textContent='Check the customer details and item amounts.'}
 }
 async function submit(){if(!allowed()||busy||saved||!pending)return;
  let owner_badge=badge.value.trim(),owner_pin=pin.value;
  badge.value='';pin.value='';
  if(owner_badge.length<8||owner_badge.length>256||owner_pin.length<6||owner_pin.length>128){status.textContent='Owner badge and PIN are required for each estimate.';return}
  try{
   attempted=true;busy=true;editButton.disabled=confirmButton.disabled=close.disabled=badge.disabled=pin.disabled=true;status.textContent='Verifying owner approval and saving estimate…';
   const promise=saveEstimate({...pending,owner_badge,owner_pin});owner_badge=owner_pin='';
   const answer=await promise;
   if(!allowed())return;
   if(!answer||answer.document_type!==(pending.document_kind||'Estimate')||typeof answer.invoice_number!=='string'||!answer.invoice_number||answer.total_cents!==pending.estimate.total_cents)throw Error('Save not confirmed');
   saved=answer;acknowledgeButton.hidden=false;status.textContent='Saved '+answer.invoice_number+(pending.print?(answer.print_queued?' · Print queued':' · Print not confirmed'):'')+(pending.email?(answer.email_submitted?' · Email submitted (delivery not verified)':' · Email not confirmed; check Command Center before resending'):'')+(answer.document_type==='Invoice'?' · DRAFT — NOT PAID. Complete both agreement signatures in Command Center before sending or payment.':' · NOT PAID · Track at https://persenapparel.com/track-estimate');
  }catch{if(!closed){status.textContent=pending?'Approval or save not confirmed. Re-enter owner badge and PIN, retry the same action; do not create a second estimate.':'Check the customer details and item amounts.'}}
  finally{owner_badge=owner_pin='';busy=false;if(!closed){confirmButton.disabled=badge.disabled=pin.disabled=!!saved;close.disabled=false;}}
 }
 async function checkRecovery(){
  if(!allowed()||busy||pending||saved)return;
  busy=true;recoveryReady=false;disableReview(true);freeze(true);status.textContent='Checking unresolved estimates…';recoveryButton.disabled=true;
  try{
   const r=await loadRecovery();if(!allowed())return;
   if(!r||!['clear','owner_required','uncertain','confirmed'].includes(r.state))throw Error('Recovery unavailable');
   recovery=r.state==='clear'?null:r;
   recoveryReady=!recovery;recoveryButton.hidden=!recovery;acknowledgeButton.hidden=r.state!=='confirmed';
   if(recovery)status.textContent=r.state==='confirmed'?'Recovered saved estimate '+r.invoice_number+' — acknowledge before continuing.':r.state==='owner_required'?'An earlier estimate requires owner reconciliation.':'Unresolved estimate '+(r.invoice_number||r.request_id||'')+' — do not create another; owner reconciliation required.';
   else{status.textContent='';freeze(false);disableReview(false);preview();}
  }catch{if(!closed){status.textContent='Recovery check failed. New estimates remain blocked.';recoveryButton.hidden=false;}}
  finally{busy=false;recoveryButton.disabled=false;}
 }
 async function acknowledge(){
  if(!allowed()||busy)return;
  const r=saved?{request_id:pending.request_id,invoice_number:saved.invoice_number}:recovery;
  if(!r||(!saved&&r.state!=='confirmed'))return;
  busy=true;acknowledgeButton.disabled=true;
  try{
   if(await acknowledgeEstimate({request_id:r.request_id,invoice_number:r.invoice_number})!==true)throw Error('Not confirmed');
   if(!allowed())return;destroy();onClose();
  }catch{if(!closed){status.textContent='Acknowledgement not confirmed. Retry; do not create a duplicate estimate.';}}
  finally{busy=false;acknowledgeButton.disabled=false;}
 }
 function destroy(){if(closed)return;closed=true;clearInterval(timer);badge.value='';pin.value='';for(const control of form.querySelectorAll('input'))control.value='';root.replaceChildren();root.remove();items=[];pending=null;saved=null;}
 form.addEventListener('input',preview);const timer=setInterval(()=>{if(!canUseRegister())destroy()},100);add();void checkRecovery();
 return Object.freeze({destroy});
}
