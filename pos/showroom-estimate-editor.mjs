// Standalone estimate editor. The register owner must mount it only inside its authenticated cashier view.
import {normalizeEstimate,parseMoney} from './showroom-estimate-model.mjs';
export function mountEstimateEditor(host,{canUseRegister,saveEstimate,onClose=()=>{}}){
 if(!(host instanceof HTMLElement)||typeof canUseRegister!=='function'||typeof saveEstimate!=='function'||!canUseRegister())throw Error('Unlocked employee register required');
 const root=document.createElement('section');root.className='showroom-estimate';host.replaceChildren(root);
 const el=(tag,text)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;return node};
 const button=(label,fn)=>{const b=el('button',label);b.type='button';b.addEventListener('click',fn);return b};
 const field=(parent,label,type='text',value='',max=300)=>{const l=el('label',label),i=el('input');i.type=type;i.value=value;i.maxLength=max;if(type==='text'&&label.includes('$'))i.inputMode='decimal';l.append(i);parent.append(l);return i};
 let closed=false,busy=false,pending=null,saved=null,attempted=false;
 const head=el('div');head.className='estimate-head';head.append(el('h2','Custom estimate'),el('strong','ESTIMATE — NOT PAID'));root.append(head);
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
 const approval=el('fieldset');approval.className='estimate-grid';approval.hidden=true;approval.append(el('legend','Owner approval for this exact estimate'));
 const badge=field(approval,'Owner badge','password','',256),pin=field(approval,'Owner PIN','password','',128);
 badge.autocomplete='off';pin.autocomplete='off';pin.inputMode='numeric';
 approval.append(el('p','Owner: review the customer, every item, shipping and total before approving. Approval is not reused for another estimate.'));
 root.append(approval);
 const actions=el('div');actions.className='estimate-actions';root.append(actions);
 const saveButton=button('Review estimate',()=>review(false)),printButton=button('Review estimate & print',()=>review(true));
 const editButton=button('Edit before approval',()=>{if(!allowed()||busy||attempted||saved)return;badge.value='';pin.value='';pending=null;approval.hidden=confirmButton.hidden=editButton.hidden=true;saveButton.disabled=printButton.disabled=false;freeze(false);status.textContent='';preview()});
 const confirmButton=button('Owner: approve & save',()=>void submit());confirmButton.hidden=editButton.hidden=true;
 const close=button('Close',()=>{if(busy)return;if(attempted&&!saved){status.textContent='Save outcome is uncertain. Retry this exact estimate with fresh owner approval or lock the register and request owner reconciliation. Closing cannot discard an unresolved save.';return}destroy();onClose()});
 actions.append(saveButton,printButton,editButton,confirmButton,close);
 function freeze(on){for(const control of form.querySelectorAll('input,button'))control.disabled=on;}
 function review(print){
  if(!allowed()||busy||pending||saved)return;
  try{
   pending={request_id:crypto.randomUUID(),estimate:read(),print};
   freeze(true);saveButton.disabled=printButton.disabled=true;
   badge.value='';pin.value='';approval.hidden=confirmButton.hidden=editButton.hidden=false;
   total.textContent='Total: $'+(pending.estimate.total_cents/100).toFixed(2);
   confirmButton.textContent=print?'Owner: approve, save & queue print':'Owner: approve & save';
   status.textContent='Details locked for owner review. Confirm customer, items, shipping and total.';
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
   if(!answer||answer.document_type!=='Estimate'||typeof answer.invoice_number!=='string'||!answer.invoice_number||answer.total_cents!==pending.estimate.total_cents)throw Error('Save not confirmed');
   saved=answer;status.textContent='Saved '+answer.invoice_number+(pending.print?(answer.print_queued?' · Print queued (not physically verified)':' · Print not queued; use Command Center / authorized retry'):'')+' · NOT PAID';
  }catch{if(!closed){status.textContent=pending?'Approval or save not confirmed. Re-enter owner badge and PIN, retry the same action; do not create a second estimate.':'Check the customer details and item amounts.'}}
  finally{owner_badge=owner_pin='';busy=false;if(!closed){confirmButton.disabled=badge.disabled=pin.disabled=!!saved;close.disabled=false;}}
 }
 function destroy(){if(closed)return;closed=true;clearInterval(timer);badge.value='';pin.value='';for(const control of form.querySelectorAll('input'))control.value='';root.replaceChildren();root.remove();items=[];pending=null;saved=null;}
 form.addEventListener('input',preview);const timer=setInterval(()=>{if(!canUseRegister())destroy()},100);add();
 return Object.freeze({destroy});
}
