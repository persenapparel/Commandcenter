/* Cashier-only view. Mount inside the verified employee register; never load in the guest build.
   No credentials, storage, direct RPC, payments or retail cart mutations. */
(function(root){
 'use strict';
 const money=c=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100);
 function mount({host,isAuthorized,adapter,onExit,onRecoveryRequired,onInquirySaved}){
  const M=root.PersenPOSPreorderCheckout;
  if(!M||!host||!host.closest('main')||typeof isAuthorized!=='function'||isAuthorized()!==true)throw Error('Verified employee register required.');
  if(host.childElementCount)throw Error('Checkout host must be empty.');
  if((typeof adapter?.inquiry==='function'||typeof adapter?.handoff==='function')&&typeof onRecoveryRequired!=='function')throw Error('Owner recovery handler is required for submitting requests.');
  const previewOnly=typeof adapter?.inquiry!=='function'&&typeof adapter?.handoff!=='function';
  const inquiryOnly=typeof adapter?.handoff!=='function'||adapter?.inquiryOnly===true;
  const ctrl=M.createController({isAuthorized,adapter,newId:()=>root.crypto.randomUUID(),inquiryOnly});
  let lines=[],destroyed=false,working=false,terminal=false,uncertain=false,recoveryReported=false;
  const section=document.createElement('section');section.className='preorder-checkout';host.append(section);
  // Static markup only; customer and variant values are never interpolated into HTML.
  section.innerHTML='<style>.preorder-checkout{color:#183b30;background:#fffdf8;border:1px solid #d8ded5;border-radius:18px;padding:20px;max-width:1050px;margin:16px auto}.preorder-checkout *{box-sizing:border-box}.preorder-checkout h2{margin:0 0 8px}.preorder-checkout .pre-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}.preorder-checkout label{display:grid;gap:4px;font-weight:650;font-size:14px;margin:8px 0}.preorder-checkout input,.preorder-checkout select,.preorder-checkout button{min-height:46px;font:inherit;border:1px solid #bbc9bd;border-radius:9px;padding:9px;width:100%;background:white;color:#173c2d}.preorder-checkout button{font-weight:750;cursor:pointer}.preorder-checkout button:disabled{opacity:.48;cursor:not-allowed}.preorder-checkout .pre-primary{background:#8d2939;color:white;border-color:#8d2939}.preorder-checkout .pre-options{display:grid;grid-template-columns:1fr 1fr;gap:6px}.preorder-checkout .pre-notice{background:#f7ead4;padding:12px;border-radius:9px;line-height:1.45}.preorder-checkout .pre-line{display:flex;align-items:center;gap:8px;justify-content:space-between;border-bottom:1px solid #d9ded5;padding:8px 0}.preorder-checkout .pre-line button{width:auto;min-width:84px}.preorder-checkout .pre-check{display:flex;align-items:center;gap:8px}.preorder-checkout .pre-check input{width:22px;min-height:22px}.preorder-checkout .pre-total{font-size:24px;font-weight:850}.preorder-checkout [hidden]{display:none!important}.preorder-checkout fieldset{border:0;margin:0;padding:0;min-width:0}.preorder-checkout .pre-actions{display:grid;gap:8px;margin-top:14px}.preorder-checkout :focus-visible{outline:3px solid #b48b40;outline-offset:2px}@media(max-width:700px){.preorder-checkout .pre-grid{grid-template-columns:1fr}}</style><h2>2026 Long Island Christmas · Preorder</h2><p class="pre-notice"><strong>Delayed fulfillment.</strong> Merchandise is not available for immediate handover. Delivery dates are not guaranteed. Full payment upfront by authorized cash or Venmo is required for a confirmed preorder. No deposits. Size and color preferences do not confirm availability.</p><form novalidate><fieldset><div class="pre-grid"><div><h3>Select garments · $45 each</h3><div class="pre-options"><label>Product<select name="family"></select></label><label>Color<select name="color"></select></label><label>Size<select name="size"></select></label><label>Quantity<input name="qty" type="number" min="1" max="99" value="1" inputmode="numeric"></label></div><button type="button" data-action="add">Add garment</button><div data-lines aria-label="Selected garments"></div><label>Fulfillment<select name="fulfillment"><option value="pickup">Free local pickup</option><option value="shipping">Shipping · $8.95 / free at $100+</option></select></label><p data-totals aria-live="polite"></p><p class="pre-total" data-total>$0.00</p></div><div data-contact><h3>Customer details</h3><label>Full name<input name="name" autocomplete="name" maxlength="120"></label><label>Email<input name="email" type="email" autocomplete="email" maxlength="254"></label><label>Phone<input name="phone" type="tel" autocomplete="tel" maxlength="40"></label><p>Provide at least one contact method.</p><div data-address hidden><label>Street address<input name="address1" autocomplete="address-line1" maxlength="160"></label><label>Apartment / suite (optional)<input name="address2" autocomplete="address-line2" maxlength="120"></label><label>City<input name="city" autocomplete="address-level2" maxlength="80"></label><div class="pre-options"><label>State<input name="state" autocomplete="address-level1" maxlength="50"></label><label>ZIP code<input name="postal" autocomplete="postal-code" maxlength="16"></label></div><p>United States shipping</p></div><label class="pre-check"><input name="ack" type="checkbox">Customer understands this is a preorder with delayed fulfillment and no guaranteed date.</label></div></div></fieldset><p data-status role="status" aria-live="polite">Payment: not authorized · Fulfillment: not reserved</p><div class="pre-actions"><button data-action="review" type="button">Review availability and totals</button><button data-action="pay" type="button" class="pre-primary" disabled>Continue to isolated customer checkout</button><button data-action="inquiry" type="button" disabled>Save nonbinding inquiry — no payment</button><button data-action="exit" type="button">Back to Employee Home</button></div></form>';
  const form=section.querySelector('form'),f=form.elements,field=section.querySelector('fieldset'),status=section.querySelector('[data-status]');
  const button=a=>section.querySelector('[data-action="'+a+'"]');
  const msg=v=>{if(!destroyed)status.textContent=v};
  if(inquiryOnly){section.querySelector('h2').textContent='Christmas preorder interest inquiry';button('pay').hidden=true;button('review').textContent='Review nonbinding inquiry';}
  if(previewOnly){section.querySelector('h2').textContent='Christmas collection price preview';section.querySelector('[data-contact]').hidden=true;for(const control of section.querySelector('[data-contact]').querySelectorAll('input'))control.disabled=true;for(const action of ['review','inquiry','pay'])button(action).hidden=true;msg('Preview only — no customer information, payment, reservation or saved inquiry.');}
  for(const name of ['family','color','size'])for(const value of M[name==='family'?'families':name==='color'?'colors':'sizes']){
   const opt=document.createElement('option');opt.value=value;opt.textContent=value[0].toUpperCase()+value.slice(1);f[name].append(opt);
  }
  function reportRecovery(){const identity=ctrl.recovery();if(!identity||recoveryReported||typeof onRecoveryRequired!=='function')return;recoveryReported=true;try{onRecoveryRequired(identity)}catch{/* Never retain PII or prevent locking if a notification fails. */}}
  function dispose(){
   if(destroyed)return;destroyed=true;clearInterval(timer);document.removeEventListener('visibilitychange',visibility);reportRecovery();ctrl.clear();lines=[];form.reset();section.remove();
  }
  function guard(){if(destroyed||isAuthorized()!==true){dispose();return false}return true}
  function visibility(){if(document.hidden)dispose()}
  function render(){
   if(!guard())return;
   const s=ctrl.status(),disabled=working||s.pending||terminal;
   field.disabled=disabled;button('review').disabled=disabled||!lines.length;
   button('pay').disabled=disabled||!s.canPay;
   button('inquiry').disabled=disabled||!s.canInquire;
   button('exit').disabled=working||uncertain;
   section.querySelector('[data-address]').hidden=inquiryOnly||f.fulfillment.value!=='shipping';
   const box=section.querySelector('[data-lines]');box.replaceChildren();
   for(const [i,x] of lines.entries()){
    const row=document.createElement('div');row.className='pre-line';
    const text=document.createElement('span');text.textContent=x.qty+' × '+x.family+' · '+x.color+' · '+x.size+' · '+money(x.qty*M.PRICE);
    const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';remove.disabled=disabled;remove.setAttribute('aria-label','Remove '+x.family+' '+x.color+' '+x.size);
    remove.onclick=()=>{if(!guard()||working||terminal)return;lines.splice(i,1);changed()};row.append(text,remove);box.append(row);
   }
   const p=lines.length?M.preview(lines,f.fulfillment.value):{subtotal_cents:0,shipping_cents:0,total_cents:0};
   section.querySelector('[data-totals]').textContent='Subtotal '+money(p.subtotal_cents)+' · Shipping '+money(p.shipping_cents);
   section.querySelector('[data-total]').textContent=(inquiryOnly?'Estimated total ':'Full amount due ')+money(p.total_cents);
  }
  function changed(){if(!guard()||working||terminal)return;ctrl.invalidate();msg(previewOnly?'Preview only — no customer information, payment, reservation or saved inquiry.':'Payment: not authorized · Fulfillment: not reserved');render()}
  form.addEventListener('submit',e=>e.preventDefault());
  form.addEventListener('input',changed);form.addEventListener('change',changed);
  button('add').onclick=()=>{if(!guard()||working||terminal)return;try{lines=M.preview([...lines,{family:f.family.value,color:f.color.value,size:f.size.value,qty:Number(f.qty.value)}],f.fulfillment.value).items;changed()}catch(e){msg(e.message)}};
  button('review').onclick=async()=>{
   if(previewOnly||!guard()||working||terminal)return;
   try{
    const c={};for(const key of ['name','email','phone','address1','address2','city','state','postal'])c[key]=f[key].value;
    ctrl.prepare(lines,f.fulfillment.value,c,f.ack.checked);working=true;render();
    msg(inquiryOnly?'Reviewing unpaid inquiry…':'Checking current server authorization…');
    const allowed=await ctrl.checkQuote();
    if(guard())msg(inquiryOnly?'Interest inquiry only · no payment or inventory reserved. We will contact the customer to confirm availability.':allowed&&ctrl.status().canPay?'Verified quote · full payment required. No payment recorded yet. Continue to customer checkout.':'Paid preorders unavailable. No payment or stock reservation has been made. '+(ctrl.status().canInquire?'A nonbinding inquiry may be saved.':'Inquiry saving is not connected.'));
   }catch(e){if(guard())msg(working?'Availability could not be verified. Do not accept payment.':e.message)}
   finally{working=false;if(!destroyed)render()}
  };
  async function submit(kind){
   if(previewOnly||!guard()||working||terminal)return;
   const current=ctrl.status();if(kind==='handoff'?!current.canPay:!current.canInquire)return;
   working=true;render();msg(kind==='handoff'?'Starting protected customer checkout…':'Saving nonbinding inquiry…');
   try{
    const result=await ctrl.submit(kind);
    if(result==='handed_off'){dispose();return}
    if(!guard())return;terminal=true;lines=[];form.reset();
    if(ctrl.recovery()){
     msg('Inquiry saved · NOT PAID · no merchandise reserved. Acknowledge the saved inquiry in recovery before another transaction.');
     if(typeof onInquirySaved==='function'&&!recoveryReported){recoveryReported=true;try{onInquirySaved(ctrl.recovery())}catch{recoveryReported=false;reportRecovery()}}else reportRecovery();
    }else msg('Inquiry saved · NOT PAID · no merchandise reserved. Customer may be contacted when availability is confirmed.');
   }catch{
    terminal=true;uncertain=true;
    if(!destroyed){lines=[];form.reset();msg('Request result is unverified. Do not retry or accept payment. Owner recovery required.')}
    reportRecovery();
   }finally{working=false;if(!destroyed)render()}
  }
  button('pay').onclick=()=>void submit('handoff');
  button('inquiry').onclick=()=>void submit('inquiry');
  button('exit').onclick=()=>{if(!guard()||working||uncertain)return;dispose();if(typeof onExit==='function')onExit()};
  const timer=setInterval(()=>{if(!guard())return;const s=ctrl.status();button('pay').disabled=working||terminal||!s.canPay;if(s.state==='quoted'&&!s.canPay&&!working&&!terminal)msg('Payment authorization expired or is unavailable. Review availability again before accepting payment.');},250);
  document.addEventListener('visibilitychange',visibility);render();
  return Object.freeze({dispose});
 }
 root.PersenPOSPreorderView=Object.freeze({mount});
})(window);
