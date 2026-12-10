/* Christmas pre-orders (Square-style "sell when out of stock").
 * Pick a product, sizes and quantities, including sold-out sizes. The register then opens the invoice
 * screen already filled in; the invoice is saved to Command Center as a Draft and the owner approves it
 * with the approval PIN before the customer gets the pay link. No payment is taken here.
 * Pure helpers (catalog, items) are tested in node; the dialog runs in the browser only. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module&&module.exports)module.exports=api;else root.PersenPOSPreorderPicker=api;})(typeof window!=='undefined'?window:globalThis,function(root){
 'use strict';
 const SIZE_ORDER=['XS','S','M','L','XL','2XL','XXL','3XL','XXXL','4XL','XXXXL','5XL','OS','ONE SIZE'];
 const sizeRank=s=>{const i=SIZE_ORDER.indexOf(String(s||'').trim().toUpperCase());return i<0?99:i};
 const money=c=>'$'+(c/100).toFixed(2);
 const clean=(v,max)=>String(v??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').trim().slice(0,max);

 // rows: [{id,name,color,size,quantity,price_cents,category}] -> products with variants, sorted.
 function catalog(rows){
  const byName=new Map();
  for(const r of Array.isArray(rows)?rows:[]){
   if(!r||!r.name||!Number.isSafeInteger(r.price_cents)||r.price_cents<=0||r.price_cents>10000000)continue;
   const key=r.name.trim().toLowerCase();
   if(!byName.has(key))byName.set(key,{name:r.name.trim(),category:r.category||'Apparel',variants:[]});
   byName.get(key).variants.push({id:r.id,color:clean(r.color,40),size:clean(r.size,20),quantity:Math.max(0,Number(r.quantity)|0),price_cents:r.price_cents});
  }
  const out=[...byName.values()];
  for(const p of out){
   p.variants.sort((a,b)=>a.color.localeCompare(b.color)||sizeRank(a.size)-sizeRank(b.size)||a.size.localeCompare(b.size));
   p.from_cents=Math.min(...p.variants.map(v=>v.price_cents));
   p.soldOut=p.variants.filter(v=>v.quantity<=0).length;
  }
  return out.sort((a,b)=>b.soldOut-a.soldOut||a.name.localeCompare(b.name));
 }
 // picks: Map/obj variantId -> qty. Returns invoice editor items (max 40 lines, qty 1-999).
 function items(product,picks,note){
  if(!product)return [];
  const get=id=>Number(picks instanceof Map?picks.get(id):picks?.[id])|0;
  const out=[];
  for(const v of product.variants){
   const qty=Math.min(999,Math.max(0,get(v.id)));
   if(!qty)continue;
   out.push({name:clean('Christmas pre-order · '+product.name,160),description:clean('Pre-order'+(v.quantity<=0?' (sold out now)':'')+'. Ships or ready for pickup when it arrives.'+(note?' '+note:''),300),
    size:clean([v.color,v.size].filter(Boolean).join(' / '),80),design:'',qty,unit_cents:v.price_cents});
  }
  return out.slice(0,40);
 }
 const total=list=>list.reduce((n,x)=>n+x.qty*x.unit_cents,0);

 // ---------- Dialog (browser only) ----------
 let dialog=null,opts={},state={product:null,picks:new Map(),customer:'',note:''},products=[];
 function el(tag,cls,text){const n=root.document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
 function build(){
  if(dialog)return dialog;
  dialog=el('dialog','qq-dialog pp-dialog');dialog.setAttribute('aria-labelledby','pp-title');
  dialog.innerHTML=`<div class="qq-head"><div><span class="qq-eyebrow">PERSEN APPAREL</span><h2 id="pp-title">Christmas pre-order</h2><p class="qq-source">Sold out or not here today? Take the order now. You approve it in Command Center, then the customer gets a pay link.</p></div><button type="button" class="qq-close" data-pp="close" aria-label="Close">✕</button></div>
  <div class="pp-body"><div class="pp-products" data-pp="products" role="list"></div>
  <div class="pp-detail" data-pp="detail"><p class="pp-empty">Choose a product.</p></div></div>
  <div class="pp-foot"><label class="qq-customer">Customer name<input data-pp="customer" maxlength="150" autocomplete="off"></label><label class="qq-customer">Note (optional)<input data-pp="note" maxlength="120" autocomplete="off" placeholder="e.g. needs it by Dec 20"></label>
  <div class="pp-total"><span data-pp="count">No items yet</span><strong data-pp="total">$0.00</strong></div>
  <button type="button" class="qq-primary" data-pp="go" disabled>Continue to invoice →</button><p class="qq-status" data-pp="status" role="status"></p></div>`;
  const $=k=>dialog.querySelector(`[data-pp="${k}"]`);
  $('close').onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  $('customer').oninput=()=>{state.customer=$('customer').value;sum()};
  $('note').oninput=()=>{state.note=$('note').value};
  $('go').onclick=go;
  root.document.body.append(dialog);
  return dialog;
 }
 function renderProducts(){
  const host=dialog.querySelector('[data-pp="products"]');host.replaceChildren();
  if(!products.length){host.append(el('p','pp-empty','No products with a price yet. Add them in Sales Products & Inventory.'));return}
  for(const p of products){
   const b=el('button','pp-product'+(state.product===p?' on':''));b.type='button';b.setAttribute('role','listitem');
   b.append(el('strong','',p.name),el('span','',`from ${money(p.from_cents)}`),el('small','',p.soldOut?`${p.soldOut} size${p.soldOut===1?'':'s'} sold out`:'All sizes in stock'));
   b.onclick=()=>{if(state.product!==p){state.product=p;state.picks=new Map()}renderProducts();renderDetail();sum()};
   host.append(b);
  }
 }
 function renderDetail(){
  const host=dialog.querySelector('[data-pp="detail"]');host.replaceChildren();
  const p=state.product;if(!p){host.append(el('p','pp-empty','Choose a product.'));return}
  host.append(el('h3','',p.name));
  const grid=el('div','pp-sizes');
  for(const v of p.variants){
   const row=el('div','pp-size'+(v.quantity<=0?' out':''));
   const label=el('div','pp-size-label');label.append(el('strong','',[v.color,v.size].filter(Boolean).join(' · ')||'One size'),el('small','',(v.quantity<=0?'Sold out':v.quantity+' in stock')+' · '+money(v.price_cents)));
   const step=el('div','qq-qty pp-step');
   const minus=el('button','','−');minus.type='button';minus.setAttribute('aria-label','One less '+label.textContent);
   const count=el('output','',String(state.picks.get(v.id)||0));
   const plus=el('button','','+');plus.type='button';plus.setAttribute('aria-label','One more '+([v.color,v.size].filter(Boolean).join(' ')||p.name));
   const set=n=>{n=Math.max(0,Math.min(999,n));if(n)state.picks.set(v.id,n);else state.picks.delete(v.id);count.textContent=String(n);sum()};
   minus.onclick=()=>set((state.picks.get(v.id)||0)-1);plus.onclick=()=>set((state.picks.get(v.id)||0)+1);
   step.append(minus,count,plus);row.append(label,step);grid.append(row);
  }
  host.append(grid);
 }
 function current(){return items(state.product,state.picks,clean(state.note,120))}
 function sum(){
  const list=current(),n=list.reduce((a,x)=>a+x.qty,0);
  dialog.querySelector('[data-pp="count"]').textContent=n?`${n} item${n===1?'':'s'}`:'No items yet';
  dialog.querySelector('[data-pp="total"]').textContent=money(total(list));
  const go=dialog.querySelector('[data-pp="go"]');
  go.disabled=!n||!clean(state.customer,150);
  go.title=!n?'Add at least one item':!clean(state.customer,150)?'Enter the customer name':'';
 }
 async function go(){
  const list=current();if(!list.length)return;
  const prefill={items:list,customer_name:clean(state.customer,150)};
  close();
  const ok=await Promise.resolve(opts.openInvoice?.(prefill)).catch(()=>false);
  if(ok===false)root.alert?.('The invoice screen is not available right now. Check the cart is empty and the shift is unlocked.');
  else{state={product:null,picks:new Map(),customer:'',note:''}}
 }
 // o: {catalog: rows for catalog(), openInvoice(prefill) -> false when it could not open}
 function open(o={}){
  opts=o||{};products=catalog(typeof o.catalog==='function'?o.catalog():o.catalog);
  if(state.product)state.product=products.find(p=>p.name===state.product.name)||null;
  build();
  dialog.querySelector('[data-pp="customer"]').value=state.customer;dialog.querySelector('[data-pp="note"]').value=state.note;
  renderProducts();renderDetail();sum();dialog.querySelector('[data-pp="status"]').textContent='';
  if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','')}
  return true;
 }
 function close(){if(dialog?.open){if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open')}}
 return Object.freeze({catalog,items,total,open,close,isOpen:()=>!!dialog?.open});
});
