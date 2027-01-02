/* Quick Quote: price custom printed apparel in seconds with the same price list as
 * Command Center -> Pricing (pricing.js). Shows the price per shirt, the total and the
 * price at other quantities. The owner can put it on the sale; anyone can print it for the
 * customer or turn it into an estimate (which still needs the owner's badge and PIN).
 * No credentials here. Costs and profit are shown only to the owner. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module&&module.exports)module.exports=api;else root.PersenPOSQuickQuote=api;})(typeof window!=='undefined'?window:globalThis,function(root){
 'use strict';
 const SPOTS=Object.freeze([['front','Front','front'],['back','Back','back'],['sleeveL','Left sleeve','sleeve'],['sleeveR','Right sleeve','sleeve']]);
 const SIZE_LABEL={S:'S',M:'M',L:'L',XL:'XL',XXL:'2XL',XXXL:'3XL',XXXXL:'4XL',XXXXXL:'5XL'};
 // "2XL +$2.50 · 3XL +$4.00 · …" from the price list's size add-ons.
 function upsText(ups){return ['XXL','XXXL','XXXXL','XXXXXL'].filter(z=>Number(ups?.[z])>0).map(z=>SIZE_LABEL[z]+' +'+money(ups[z])).join(' · ')}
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
 // input: {pricing (saved settings or null), garmentId, spots, custom, qty, sizes, quantities, ownerPrice,
 //   discount:{inPerson, type:'None'|'Percent'|'Fixed', value}}
 // At ownerPriceMin pieces (100) or more the price is suggested from the bulk supplier (Harsh):
 // his cost + shipping (input.shipping = whole order, or the estimate) + handling fee + profit.
 // input.deco 'dtf' | 'emb'. The owner can type their own price (ownerPrice). No Harsh cost = owner must type it.
 function compute(input){
  const P=engine(),s=P.normalize(input.pricing||null);
  const g=s.garments.find(x=>x.id===input.garmentId)||s.garments[0];
  if(!g)return {error:'Add a garment in Settings first.'};
  const ids=placementIds(s,input.spots,input.custom);
  const sizes={};let sized=0;
  if(!g.oneSize)for(const z of P.SIZES){const n=Math.max(0,Math.min(999,Number(input.sizes?.[z])|0));if(n){sizes[z]=n;sized+=n}}
  const qty=sized||Math.max(1,Math.min(9999,Number(input.qty)|0||1));
  const deco=input.deco==='emb'?'emb':'dtf',shipping=Math.max(0,Math.min(100000,Number(input.shipping)||0)),ownCost=Math.max(0,Math.min(10000,Number(input.ownCost)||0));
  const q=P.quote(s,g.id,qty,ids,'best',undefined,{deco,shipping,ownCost});
  if(!q)return {error:'This print size does not fit a 22" gang sheet. Choose a smaller size.',garment:g,settings:s,ids};
  const places=P.placementsOf(s,ids).map(P.placeLabel).join(' + ')||'Blank (no print)';
  const ladder=P.sheet(s,g.id,ids,(input.quantities&&input.quantities.length?input.quantities:[1,6,12,24,48,100]));
  // The price ladder never goes up with quantity; use the same rule for the quantity asked.
  const fromLadder=q.bulk||q.own?null:ladder.filter(r=>!r.missing&&r.qty<=qty&&!r.bulk).pop();
  const ownerPriced=!!q.ownerPrice,mine=Math.round(Math.max(0,Math.min(1000,Number(input.ownerPrice)||0))*100)/100;
  const base={garment:g,settings:s,ids,places,qty,sized:!!sized,ladder,ups:q.ups,up2x:q.up2x,up3x:q.up3x,costEach:q.costEach,source:q.cost.source,tier:q.tier,ownerPriced,ownerMin:s.ownerPriceMin,bulkHint:q.bulkHint,bulk:q.bulk||null,own:q.own||null,suggested:q.bulk||q.own||q.suggested?q.price:null,deco,oneSize:!!g.oneSize};
  const mineSet=(ownerPriced||!!input.ownerAny)&&mine>0;
  if(q.needsPrice&&!mineSet)return {...base,needsPrice:true,error:'',each:null,total:null,lines:[]};
  const each=mineSet?mine:fromLadder&&fromLadder.price<q.price?fromLadder.price:q.price;
  let lines;
  if(sized){
   const li=P.lineItems(s,g.id,sizes,ids,{deco,shipping,ownCost,...(mineSet?{price:mine}:{})});
   lines=(li?li.items:[]).map(x=>({name:x.name,description:x.description,size:SIZE_LABEL[x.size]||x.size,qty:x.quantity,unit:r2(mineSet?x.unit_price:x.unit_price-q.price+each)}));
  }else lines=[{name:g.name,description:(deco==='emb'?'Embroidery · ':'DTF · ')+places,size:'',qty,unit:each}];
  const total=r2(lines.reduce((n,x)=>n+x.qty*x.unit,0));
  const costEach=q.costEach;
  // Discounts: what the quote shows (standard prices, discounts) and what the customer pays.
  const dq=P.discountQuote(lines,{...(input.discount||{}),inPersonPct:s.inPersonPct});
  const pay=dq.total,payEach=qty?r2(pay/qty):0;
  return {...base,mineSet,each,total,lines,dq,pay,profitEach:r2(each-costEach),marginPct:each>0?Math.round(100*(each-costEach)/each):0,
   payProfit:r2(pay-costEach*qty),payMarginPct:pay>0?Math.round(100*(pay-costEach*qty)/pay):0,payEach};
 }
 // Lines for the register cart: one per price (sizes with the same price are combined).
 function cartLines(result){
  if(!result||result.error||result.needsPrice)return [];
  const byPrice=new Map(),f=result.dq&&result.total>0?result.dq.total/result.total:1;
  for(const x of result.lines){const k=Math.round(x.unit*f*100);const cur=byPrice.get(k)||{sizes:[],qty:0};cur.qty+=x.qty;if(x.size)cur.sizes.push(x.size);byPrice.set(k,cur)}
  const out=[];
  for(const [unit_cents,v] of byPrice){
   const sizes=v.sizes.length?' ('+v.sizes.join(', ')+')':'';
   const name=(result.garment.name+' · '+result.places+sizes).slice(0,120);
   let left=v.qty;while(left>0){const n=Math.min(999,left);out.push({name,qty:n,unit_cents});left-=n}
  }
  // After a discount, per-piece rounding can leave a few cents over or under: move them onto one piece
  // so the sale total is exactly what the quote says.
  const want=Math.round((result.dq?result.dq.total:result.total)*100),have=out.reduce((n,x)=>n+x.qty*x.unit_cents,0),diff=want-have;
  if(diff&&out.length){const last=out[out.length-1];if(last.qty>1){last.qty-=1;out.push({name:last.name,qty:1,unit_cents:last.unit_cents+diff})}else last.unit_cents+=diff}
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
  const dq=result.dq||{lines:result.lines,discountAmount:0,total:result.total};
  const rows=dq.lines.map(x=>`<tr><td>${esc(x.name)}${x.size?' · '+esc(x.size):''}<br><small>${esc(x.description)}</small></td><td>${x.qty}</td><td>${money(x.unit)}</td><td>${money(x.qty*x.unit)}</td></tr>`).join('');
  const disc=dq.discountAmount>0?`<p class="sub">Standard price ${money(dq.listSubtotal)}</p>${dq.inPersonAmount?`<p class="sub">In-person discount (${dq.inPersonPct}%) −${money(dq.inPersonAmount)}</p>`:''}${dq.extraAmount?`<p class="sub">Discount${dq.extraType==='Percent'?'':''} −${money(dq.extraAmount)}</p>`:''}`:'';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Soundside Print Co. quote</title><style>
body{font:14px/1.45 -apple-system,Segoe UI,Arial,sans-serif;color:#111;max-width:720px;margin:24px auto;padding:0 18px}
h1{font-size:24px;margin:0;color:#14284B;letter-spacing:.06em}header{border-bottom:4px solid #C4501E;padding-bottom:10px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:flex-end}
table{width:100%;border-collapse:collapse;margin:14px 0}th,td{text-align:left;padding:8px 6px;border-bottom:1px solid #ddd;vertical-align:top}th:nth-child(n+2),td:nth-child(n+2){text-align:right}
small{color:#555}.sub{text-align:right;margin:2px 0}.total{font-size:20px;text-align:right;font-weight:700}.note{color:#444;font-size:12px;margin-top:18px}
@media print{body{margin:0}}</style></head><body><header><div><h1>SOUNDSIDE PRINT CO.</h1><div>Custom apparel · Long Island, NY · persenapparel.com</div></div><div><strong>QUOTE</strong><br>${esc(date)}</div></header>
${customer?`<p><strong>For:</strong> ${esc(customer)}</p>`:''}
<table><thead><tr><th>Item</th><th>Qty</th><th>Each</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table>
${disc}<p class="total">Total ${money(dq.total)}</p>
${result.sized||result.oneSize||!upsText(result.ups)?'':`<p>Bigger sizes add per piece: ${esc(upsText(result.ups))}.</p>`}
<p class="note">This is a quote, not a bill. Prices include printing. Final price is confirmed when you approve your order. Quote good for 14 days.</p>
</body></html>`;
 }

 // ---------- Screen (browser only) ----------
 let dialog=null,opts={},state={garmentId:null,spots:{front:'front-full',back:'',sleeveL:'',sleeveR:''},custom:{},qty:12,sizes:{},showSizes:false,customer:'',find:'',cat:'',ownerPrice:'',ownCost:'',deco:'dtf',shipping:'',inPerson:false,discType:'None',discValue:''},last=null;
 const settingsApi=()=>root.PersenPOSSettings;
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}
 function btn(label,cls,fn){const b=el('button',cls,label);b.type='button';b.addEventListener('click',fn);return b}
 function pricingNow(){return settingsApi()?.pricing?.()||{settings:null,source:'starting'}}
 function build(){
  if(dialog)return dialog;
  dialog=el('dialog','qq-dialog');dialog.id='quick-quote-dialog';dialog.setAttribute('aria-labelledby','qq-title');
  dialog.innerHTML=`<div class="qq-head"><div><span class="qq-eyebrow">SOUNDSIDE PRINT CO.</span><h2 id="qq-title">Quick Quote</h2><p class="qq-source" data-qq="source"></p></div><button type="button" class="qq-close" data-qq="close" aria-label="Close Quick Quote">×</button></div>
  <div class="qq-body"><div class="qq-form">
   <fieldset class="qq-garments"><legend>Garment</legend><input class="qq-find" data-qq="find" type="search" placeholder="Search: gildan hoodie, 18500, polo…" aria-label="Search garments" autocomplete="off"><div class="qq-chips qq-cats" data-qq="cats"></div><div class="qq-chips" data-qq="garments"></div></fieldset>
   <fieldset><legend>Print</legend><div class="qq-spots" data-qq="spots"></div></fieldset>
   <fieldset><legend>How many</legend><div class="qq-qty"><button type="button" data-qq="minus" aria-label="One less">−</button><input data-qq="qty" type="number" inputmode="numeric" min="1" max="9999" aria-label="Quantity"><button type="button" data-qq="plus" aria-label="One more">+</button></div><div class="qq-chips qq-qchips" data-qq="qchips"></div>
    <button type="button" class="qq-link" data-qq="toggle-sizes">Enter sizes instead</button><div class="qq-sizes" data-qq="sizes" hidden></div></fieldset>
   <fieldset class="qq-disc"><legend>Discounts</legend><label class="qq-check"><input type="checkbox" data-qq="in-person"> <span data-qq="in-person-label">In-person discount</span></label>
    <div class="qq-disc-row"><select data-qq="disc-type" aria-label="Extra discount"><option value="None">No extra discount</option><option value="Percent">% off</option><option value="Fixed">$ off</option></select><input data-qq="disc-value" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" aria-label="Discount amount"></div></fieldset>
   <label class="qq-customer">Customer name (optional, for the printout)<input data-qq="customer" maxlength="120" autocomplete="off"></label>
  </div>
  <div class="qq-result" aria-live="polite"><div class="qq-price"><span>Price per shirt</span><strong data-qq="each">—</strong></div><div class="qq-total"><span data-qq="total-label">Total</span><strong data-qq="total">—</strong></div><p class="qq-detail" data-qq="detail"></p><div class="qq-mine" data-qq="mine" hidden><label>Decoration<select data-qq="deco"><option value="dtf">DTF print</option><option value="emb">Embroidery</option></select></label><label>Harsh's shipping for the whole order ($)<input data-qq="ship" type="number" inputmode="decimal" min="0" max="100000" step="0.01" placeholder="Blank = estimate"></label><label data-qq="own-cost-row">What it costs you per piece ($)<input data-qq="own-cost" type="number" inputmode="decimal" min="0" max="10000" step="0.01" placeholder="Blank = made from Ninja"></label><label>Price to charge per piece<input data-qq="mine-price" type="number" inputmode="decimal" min="0" max="1000" step="0.25" placeholder="Blank = suggested"></label><p data-qq="mine-hint"></p></div><p class="qq-owner" data-qq="owner" hidden></p><div class="qq-ladder" data-qq="ladder"></div><p class="qq-error" data-qq="error" role="alert" hidden></p>
   <div class="qq-actions"><button type="button" class="qq-primary" data-qq="add">Add to sale</button><button type="button" data-qq="estimate" hidden>Make an estimate</button><button type="button" data-qq="print">Print for customer</button></div><p class="qq-status" data-qq="status" role="status"></p></div></div>`;
  const $=k=>dialog.querySelector(`[data-qq="${k}"]`);
  $('close').onclick=()=>close();
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  $('qty').addEventListener('input',()=>{state.qty=Number($('qty').value)||1;render()});
  $('minus').onclick=()=>{state.qty=Math.max(1,(Number(state.qty)||1)-1);render()};
  $('plus').onclick=()=>{state.qty=Math.min(9999,(Number(state.qty)||0)+1);render()};
  $('customer').addEventListener('input',()=>{state.customer=$('customer').value});
  $('in-person').addEventListener('change',()=>{state.inPerson=$('in-person').checked;renderResult()});
  $('disc-type').addEventListener('change',()=>{state.discType=$('disc-type').value;renderResult()});
  $('disc-value').addEventListener('input',()=>{state.discValue=$('disc-value').value;renderResult()});
  $('find').addEventListener('input',()=>{state.find=$('find').value;render()});
  $('mine-price').addEventListener('input',()=>{state.ownerPrice=$('mine-price').value;renderResult()});
  $('own-cost').addEventListener('input',()=>{state.ownCost=$('own-cost').value;renderResult()});
  $('deco').addEventListener('change',()=>{state.deco=$('deco').value;renderResult()});
  $('ship').addEventListener('input',()=>{state.shipping=$('ship').value;renderResult()});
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
  // Search box, then category chips, then the garments in that category (or the search matches).
  const cur=s.garments.find(g=>g.id===state.garmentId);if(!state.cat)state.cat=cur?.cat||'';
  const cats=P.categories?P.categories(s):[];const cHost=$('cats');cHost.replaceChildren();
  for(const c of cats){const b=btn(c,'qq-chip qq-cat'+(c===state.cat&&!state.find?' on':''),()=>{state.cat=c;state.find='';$('find').value='';render()});b.setAttribute('aria-pressed',String(c===state.cat&&!state.find));cHost.append(b)}
  cHost.hidden=!!state.find;
  const shown=state.find&&P.findGarments?P.findGarments(s,state.find).slice(0,40):s.garments.filter(g=>!state.cat||g.cat===state.cat);
  const gHost=$('garments');gHost.replaceChildren();
  if(!shown.length)gHost.append(el('p','qq-none','No garments match. Try a brand, style number or type.'));
  for(const g of shown){const b=btn(g.name,'qq-chip'+(g.id===state.garmentId?' on':''),()=>{state.garmentId=g.id;render()});b.setAttribute('aria-pressed',String(g.id===state.garmentId));gHost.append(b)}
  renderSpots(s);
  const qty=$('qty');if(document.activeElement!==qty)qty.value=String(state.qty);
  const quantities=settingsApi()?.current?.()?.quickQuote?.quantities||[1,6,12,24,48,100];
  const qc=$('qchips');qc.replaceChildren();
  for(const n of quantities){const b=btn(String(n),'qq-chip'+(Number(state.qty)===n&&!state.showSizes?' on':''),()=>{state.qty=n;state.showSizes=false;state.sizes={};render()});qc.append(b)}
  const one=!!cur?.oneSize;$('toggle-sizes').hidden=one;if(one&&state.showSizes){state.showSizes=false;state.sizes={}}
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
  const r=last=compute({pricing:pricing.settings,garmentId:state.garmentId,spots:state.spots,custom:state.custom,qty:state.qty,sizes:state.showSizes?state.sizes:null,quantities:settingsApi()?.current?.()?.quickQuote?.quantities,ownerPrice:state.ownerPrice,ownCost:opts.ownerView?.()?state.ownCost:'',ownerAny:!!opts.ownerView?.(),deco:state.deco,shipping:Number(state.shipping)||0,discount:{inPerson:state.inPerson,type:state.discType,value:Number(state.discValue)||0}});
  $('in-person-label').textContent=`In-person discount: show the standard price ${r.settings?.inPersonPct??10}% higher, then take ${r.settings?.inPersonPct??10}% off`;
  $('in-person').checked=state.inPerson;$('disc-type').value=state.discType;
  const err=$('error');err.hidden=!r.error;err.textContent=r.error||'';
  const isOwner=!!opts.ownerView?.();
  // 100+ pieces: price suggested from Harsh's cost; the owner can change it. Cost details are shown to the owner only.
  const mineBox=$('mine');mineBox.hidden=!(r.ownerPriced||(isOwner&&r.garment&&!r.error));$('own-cost-row').hidden=!isOwner;
  if(!mineBox.hidden){if(document.activeElement!==$('own-cost'))$('own-cost').value=state.ownCost||'';const inp=$('mine-price');if(document.activeElement!==inp)inp.value=state.ownerPrice;
   if(document.activeElement!==$('deco'))$('deco').value=state.deco;if(document.activeElement!==$('ship'))$('ship').value=state.shipping;$('ship').closest('label').hidden=!r.bulk;
   const b=r.bulk,o=r.own;$('mine-hint').textContent=o?(`Suggested ${money(r.suggested)} each`+(isOwner?` = your cost ${money(o.each)} + your handling ${money(o.handling)} + profit ${money(o.profitEach)}. You make ${money(r2((r.mineSet?r.each:r.suggested)-o.each))} a piece.`:'')+(r.mineSet?' Using your price.':'')):!r.ownerPriced?'Made by Harsh or embroidered? Type what it costs you and the fair price is worked out.':b?(`Suggested ${money(r.suggested)} each`+(isOwner?` = (Harsh ${money(b.base)} + shipping ${money(b.ship)}${b.shipEstimated?' estimate':''} + your handling ${money(b.handling)}) + ${b.markupPct}% profit${b.fleecePct?` + ${b.fleecePct}% hoodie raise`:''}${b.formulaPrice&&b.formulaPrice<r.suggested?` = ${money(b.formulaPrice)}, raised to keep your price scale smooth`:''}. You make ${money(r2((r.mineSet?r.each:r.suggested)-b.each))} a piece.`+(b.shipEstimated?' Type Harsh\'s shipping to finalize.':''):'. The owner checks 100+ prices.')+(r.mineSet?' Using your price.':' Type a price to change it.')):r.suggested?(`Suggested ${money(r.suggested)} each, from ${isOwner?'your':'the'} Ninja cost.`+(r.mineSet?' Using your price.':isOwner?' If Harsh makes it, type your price.':' The owner can change it.')):`${r.ownerMin}+ pieces: you set the price.`+(isOwner?` No Harsh ${r.deco==='emb'?'embroidery':'DTF'} price for this garment yet: add it in Settings to get a suggested price.`:' Ask the owner for the price per piece.')}
  const ok=!r.error&&!r.needsPrice&&r.qty>0;

  const disc=ok&&r.dq.discountAmount>0;
  $('each').textContent=ok?money(disc?r.payEach:r.each):'—';
  $('total-label').textContent=ok?(disc?`Customer pays for ${r.qty}`:`Total for ${r.qty}`):'Total';
  $('total').textContent=ok?money(r.pay):'—';
  $('detail').textContent=r.garment&&!r.error?`${r.garment.name} · ${r.places}${r.sized||r.oneSize||!upsText(r.ups)?'':` · ${upsText(r.ups)} each`}`:'';
  const owner=$('owner');
  owner.hidden=!ok||!isOwner;
  owner.textContent=ok&&isOwner?`Owner only: your cost ${money(r.costEach)} each · profit ${disc?money(r.payProfit)+' total after discounts ('+r.payMarginPct+'%)'+(r.payProfit<0?' ⚠ loses money':''):money(r.profitEach)+' each ('+r.marginPct+'%)'}${r.bulk?' (your handling + profit) · made by Harsh':r.source==='india'?' · cheapest made by your bulk supplier':''}`:'';
  const lad=$('ladder');lad.replaceChildren();
  if(r.garment&&!r.error){lad.append(el('span','qq-ladder-title',r.own?'Price per shirt by quantity if pressed from Ninja':'Price per shirt by quantity'));for(const row of r.ladder){if(row.missing)continue;const c=el('span','qq-step'+(r.qty>=row.qty&&!r.ladder.some(x=>!x.missing&&x.qty>row.qty&&r.qty>=x.qty)?' on':''));c.append(el('b','',row.qty+(row.qty>1?'+':'')),el('span','',row.bulk?'≈ '+money(row.price):row.needsPrice?'You set':money(row.price)));lad.append(c)}}
  const add=$('add'),est=$('estimate');est.hidden=true;
  const canAdd=ok&&!!opts.canAddToSale?.();add.hidden=!opts.addToSale;add.disabled=!canAdd;
  add.title=canAdd?'':'Owner shift needed to put a custom price on a sale';
  est.disabled=!ok||!opts.canMakeEstimate?.();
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
 return Object.freeze({open,close,compute,cartLines,estimateItems,quoteHtml,placementIds,upsText,isOpen:()=>!!dialog?.open});
});
