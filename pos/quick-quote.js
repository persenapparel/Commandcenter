/* Quick Quote: price custom printed apparel in seconds with the same price list as
 * Command Center -> Pricing (pricing.js). Shows the price per shirt, the total and the
 * price at other quantities. The owner can put it on the sale; anyone can print it for the
 * customer or turn it into an estimate (which still needs the owner's badge and PIN).
 * No credentials here. Costs and profit are shown only to the owner. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module&&module.exports)module.exports=api;else root.PersenPOSQuickQuote=api;})(typeof window!=='undefined'?window:globalThis,function(root){
 'use strict';
 const SPOTS=Object.freeze([['front','Front','front'],['back','Back','back'],['sleeveL','Left sleeve','sleeve'],['sleeveR','Right sleeve','sleeve']]);
 const SIZE_LABEL={S:'S',M:'M',L:'L',XL:'XL',XXL:'2XL',XXXL:'3XL',XXXXL:'4XL'};
 const r2=n=>Math.round(n*100)/100;
 const money=n=>'$'+(Number(n)||0).toFixed(2);
 const engine=()=>root.PersenPricing||(typeof require==='function'?require('./pricing.js'):null);

 // Print sizes chosen for each spot: '' (none), a saved size id, or 'custom' with {w,h}.
 function placementIds(settings,spots,custom){
  const out=[];
  for(const [key,label,spot] of SPOTS){
   const v=spots?.[key];
   if(!v)continue;
   if(v==='custom'){const c=custom?.[key]||{};out.push({id:'custom-'+key,spot,name:'Custom '+label.toLowerCase(),w:Number(c.w)||4,h:Number(c.h)||4});continue}
   if(settings.placements.some(p=>p.id===v))out.push(v);
  }
  return out;
 }
 // Everything the screen shows, as plain data (tested in node).
 // input: {pricing (saved settings or null), garmentId, spots, custom, qty, sizes, quantities}
 function compute(input){
  const P=engine(),s=P.normalize(input.pricing||null);
  const g=s.garments.find(x=>x.id===input.garmentId)||s.garments[0];
  if(!g)return {error:'Add a garment in Settings first.'};
  const ids=placementIds(s,input.spots,input.custom);
  const sizes={};let sized=0;
  for(const z of P.SIZES){const n=Math.max(0,Math.min(999,Number(input.sizes?.[z])|0));if(n){sizes[z]=n;sized+=n}}
  const qty=sized||Math.max(1,Math.min(9999,Number(input.qty)|0||1));
  const q=P.quote(s,g.id,qty,ids);
  if(!q)return {error:'This print size does not fit a 22" gang sheet. Choose a smaller size.',garment:g,settings:s,ids};
  const places=P.placementsOf(s,ids).map(P.placeLabel).join(' + ')||'Blank (no print)';
  const ladder=P.sheet(s,g.id,ids,(input.quantities&&input.quantities.length?input.quantities:[1,6,12,24,48,100]));
  // The price ladder never goes up with quantity; use the same rule for the quantity asked.
  const fromLadder=ladder.filter(r=>!r.missing&&r.qty<=qty).pop();
  const each=fromLadder&&fromLadder.price<q.price?fromLadder.price:q.price;
  let lines;
  if(sized){
   const li=P.lineItems(s,g.id,sizes,ids);
   lines=(li?li.items:[]).map(x=>({name:x.name,description:x.description,size:SIZE_LABEL[x.size]||x.size,qty:x.quantity,unit:r2(x.unit_price-q.price+each)}));
  }else lines=[{name:g.name,description:'DTF · '+places,size:'',qty,unit:each}];
  const total=r2(lines.reduce((n,x)=>n+x.qty*x.unit,0));
  const costEach=q.costEach;
  return {garment:g,settings:s,ids,places,qty,sized:!!sized,each,total,lines,ladder,
   up2x:q.up2x,up3x:q.up3x,costEach,profitEach:r2(each-costEach),marginPct:each>0?Math.round(100*(each-costEach)/each):0,
   source:q.cost.source,tier:q.tier};
 }
 // Lines for the register cart: one per price (sizes with the same price are combined).
 function cartLines(result){
  if(!result||result.error)return [];
  const byPrice=new Map();
  for(const x of result.lines){const k=Math.round(x.unit*100);const cur=byPrice.get(k)||{sizes:[],qty:0};cur.qty+=x.qty;if(x.size)cur.sizes.push(x.size);byPrice.set(k,cur)}
  const out=[];
  for(const [unit_cents,v] of byPrice){
   const sizes=v.sizes.length?' ('+v.sizes.join(', ')+')':'';
   const name=(result.garment.name+' · '+result.places+sizes).slice(0,120);
   let left=v.qty;while(left>0){const n=Math.min(999,left);out.push({name,qty:n,unit_cents});left-=n}
  }
  return out;
 }
 // Items for an estimate (the estimate editor's fields).
 function estimateItems(result){
  if(!result||result.error)return [];
  return result.lines.slice(0,40).map(x=>({name:x.name.slice(0,160),description:String(x.description||'').slice(0,300),size:x.size||'',design:'',qty:Math.min(999,x.qty),unit_cents:Math.round(x.unit*100)}));
 }
 function quoteHtml(result,customer){
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const date=new Date().toLocaleDateString('en-US',{year:'numeric',month:'long',day:'numeric'});
  const rows=result.lines.map(x=>`<tr><td>${esc(x.name)}${x.size?' · '+esc(x.size):''}<br><small>${esc(x.description)}</small></td><td>${x.qty}</td><td>${money(x.unit)}</td><td>${money(x.qty*x.unit)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Persen Apparel quote</title><style>
body{font:14px/1.45 -apple-system,Segoe UI,Arial,sans-serif;color:#111;max-width:720px;margin:24px auto;padding:0 18px}
h1{font-size:24px;margin:0;color:#0c2547;letter-spacing:.06em}header{border-bottom:4px solid #174eb5;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end}
table{width:100%;border-collapse:collapse;margin:14px 0}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #ddd;vertical-align:top}th:nth-child(n+2),td:nth-child(n+2){text-align:right}
small{color:#555}.total{font-size:20px;text-align:right;font-weight:700}.note{color:#444;font-size:12px;margin-top:18px}
@media print{body{margin:0}}</style></head><body><header><div><h1>PERSEN APPAREL</h1><div>Custom apparel · Long Island, NY · persenapparel.com</div></div><div><strong>QUOTE</strong><br>${esc(date)}</div></header>
${customer?`<p><strong>For:</strong> ${esc(customer)}</p>`:''}
<table><thead><tr><th>Item</th><th>Qty</th><th>Each</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
<p class="total">Total ${money(result.total)}</p>
${result.sized?'':`<p>Sizes 2XL add ${money(result.up2x)} each; 3XL and up add ${money(result.up3x)} each.</p>`}
<p class="note">This is a quote, not a bill. Prices include printing. Final price is confirmed when you approve your order. Quote good for 14 days.</p>
</body></html>`;
 }

 // ---------- Screen (browser only) ----------
 let dialog=null,opts={},state={garmentId:null,spots:{front:'front-full',back:'',sleeveL:'',sleeveR:''},custom:{},qty:12,sizes:{},showSizes:false,customer:''},last=null;
 const settingsApi=()=>root.PersenPOSSettings;
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
 function btn(label,cls,fn){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b}
 function pricingNow(){return settingsApi()?.pricing?.()||{settings:null,source:'starting'}}
 function build(){
  if(dialog)return dialog;
  dialog=el('dialog','qq-dialog');dialog.id='quick-quote-dialog';dialog.setAttribute('aria-labelledby','qq-title');
  dialog.innerHTML=`<div class="qq-head"><div><span class="qq-eyebrow">PERSEN APPAREL</span><h2 id="qq-title">Quick Quote</h2><p class="qq-source" data-qq="source"></p></div><button type="button" class="qq-close" data-qq="close" aria-label="Close Quick Quote">×</button></div>
  <div class="qq-body"><div class="qq-form">
   <fieldset class="qq-garments"><legend>Garment</legend><div class="qq-chips" data-qq="garments"></div></fieldset>
   <fieldset><legend>Print</legend><div class="qq-spots" data-qq="spots"></div></fieldset>
   <fieldset><legend>How many</legend><div class="qq-qty"><button type="button" data-qq="minus" aria-label="One less">−</button><input data-qq="qty" type="number" inputmode="numeric" min="1" max="9999" aria-label="Quantity"><button type="button" data-qq="plus" aria-label="One more">+</button></div><div class="qq-chips qq-qchips" data-qq="qchips"></div>
    <button type="button" class="qq-link" data-qq="toggle-sizes">Enter sizes instead</button><div class="qq-sizes" data-qq="sizes" hidden></div></fieldset>
   <label class="qq-customer">Customer name (optional, for the printout)<input data-qq="customer" maxlength="120" autocomplete="off"></label>
  </div>
  <div class="qq-result" aria-live="polite"><div class="qq-price"><span>Price per shirt</span><strong data-qq="each">—</strong></div><div class="qq-total"><span data-qq="total-label">Total</span><strong data-qq="total">—</strong></div><p class="qq-detail" data-qq="detail"></p><p class="qq-owner" data-qq="owner" hidden></p><div class="qq-ladder" data-qq="ladder"></div><p class="qq-error" data-qq="error" role="alert" hidden></p>
   <div class="qq-actions"><button type="button" class="qq-primary" data-qq="add">Add to sale</button><button type="button" data-qq="estimate">Make an estimate</button><button type="button" data-qq="print">Print for customer</button></div><p class="qq-status" data-qq="status" role="status"></p></div></div>`;
  const $=k=>dialog.querySelector(`[data-qq="${k}"]`);
  $('close').onclick=()=>close();
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  $('qty').addEventListener('input',()=>{state.qty=Number($('qty').value)||1;render()});
  $('minus').onclick=()=>{state.qty=Math.max(1,(Number(state.qty)||1)-1);render()};
  $('plus').onclick=()=>{state.qty=Math.min(9999,(Number(state.qty)||0)+1);render()};
  $('customer').addEventListener('input',()=>{state.customer=$('customer').value});
  $('toggle-sizes').onclick=()=>{state.showSizes=!state.showSizes;if(!state.showSizes)state.sizes={};render()};
  $('add').onclick=addToSale;$('estimate').onclick=makeEstimate;$('print').onclick=printQuote;
  document.body.append(dialog);
  return dialog;
 }
 function renderSpots(s){
  const host=dialog.querySelector('[data-qq="spots"]');host.replaceChildren();
  for(const [key,label,spot] of SPOTS){
   const row=el('div','qq-spot');const name=el('label','qq-spot-label',label);const sel=el('select');sel.setAttribute('aria-label',label+' print size');
   sel.append(new Option('None',''));
   for(const p of s.placements.filter(p=>p.spot===spot))sel.append(new Option(`${p.name} ${p.w}"×${p.h}"`,p.id));
   sel.append(new Option('Custom size…','custom'));
   if(state.spots[key]&&state.spots[key]!=='custom'&&!s.placements.some(p=>p.id===state.spots[key]))state.spots[key]='';
   sel.value=state.spots[key]||'';
   sel.onchange=()=>{state.spots[key]=sel.value;render()};
   name.append(sel);row.append(name);
   if(state.spots[key]==='custom'){
    const c=state.custom[key]||(state.custom[key]={w:4,h:4});
    const box=el('div','qq-custom');
    for(const k of ['w','h']){const i=el('input');i.type='number';i.min='0.5';i.max='30';i.step='0.5';i.inputMode='decimal';i.value=c[k];i.setAttribute('aria-label',label+(k==='w'?' width':' height')+' in inches');i.oninput=()=>{c[k]=Number(i.value)||c[k];renderResult()};box.append(i);if(k==='w')box.append(el('span','', '×'))}
    box.append(el('span','qq-in','in'));row.append(box);
   }
   host.append(row);
  }
 }
 function render(){
  if(!dialog)return;
  const pricing=pricingNow(),P=engine(),s=P.normalize(pricing.settings||null),$=k=>dialog.querySelector(`[data-qq="${k}"]`);
  $('source').textContent=pricing.source==='command-center'?'Prices from your price list (Command Center → Pricing).':pricing.source==='device'?'Prices saved on this device (last copy of your price list).':'Starting prices. Set your own in Settings → Prices.';
  if(!s.garments.some(g=>g.id===state.garmentId))state.garmentId=s.garments[0]?.id||null;
  const gHost=$('garments');gHost.replaceChildren();
  for(const g of s.garments){const b=btn(g.name,'qq-chip'+(g.id===state.garmentId?' on':''),()=>{state.garmentId=g.id;render()});b.setAttribute('aria-pressed',String(g.id===state.garmentId));gHost.append(b)}
  renderSpots(s);
  const qty=$('qty');if(document.activeElement!==qty)qty.value=String(state.qty);
  const quantities=settingsApi()?.current?.()?.quickQuote?.quantities||[1,6,12,24,48,100];
  const qc=$('qchips');qc.replaceChildren();
  for(const n of quantities){const b=btn(String(n),'qq-chip'+(Number(state.qty)===n&&!state.showSizes?' on':''),()=>{state.qty=n;state.showSizes=false;state.sizes={};render()});qc.append(b)}
  $('toggle-sizes').textContent=state.showSizes?'Use one quantity instead':'Enter sizes instead';
  const sz=$('sizes');sz.hidden=!state.showSizes;qty.disabled=state.showSizes;$('minus').disabled=$('plus').disabled=state.showSizes;
  if(state.showSizes&&!sz.children.length){
   for(const z of P.SIZES){const l=el('label','qq-size',SIZE_LABEL[z]);const i=el('input');i.type='number';i.min='0';i.max='999';i.inputMode='numeric';i.placeholder='0';i.value=state.sizes[z]||'';i.oninput=()=>{state.sizes[z]=Number(i.value)||0;renderResult()};l.append(i);sz.append(l)}
  }
  if(!state.showSizes)sz.replaceChildren();
  renderResult();
 }
 function renderResult(){
  const $=k=>dialog.querySelector(`[data-qq="${k}"]`);
  const pricing=pricingNow();
  const r=last=compute({pricing:pricing.settings,garmentId:state.garmentId,spots:state.spots,custom:state.custom,qty:state.qty,sizes:state.showSizes?state.sizes:null,quantities:settingsApi()?.current?.()?.quickQuote?.quantities});
  const err=$('error');err.hidden=!r.error;err.textContent=r.error||'';
  const ok=!r.error&&r.qty>0;
  $('each').textContent=ok?money(r.each):'—';
  $('total-label').textContent=ok?`Total for ${r.qty}`:'Total';
  $('total').textContent=ok?money(r.total):'—';
  $('detail').textContent=ok?`${r.garment.name} · ${r.places}${r.sized?'':` · 2XL +${money(r.up2x)}, 3XL and up +${money(r.up3x)} each`}`:'';
  const owner=$('owner'),isOwner=!!opts.ownerView?.();
  owner.hidden=!ok||!isOwner;
  owner.textContent=ok&&isOwner?`Owner only: your cost ${money(r.costEach)} each · profit ${money(r.profitEach)} each (${r.marginPct}%)${r.source==='india'?' · cheapest made by your bulk supplier':''}`:'';
  const lad=$('ladder');lad.replaceChildren();
  if(ok){lad.append(el('span','qq-ladder-title','Price per shirt by quantity'));for(const row of r.ladder){if(row.missing)continue;const c=el('span','qq-step'+(r.qty>=row.qty&&!r.ladder.some(x=>!x.missing&&x.qty>row.qty&&r.qty>=x.qty)?' on':''));c.append(el('b','',row.qty+(row.qty>1?'+':'')),el('span','',money(row.price)));lad.append(c)}}
  const add=$('add'),est=$('estimate');
  const canAdd=ok&&!!opts.canAddToSale?.();add.hidden=!opts.addToSale;add.disabled=!canAdd;
  add.title=canAdd?'':'Owner shift needed to put a custom price on a sale';
  est.hidden=!opts.makeEstimate;est.disabled=!ok||!opts.canMakeEstimate?.();
  est.title=est.disabled?'Estimates open from Employee Home with an empty cart':'';
  $('print').disabled=!ok;
 }
 function say(text){const s=dialog?.querySelector('[data-qq="status"]');if(s)s.textContent=text}
 function addToSale(){
  if(!last||last.error||!opts.canAddToSale?.())return say('Only an owner shift can put a custom price on a sale.');
  const lines=cartLines(last);
  const res=opts.addToSale(lines);
  if(res===true){say('Added to the sale.');close()}else say(typeof res==='string'?res:'Could not add to the sale.');
 }
 function makeEstimate(){
  if(!last||last.error||!opts.canMakeEstimate?.())return say('Estimates open from Employee Home with an empty cart.');
  const prefill={items:estimateItems(last),customer_name:state.customer||''};
  close();
  Promise.resolve(opts.makeEstimate(prefill)).then(ok=>{if(ok===false)root.alert?.('The estimate screen is not available right now. Check that the cart is empty and the shift is unlocked.')});
 }
 function printQuote(){
  if(!last||last.error)return;
  const w=root.open('','_blank');
  if(!w)return say('Allow pop-ups to print the quote.');
  w.document.open();w.document.write(quoteHtml(last,state.customer));w.document.close();w.focus();
  setTimeout(()=>{try{w.print()}catch{/* the customer copy stays open to print by hand */}},250);
 }
 // o: {db, ownerView(), canAddToSale(), addToSale(lines) -> true|message, canMakeEstimate(), makeEstimate(prefill)}
 function open(o={}){
  opts=o||{};build();
  if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','')}
  render();say('');
  // Fetch the latest price list in the background; the screen works with the saved copy meanwhile.
  Promise.resolve(settingsApi()?.loadPricing?.(o.db)).then(()=>{if(dialog?.open)render()}).catch(()=>{});
  return true;
 }
 function close(){if(dialog?.open){if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open')}}
 return Object.freeze({open,close,compute,cartLines,estimateItems,quoteHtml,placementIds,isOpen:()=>!!dialog?.open});
});
