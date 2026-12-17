'use strict';
// Estimates & invoices: the main buttons (Edit, Approve & send, PDF, Epson receipt, Delete) and their dialogs.
// Approving and deleting need the owner's PIN, which the database checks (cc_approve_document /
// cc_delete_document). The PIN is never stored or remembered in the browser.
window.PersenDocs=(()=>{
 const CC=()=>window.PersenCC;
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const usd=n=>'$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
 const BIG_ORDER=250;// at or above this total, the deposit starts at 50%; below it, full payment up front
 const TERMS='By signing, the customer approves the items, sizes, designs, quantities and prices above. Custom orders go into production after approval and any required deposit. Changes after approval may change the price and timing. The balance is due at pickup or before shipping.';
 const SIZES=['','S','M','L','XL','XXL','XXXL','XXXXL','Youth S','Youth M','Youth L','One size'];
 const doc=id=>(CC().data().invoices||[]).find(x=>x.id===id);
 const agreementFor=inv=>(CC().data().agreements||[]).find(a=>a.invoice_id===inv.id&&a.status!=='Voided')||null;
 const paidFor=inv=>(CC().data().payments||[]).filter(p=>p.invoice_id===inv.id);
 const kindOf=inv=>(inv.document_type||'Invoice')==='Estimate'?'Estimate':'Invoice';
 function state(inv){
  if(inv.status==='Void')return {key:'void',label:'Void'};
  const a=agreementFor(inv);
  if(!a)return {key:'draft',label:'Not approved yet'};
  if(a.status==='Fully Signed')return {key:'signed',label:'Customer signed ✓'};
  if(a.status==='Awaiting Customer Signature')return {key:'waiting',label:'Approved · waiting for the customer to sign'};
  return {key:'draft',label:'Needs your approval'};
 }
 // ---------- the main button row on each estimate / invoice ----------
 function bar(inv){
  const st=state(inv),k=kindOf(inv),paid=paidFor(inv).reduce((n,p)=>n+Number(p.amount||0),0),id=esc(inv.id);
  if(st.key==='void')return `<div class="pd-bar"><span class="pd-state void">Void</span><button type="button" class="btn ghost sm" data-click="print-invoice" data-id="${id}">📄 PDF</button><button type="button" class="btn ghost sm pd-del" data-pd="delete" data-id="${id}">🗑 Delete</button></div>`;
  return `<div class="pd-bar"><span class="pd-state ${st.key}">${esc(st.label)}</span>
   <button type="button" class="btn ghost sm" data-pd="edit" data-id="${id}">✏️ Edit</button>
   ${st.key==='draft'?`<button type="button" class="btn primary sm" data-pd="approve" data-id="${id}">✅ Approve & send</button>`:`<button type="button" class="btn primary sm" data-pd="send" data-id="${id}">📤 Send to customer</button>`}
   <button type="button" class="btn ghost sm" data-click="print-invoice" data-id="${id}">📄 ${k} PDF</button>
   ${k==='Invoice'&&paid>0?`<button type="button" class="btn ghost sm" data-pd="receipt-pdf" data-id="${id}">📄 Receipt PDF</button><button type="button" class="btn ghost sm receipt-print-btn" data-click="receipt" data-kind="invoice" data-id="${id}">🧾 Epson receipt</button>`:''}
   ${k==='Estimate'?`<button type="button" class="btn ghost sm" data-click="convert-estimate" data-id="${id}"${(CC().data().invoices||[]).some(x=>x.source_estimate_id===inv.id)?' disabled':''}>➡️ Make invoice</button>`:''}
   <button type="button" class="btn ghost sm pd-del" data-pd="delete" data-id="${id}">🗑 Delete</button></div>`;
 }
 // ---------- dialog ----------
 function dialog(){let d=document.getElementById('pd-dialog');if(!d){d=document.createElement('dialog');d.id='pd-dialog';d.className='pd-dialog';d.setAttribute('aria-labelledby','pd-title');document.body.append(d)}return d}
 function show(html){const d=dialog();d.innerHTML=`<form method="dialog" class="pd-close-row"><button class="btn ghost sm" aria-label="Close">✕</button></form><div class="pd-body">${html}</div>`;if(!d.open)d.showModal();const f=d.querySelector('[autofocus]');if(f)f.focus()}
 function close(){const d=document.getElementById('pd-dialog');if(d?.open)d.close()}
 const pinField=`<label class="pd-pin"><span>Your approval PIN</span><input name="pin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off" required autofocus></label>`;
 function depositDefault(inv){const now=window.PersenTools?.depositPct(inv.public_notes)||0;return now||(Number(inv.total)>=BIG_ORDER?50:100)}
 function approveView(inv){
  const k=kindOf(inv),noEmail=String(inv.customer_email||'').trim().length<5,pct=depositDefault(inv);
  return `<h2 id="pd-title">Approve ${k.toLowerCase()} ${esc(inv.invoice_number)}</h2>
  <p>${esc(inv.customer_name)} · <strong>${usd(inv.total)}</strong>${inv.customer_email?' · '+esc(inv.customer_email):''}</p>
  ${noEmail?`<div class="owner-flag">Add the customer's email first (Edit): they sign with it.</div>`:''}
  <form id="pd-approve" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">
   ${k==='Invoice'?`<label><span>Deposit before production</span><select name="deposit">${[0,25,50,75,100].map(p=>`<option value="${p}"${p===pct?' selected':''}>${p===0?'No deposit (pay at the end)':p===100?'Full payment up front':p+'% deposit'}${p?' · '+usd(Number(inv.total)*p/100):''}</option>`).join('')}</select><small>Orders of ${usd(BIG_ORDER)} or more start at 50%.</small></label>`:''}
   <label><span>Agreement terms the customer signs</span><textarea name="terms" rows="4" maxlength="6000" required>${esc(TERMS)}</textarea></label>
   ${pinField}
   <p class="owner-mini">Your PIN signs this for Persen Apparel. Next, the customer signs with their email. Nothing is sent until you choose how to send it.</p>
   <div class="pd-actions"><button type="submit" class="btn primary"${noEmail?' disabled':''}>Approve with PIN</button></div>
  </form>`;
 }
 function emailText(inv,url){
  const k=kindOf(inv),first=String(inv.customer_name||'').trim().split(/\s+/)[0]||'there',dep=window.PersenTools?.deposit(inv,paidFor(inv).reduce((n,p)=>n+Number(p.amount||0),0));
  const sign=CC().storefront+'/#/account';
  return {subject:`Your Persen Apparel ${k.toLowerCase()} ${inv.invoice_number}`,body:[`Hi ${first},`,'',`Here is your Persen Apparel ${k.toLowerCase()} ${inv.invoice_number} for ${usd(inv.total)}.`,'',`1. Review and sign it: ${sign}`,`   Sign in (or make an account) with this email address: ${inv.customer_email}`,'',k==='Invoice'?`2. Then pay${dep&&!dep.met?' your '+dep.pct+'% deposit of '+usd(dep.due):''} here: ${url}`:`2. You can view it anytime here: ${url}`,'','Questions? Call or text (631) 644-0633.','','Thank you,','Persen Apparel'].join('\n')};
 }
 function sendView(inv,url){
  const m=emailText(inv,url),to=String(inv.customer_email||'');
  return `<h2 id="pd-title">Send ${kindOf(inv).toLowerCase()} ${esc(inv.invoice_number)}</h2>
  ${state(inv).key==='draft'?'<div class="owner-flag">Approve it with your PIN first, or the customer can\'t sign or pay.</div>':`<p>${esc(state(inv).label)}. Check the message, then send it your way:</p>`}
  <form id="pd-send" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">
   <label><span>To</span><input name="to" type="email" value="${esc(to)}" readonly></label>
   <label><span>Subject</span><input name="subject" maxlength="200" value="${esc(m.subject)}"></label>
   <label><span>Message</span><textarea name="body" rows="11" maxlength="4000">${esc(m.body)}</textarea></label>
   <label><span>Link for the customer (sign, then pay)</span><input name="url" value="${esc(url)}" readonly></label>
   <div class="pd-actions"><button type="button" class="btn primary" data-pd="gmail" data-id="${esc(inv.id)}">✉️ Open in Gmail</button><button type="button" class="btn ghost" data-pd="copy-link" data-id="${esc(inv.id)}">🔗 Copy link</button><button type="button" class="btn ghost" data-pd="copy-text" data-id="${esc(inv.id)}">📋 Copy message</button><button type="button" class="btn ghost" disabled title="Needs the email service switched on for the Command Center">Send from updates email (not set up yet)</button></div>
   <p class="owner-mini">Gmail opens in a new tab with everything filled in. You press Send there.</p>
  </form>`;
 }
 function lineRow(l={}){
  // Older invoices keep the item in "description" only; show it as the item name.
  const name=l.name||l.description||'',desc=l.name?l.description||'':'';
  const f=(label,html)=>`<label class="pd-lf"><span>${label}</span>${html}</label>`;
  return `<div class="pd-line">${f('Item',`<input name="l_name" maxlength="100" placeholder="e.g. T-shirt" value="${esc(name)}" required>`)}${f('Details',`<input name="l_desc" maxlength="250" placeholder="Color, style…" value="${esc(desc)}">`)}${f('Size',`<select name="l_size">${SIZES.map(z=>`<option${z===(l.size||'')?' selected':''}>${esc(z)}</option>`).join('')}${l.size&&!SIZES.includes(l.size)?`<option selected>${esc(l.size)}</option>`:''}</select>`)}${f('Design',`<input name="l_design" maxlength="250" placeholder="Design" value="${esc(l.design||'')}">`)}${f('Qty',`<input name="l_qty" type="number" min="1" max="100000" step="1" value="${esc(l.quantity??1)}" required>`)}${f('$ each',`<input name="l_price" type="number" min="0" max="100000" step="0.01" value="${esc(l.unit_price??0)}" required>`)}<button type="button" class="btn ghost sm" data-pd="del-line" aria-label="Remove this item">✕</button></div>`}
 function editView(inv){
  const st=state(inv),lines=Array.isArray(inv.line_items)&&inv.line_items.length?inv.line_items:[{}];
  return `<h2 id="pd-title">Edit ${kindOf(inv).toLowerCase()} ${esc(inv.invoice_number)}</h2>
  ${st.key!=='draft'?`<div class="owner-flag">This was approved${st.key==='signed'?' and signed':''}. Saving changes puts it back to "not approved": you approve it with your PIN again and the customer signs the new version. Payments already recorded stay.</div>`:''}
  <form id="pd-edit" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">
   <div class="pd-grid"><label><span>Customer name</span><input name="customer_name" maxlength="150" required value="${esc(inv.customer_name)}"></label><label><span>Customer email</span><input name="customer_email" type="email" maxlength="250" value="${esc(inv.customer_email)}"></label><label><span>Company / team</span><input name="customer_organization" maxlength="160" value="${esc(inv.customer_organization)}"></label><label><span>${kindOf(inv)==='Estimate'?'Valid until':'Due date'}</span><input name="due_date" type="date" value="${esc(inv.due_date||'')}"></label></div>
   <fieldset class="pd-fs"><legend>Items</legend><div class="pd-line pd-line-head" aria-hidden="true"><span>Item</span><span>Details</span><span>Size</span><span>Design</span><span>Qty</span><span>Each $</span><span></span></div><div id="pd-lines">${lines.map(lineRow).join('')}</div><button type="button" class="btn ghost sm" data-pd="add-line">+ Add item / size</button></fieldset>
   <div class="pd-grid"><label><span>Shipping $</span><input name="shipping" type="number" min="0" max="999999" step="0.01" value="${esc(inv.shipping||0)}"></label><label><span>Tax $</span><input name="tax_amount" type="number" min="0" max="999999" step="0.01" value="${esc(inv.tax_amount||0)}"></label><label><span>Discount</span><select name="discount_type">${['None','Percent','Fixed'].map(t=>`<option${t===(inv.discount_type||'None')?' selected':''}>${t}</option>`).join('')}</select></label><label><span>Discount amount (% or $)</span><input name="discount_value" type="number" min="0" max="999999" step="0.01" value="${esc(inv.discount_value||0)}"></label></div>
   <label><span>Notes the customer sees</span><textarea name="public_notes" rows="3" maxlength="1500">${esc(inv.public_notes)}</textarea></label>
   <label><span>Private notes (only you)</span><textarea name="internal_notes" rows="2" maxlength="8000">${esc(inv.internal_notes)}</textarea></label>
   <p class="pd-total" id="pd-total" role="status"></p>
   <div class="pd-actions"><button type="submit" class="btn primary">Save changes</button></div>
  </form>`;
 }
 function readEdit(f){
  const n=(k,d=0)=>{const x=Number(f.elements[k]?.value);return Number.isFinite(x)&&x>=0?Math.round(x*100)/100:d};
  const items=[...f.querySelectorAll('#pd-lines .pd-line')].map(r=>{const v=k=>r.querySelector(`[name="${k}"]`)?.value??'';const q=Math.round(Number(v('l_qty'))),p=Math.round(Number(v('l_price'))*100)/100;return {name:v('l_name').trim().slice(0,100),description:v('l_desc').trim().slice(0,250),size:v('l_size').slice(0,40),design:v('l_design').trim().slice(0,250),quantity:q,unit_price:p}}).filter(x=>x.name||x.quantity);
  const c={customer_name:f.elements.customer_name.value.trim().slice(0,150),customer_email:f.elements.customer_email.value.trim().toLowerCase().slice(0,250),customer_organization:f.elements.customer_organization.value.trim().slice(0,160),due_date:f.elements.due_date.value||'',line_items:items,shipping:n('shipping'),tax_amount:n('tax_amount'),discount_type:f.elements.discount_type.value,discount_value:f.elements.discount_type.value==='None'?0:n('discount_value'),public_notes:f.elements.public_notes.value.slice(0,1500),internal_notes:f.elements.internal_notes.value.slice(0,8000)};
  return c;
 }
 // Size-fee lines (2XL size fee, XL fee…) are never discounted (owner, Dec 17): pricing.js docDiscount leaves them out.
 function totals(c){const P=window.PersenPricing;if(P&&P.docDiscount){const x=P.docDiscount(c.line_items,c.discount_type,c.discount_value);const d=c.discount_type==='Fixed'&&x.over?Number(c.discount_value)||0:x.discount;return {sub:x.subtotal,d,fees:x.fees,save:x.save,total:Math.round((x.subtotal+c.shipping+c.tax_amount-d)*100)/100}}
  const sub=c.line_items.reduce((n,x)=>n+(Number(x.quantity)||0)*(Number(x.unit_price)||0),0);const d=c.discount_type==='Percent'?sub*c.discount_value/100:c.discount_type==='Fixed'?c.discount_value:0;return {sub,d,total:Math.round((sub+c.shipping+c.tax_amount-d)*100)/100}}
 function checkEdit(c){
  if(!c.customer_name)return 'Enter the customer name.';
  if(c.customer_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.customer_email))return 'Check the email address.';
  if(!c.line_items.length)return 'Add at least one item.';
  for(const x of c.line_items){if(!x.name)return 'Every item needs a name.';if(!Number.isSafeInteger(x.quantity)||x.quantity<1)return 'Quantities must be whole numbers above 0.';if(!(x.unit_price>=0))return 'Prices must be 0 or more.'}
  const t=totals(c);if(c.discount_type==='Percent'&&c.discount_value>100)return 'A percent discount can be at most 100.';if(t.d>t.sub-(t.fees||0))return t.fees?'The discount is more than the items (size fees are never discounted).':'The discount is more than the items.';
  return '';
 }
 function deleteView(inv){
  const pays=paidFor(inv).length,a=agreementFor(inv);
  return `<h2 id="pd-title">Delete ${kindOf(inv).toLowerCase()} ${esc(inv.invoice_number)}?</h2>
  <p>${esc(inv.customer_name)} · ${usd(inv.total)}</p>
  <div class="owner-flag">This removes it for good${pays?`, with its ${pays} recorded payment${pays===1?'':'s'} and receipt${pays===1?'':'s'}`:''}${a?', its signatures':''} and its pay link. The customer's link stops working. A private backup copy is kept in case it was a mistake.</div>
  <form id="pd-delete" data-id="${esc(inv.id)}" class="pd-form" autocomplete="off">${pinField}<div class="pd-actions"><button type="submit" class="btn danger">Delete for good</button></div></form>`;
 }
 // ---------- actions ----------
 async function rpc(name,args){const {data,error}=await PA.db.rpc(name,args);if(error){const m=String(error.message||error);if(/Could not find the function|does not exist|PGRST202/i.test(m))throw Error('This needs the new approvals switched on in the database first.');throw Error(m.replace(/^.*?ERROR:\s*/,''))}return data}
 async function linkFor(inv){const l=await CC().createLink(inv);if(!l)throw Error('Pay links are not switched on yet.');return CC().linkUrl(l)}
 async function openSend(inv){let url='';try{url=await linkFor(inv)}catch(err){CC().toast(String(err.message||err))}show(sendView(inv,url))}
 async function onSubmit(f){
  const id=f.dataset.id,inv=doc(id);if(!inv)throw Error('Not found. Refresh and try again.');
  if(f.id==='pd-approve'){
   const pin=f.elements.pin.value.trim();if(!/^[0-9]{4,8}$/.test(pin))throw Error('Enter your PIN (numbers only).');
   const pct=f.elements.deposit?Number(f.elements.deposit.value):0;
   const notes=f.elements.deposit&&window.PersenTools?PersenTools.withDeposit(inv.public_notes,pct,inv.total):null;
   const out=await rpc('cc_approve_document',{p_id:id,p_pin:pin,p_terms:f.elements.terms.value,p_public_notes:notes});
   f.elements.pin.value='';
   if(!out?.ok)throw Error(out?.error||'Could not approve it.');
   await CC().refresh();const fresh=doc(id)||inv;CC().toast(kindOf(fresh)+' '+fresh.invoice_number+' approved. Now send it.');
   return openSend(fresh);
  }
  if(f.id==='pd-delete'){
   const pin=f.elements.pin.value.trim();if(!/^[0-9]{4,8}$/.test(pin))throw Error('Enter your PIN (numbers only).');
   const out=await rpc('cc_delete_document',{p_id:id,p_pin:pin});f.elements.pin.value='';
   if(!out?.ok)throw Error(out?.error||'Could not delete it.');
   close();CC().toast(kindOf(inv)+' '+inv.invoice_number+' deleted.');return CC().refresh();
  }
  if(f.id==='pd-edit'){
   const c=readEdit(f),bad=checkEdit(c);if(bad)throw Error(bad);
   {const t=totals(c);if(t.save&&t.fees>0&&c.discount_type==='Percent'){c.discount_type=t.save.discount_type;c.discount_value=t.save.discount_value}} // a % with size fees is saved as dollars so the fees stay full price
   const out=await rpc('cc_edit_document',{p_id:id,p_changes:c});
   close();CC().toast(out?.needs_approval?'Saved. Approve it again with your PIN, then send it: the customer signs the new version.':'Saved.');return CC().refresh();
  }
 }
 async function onClick(b){
  const a=b.dataset.pd,inv=b.dataset.id?doc(b.dataset.id):null;
  if(a==='add-line'){document.getElementById('pd-lines')?.insertAdjacentHTML('beforeend',lineRow());return updateTotal()}
  if(a==='del-line'){const rows=document.querySelectorAll('#pd-lines .pd-line');if(rows.length>1)b.closest('.pd-line').remove();return updateTotal()}
  if(a==='receipt-pdf-r'){const r=(CC().data().receipts||[]).find(x=>x.id===b.dataset.id);if(!r)return CC().toast('Receipt not found. Refresh and try again.');
   const doc={invoice_number:r.document_number,document_type:'Invoice',status:'Paid',customer_name:r.customer_name,customer_email:r.customer_email,line_items:r.line_items,subtotal:r.subtotal,discount_amount:r.discount_amount,shipping:r.shipping,tax_amount:r.tax_amount,total:r.total,created_at:r.payment_date||r.created_at,public_notes:''};
   if(!window.PersenClassic?.open(doc,{logo:new URL('assets/persen-logo.png',location.href).href,paid:r.total_paid,balance:r.balance_due,receipt:true,payments:[{amount:r.payment_amount,method:r.payment_method,received_on:r.payment_date}]}))CC().toast('Please allow pop-ups to open the PDF.');return}
  if(!inv)return CC().toast('Not found. Refresh and try again.');
  if(a==='approve')return show(approveView(inv));
  if(a==='send')return openSend(inv);
  if(a==='edit'){show(editView(inv));return updateTotal()}
  if(a==='delete')return show(deleteView(inv));
  if(a==='receipt-pdf'){const pays=paidFor(inv),paid=pays.reduce((n,p)=>n+Number(p.amount||0),0);if(!window.PersenClassic?.open(inv,{logo:new URL('assets/persen-logo.png',location.href).href,paid,balance:CC().balance(inv),payments:pays,receipt:true}))CC().toast('Please allow pop-ups to open the PDF.');return}
  const f=document.getElementById('pd-send');
  if(a==='gmail'&&f){const u='https://mail.google.com/mail/?view=cm&fs=1&to='+encodeURIComponent(f.elements.to.value)+'&su='+encodeURIComponent(f.elements.subject.value)+'&body='+encodeURIComponent(f.elements.body.value);if(!window.open(u,'_blank','noopener'))CC().toast('Allow pop-ups to open Gmail.');return}
  if(a==='copy-link'&&f){try{await navigator.clipboard.writeText(f.elements.url.value);CC().toast('Link copied.')}catch(_){f.elements.url.select();CC().toast('Press Copy on your keyboard to copy the link.')}return}
  if(a==='copy-text'&&f){try{await navigator.clipboard.writeText(f.elements.body.value);CC().toast('Message copied.')}catch(_){f.elements.body.select();CC().toast('Press Copy on your keyboard to copy the message.')}return}
 }
 function updateTotal(){const f=document.getElementById('pd-edit'),o=document.getElementById('pd-total');if(!f||!o)return;const t=totals(readEdit(f));o.textContent='New total: '+usd(t.total)+(t.d>0?' (after '+usd(t.d)+' discount)':'')}
 let busy=false,wired=false;
 function wire(){
  if(wired)return;wired=true;
  document.addEventListener('click',async e=>{const b=e.target.closest('button[data-pd]');if(!b)return;e.preventDefault();if(busy&&!['add-line','del-line'].includes(b.dataset.pd))return;busy=true;b.disabled=true;try{await onClick(b)}catch(err){CC().toast(String(err?.message||err).slice(0,220))}finally{busy=false;if(document.body.contains(b))b.disabled=false}});
  document.addEventListener('submit',async e=>{const f=e.target.closest('#pd-approve,#pd-delete,#pd-edit');if(!f)return;e.preventDefault();if(busy)return;busy=true;const s=f.querySelector('[type=submit]');if(s)s.disabled=true;try{await onSubmit(f)}catch(err){const m=String(err?.message||err).slice(0,220);CC().toast(m);const box=f.querySelector('.pd-err')||f.insertAdjacentElement('afterbegin',Object.assign(document.createElement('p'),{className:'pd-err',role:'alert'}));box.textContent=m}finally{busy=false;if(s&&document.body.contains(s))s.disabled=false}});
  document.addEventListener('input',e=>{if(e.target.closest?.('#pd-edit'))updateTotal()});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',wire);else wire();
 return Object.freeze({bar,state,emailText,BIG_ORDER});
})();
