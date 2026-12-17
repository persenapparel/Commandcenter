'use strict';
// Pricing page for the Command Center. Maths in pricing.js; dashboard data from window.PersenCC.
// Saved to the owner-only table cc_pricing (keys 'settings' and 'job_costs'); falls back to this browser if it can't load.
window.PersenPricingUI=(()=>{
 const P=()=>window.PersenPricing, CC=()=>window.PersenCC;
 const LKEY='persen_pricing_v1';
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const usd=n=>n==null||!Number.isFinite(Number(n))?'—':'$'+Number(n).toFixed(2);
 const r2=n=>Math.round(n*100)/100;
 const SIZE_LABEL={S:'S',M:'M',L:'L',XL:'XL',XXL:'2XL',XXXL:'3XL',XXXXL:'4XL',XXXXXL:'5XL','One size':'One size'};
 const upsText=s=>['XXL','XXXL','XXXXL','XXXXXL'].filter(z=>s.ups?.[z]>0).map(z=>SIZE_LABEL[z]+' +'+usd(s.ups[z])).join(' · ');
 // Garment <option>s grouped by category.
 const garmentOptions=(s,sel)=>{const P0=window.PersenPricing;return (P0.categories?P0.categories(s):['']).map(c=>`<optgroup label="${esc(c)}">${s.garments.filter(g=>g.cat===c).map(g=>`<option value="${esc(g.id)}"${g.id===sel?' selected':''}>${esc(g.name)}</option>`).join('')}</optgroup>`).join('')};
 let state={settings:null,jobCosts:{},loaded:false,where:'account',issue:''};
 let tab='quote',showCost=true,busy=false,dealWho='';
 // Where prints can go. A spot holds a saved size id, 'custom' (typed-in size) or '' (no print).
 const SPOTS=[['front','Front','front'],['back','Back','back'],['sleeveL','Left sleeve','sleeve'],['sleeveR','Right sleeve','sleeve']];
 let sheetSpots={front:'front',back:'back'};
 let form={garment:'tee',spots:{front:'front',back:'back',sleeveL:'',sleeveR:''},custom:{front:{w:10,h:10},back:{w:10,h:10},sleeveL:{w:3,h:3},sleeveR:{w:3,h:3}},sizes:{S:0,M:0,L:0,XL:0,XXL:0,XXXL:0,XXXXL:0,XXXXXL:0},ownerPrice:0,deco:'dtf',shipping:0,inPerson:false,discType:'None',discValue:0,source:'best',blank:null,design:'',contact:'',name:'',email:''};
 const S=()=>P().normalize(state.settings);
 // Blanks on hand come from Inventory (stock_items). A blank is a product name, plus a color when it has one.
 const blankId=r=>String(r.product_name||r.sku||'').trim()+(r.color?' | '+String(r.color).trim():'');
 function blanks(){const m=new Map();for(const r of CC().data().stock||[]){const id=blankId(r);if(!id.trim())continue;if(!m.has(id))m.set(id,[]);m.get(id).push(r)}return [...m.entries()].sort((a,b)=>a[0].localeCompare(b[0]))}
 function blankOptions(selected,none){const list=blanks();const ids=list.map(x=>x[0]);return `<option value="">${none}</option>${list.map(([id,rows])=>`<option value="${esc(id)}"${id===selected?' selected':''}>${esc(id)} (${rows.reduce((n,r)=>n+(Number(r.quantity)||0),0)} on hand)</option>`).join('')}${selected&&!ids.includes(selected)?`<option value="${esc(selected)}" selected>${esc(selected)} (not in inventory)</option>`:''}`}
 function blankFor(g){return form.blank!=null?form.blank:(g?.blank||'')}
 async function load(){
  try{
   const {data,error}=await PA.db.from('cc_pricing').select('key,value');
   if(error)throw error;
   const row=k=>(data||[]).find(r=>r.key===k)?.value;
   state={...state,settings:row('settings')||null,jobCosts:row('job_costs')||{},loaded:true,where:'account',issue:''};
  }catch(e){
   let local={};try{local=JSON.parse(localStorage.getItem(LKEY)||'{}')||{}}catch(_){}
   state={...state,settings:local.settings||null,jobCosts:local.jobCosts||{},loaded:true,where:'device',issue:String(e?.message||e).slice(0,160)};
  }
 }
 async function save(key,value){
  if(state.where==='account'){
   const {error}=await PA.db.from('cc_pricing').upsert({key,value,updated_at:new Date().toISOString()},{onConflict:'key'});
   if(error)throw error;
  }else{
   try{localStorage.setItem(LKEY,JSON.stringify({settings:state.settings,jobCosts:state.jobCosts}))}catch(_){throw Error('This browser would not save it.')}
  }
 }
 async function saveSettings(next,note){state.settings=P().normalize(next);await save('settings',state.settings);CC().toast(note||'Pricing saved.');draw()}
 // ---------- views ----------
 const TABS=[['quote','🧮','Quote a job'],['sheet','📋','Price sheet'],['garments','👕','My garments'],['costs','⚙️','Costs & profit'],['profit','📈','Profit check'],['deals','⭐','Customer prices']];
 function view(){return `<div id="pr-root" class="pr-root" role="region" aria-label="Pricing">Loading pricing…</div>`}
 function shell(){
  const s=S();
  return `${state.where==='device'?`<div class="owner-flag">Pricing is saved on this device only right now (${esc(state.issue||'account storage unavailable')}). Your numbers still work; they just won't sync to your other devices.</div>`:''}
  <div class="pr-tabs" role="tablist">${TABS.map(([k,i,t])=>`<button type="button" role="tab" class="pr-tab${tab===k?' on':''}" aria-selected="${tab===k}" data-pr-tab="${k}"><span aria-hidden="true">${i}</span> ${t}</button>`).join('')}</div>
  <div class="pr-body">${tab==='sheet'?sheetView(s):tab==='garments'?garmentsView(s):tab==='costs'?costsView(s):tab==='profit'?profitView():tab==='deals'?dealsView(s):quoteView(s)}</div>`;
 }
 // The prints chosen for each spot, as the maths wants them ({name,w,h}).
 function placesFor(s,spots,custom){
  const out=[];for(const [k,label] of SPOTS){const v=spots[k];if(!v)continue;
   if(v==='custom'){const c=custom?.[k]||{};const w=Number(c.w),h=Number(c.h);if(w>0&&h>0)out.push({id:'custom-'+k,spot:k,name:label+' (custom)',w,h});continue}
   const p=s.placements.find(x=>x.id===v);if(p)out.push({...p,name:label+': '+p.name})}
  return out;
 }
 function spotSelect(s,k,label,kind,value,name,allowCustom){
  const opts=s.placements.filter(p=>p.spot===kind);
  return `<select name="${name}" aria-label="${esc(label)} print"><option value="">No print</option>${opts.map(p=>`<option value="${esc(p.id)}"${p.id===value?' selected':''}>${esc(p.name)} · ${p.w}" × ${p.h}"</option>`).join('')}${allowCustom?`<option value="custom"${value==='custom'?' selected':''}>Custom size…</option>`:''}</select>`;
 }
 function spotRows(s){
  return SPOTS.map(([k,label,kind])=>{const v=form.spots[k]||'',c=form.custom[k];
   return `<div class="pr-spot"><span class="pr-spot-name">${label}</span>${spotSelect(s,k,label,kind,v,'spot_'+k,true)}${v==='custom'?`<span class="pr-wh"><input name="w_${k}" type="number" inputmode="decimal" min="0.5" max="22" step="0.25" value="${esc(c.w)}" aria-label="${label} width in inches"> × <input name="h_${k}" type="number" inputmode="decimal" min="0.5" max="30" step="0.25" value="${esc(c.h)}" aria-label="${label} height in inches"> in</span>`:''}</div>`}).join('');
 }
 function quoteView(s){
  const contacts=(CC().data().contacts||[]).slice().sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||'')));
  return `<section class="owner-section"><span class="eyebrow">QUOTE A JOB</span><h2>What does this order cost, and what should I charge?</h2>
  <form id="pr-quote" class="tl-form pr-form" autocomplete="off">
   <div class="pr-grid"><label><span>Find a garment</span><input name="gfind" type="search" placeholder="gildan hoodie, 18500, polo…" autocomplete="off" data-pr-find="garment"></label><label><span>Garment</span><select name="garment">${garmentOptions(s,form.garment)}</select></label>
   <label><span>Who makes it</span><select name="source"><option value="best"${form.source==='best'?' selected':''}>Cheapest option</option><option value="inhouse"${form.source==='inhouse'?' selected':''}>Me (Ninja DTF)</option><option value="india"${form.source==='india'?' selected':''}>My bulk supplier</option></select><small class="owner-mini">The customer's price stays the same either way. This only changes your cost and profit.</small></label>
   <label><span>Blank from inventory</span><select name="blank">${blankOptions(blankFor(s.garments.find(g=>g.id===form.garment)),'— Not set —')}</select></label></div>
   <fieldset class="pr-fs"><legend>Prints and design size</legend>${spotRows(s)}<small class="owner-mini">Pick a size, or "Custom size…" to type the design's width × height in inches. The cost uses the real size on the gang sheet.</small></fieldset>
   <fieldset class="pr-fs"><legend>How many of each size</legend><div class="pr-sizes">${P().SIZES.map(z=>`<label><span>${SIZE_LABEL[z]}</span><input type="number" inputmode="numeric" min="0" max="100000" step="1" name="size_${z}" value="${form.sizes[z]||''}" placeholder="0"></label>`).join('')}</div></fieldset>
   <fieldset class="pr-fs"><legend>Not pressed from Ninja? (Harsh, embroidery…)</legend><div class="pr-grid">
    <label><span>Decoration</span><select name="deco"><option value="dtf"${form.deco!=='emb'?' selected':''}>DTF print</option><option value="emb"${form.deco==='emb'?' selected':''}>Embroidery</option></select></label>
    ${s.india.auto?'':'<!--'}<label><span>Harsh's shipping for this whole order ($)</span><input name="shipping" type="number" inputmode="decimal" min="0" max="100000" step="0.01" value="${form.shipping||''}" placeholder="Blank = estimate ${usd(s.india.shippingEach)} a piece"></label>${s.india.auto?'':'-->'}
    <label><span>What it costs you per piece ($)</span><input name="own_cost" type="number" inputmode="decimal" min="0" max="10000" step="0.01" value="${form.ownCost||''}" placeholder="Blank = made from Ninja"></label>
    <label><span>Price to charge per piece ($)</span><input name="owner_price" type="number" inputmode="decimal" min="0" max="1000" step="0.25" value="${form.ownerPrice||''}" placeholder="Blank = use the suggested price"></label></div>
    <small class="owner-mini">${s.india.auto?`From ${esc(s.ownerPriceMin)} pieces the price is suggested from Harsh's cost + shipping + your ${usd(s.india.handlingEach)} handling fee + profit. Check it, then keep it or type your own.`:`Type what you pay per piece (Harsh, embroidery, with shipping) and the fair price is worked out for you: your cost + your ${usd(s.india.handlingEach)} handling fee + the profit for this order size. Leave it blank and the price comes from your Ninja cost. Type a price to charge only if you want something different.`} Size add-ons are still added.</small></fieldset>
   <fieldset class="pr-fs"><legend>Discounts</legend><div class="pr-grid">
    <label class="pr-check"><input type="checkbox" name="in_person"${form.inPerson?' checked':''}> In-person discount: show the standard price (${esc(s.inPersonPct)}% higher), then take ${esc(s.inPersonPct)}% off. They pay your normal price.</label>
    <label><span>Extra discount</span><select name="disc_type">${[['None','None'],['Percent','% off'],['Fixed','$ off']].map(([v,t])=>`<option value="${v}"${form.discType===v?' selected':''}>${t}</option>`).join('')}</select></label>
    <label><span>Amount (% or $)</span><input name="disc_value" type="number" inputmode="decimal" min="0" max="100000" step="0.01" value="${form.discValue||''}" placeholder="0"></label></div>
    <small class="owner-mini">Only show the higher standard price if you really charge it to customers who don't order in person (online or phone orders).</small></fieldset>
   <label><span>Design / notes for the invoice (optional)</span><input name="design" maxlength="250" value="${esc(form.design)}" placeholder="e.g. Team logo, white ink"></label>
  </form><div id="pr-quote-out">${quoteOut(s)}</div></section>
  <section class="owner-section"><span class="eyebrow">TURN IT INTO AN ESTIMATE OR INVOICE</span><h2>Send it to the customer</h2><p>Creates a <strong>draft</strong> in Estimates or Invoices with every size and price filled in. Nothing reaches the customer until you check the draft and send it yourself; a pay link won't open for a draft. From there you send it, collect signatures, or make a pay link like any other invoice. Your cost is saved privately for the profit check; customers never see it.</p>
  <form id="pr-make" class="tl-form pr-form" autocomplete="off"><div class="pr-grid"><label><span>Existing customer</span><select name="contact"><option value="">— New / not saved —</option>${contacts.map(c=>`<option value="${esc(c.id)}"${c.id===form.contact?' selected':''}>${esc(c.full_name||c.email||'(no name)')}</option>`).join('')}</select></label>
  <label><span>Customer name</span><input name="name" maxlength="150" value="${esc(form.name)}" placeholder="Required if not picked"></label><label><span>Customer email</span><input name="email" type="email" maxlength="250" value="${esc(form.email)}"></label></div>
  <div class="pr-actions"><button type="button" class="btn ghost" data-pr="make" data-doc="Estimate">Create estimate</button><button type="button" class="btn primary" data-pr="make" data-doc="Invoice">Create invoice</button></div></form></section>`;
 }
 function readQuote(){
  const f=document.getElementById('pr-quote');if(!f)return;
  // Remember a blank picked here only when it differs from the garment's linked blank.
  if(f.elements.garment.value!==form.garment)form.blank=null;else{const v=f.elements.blank.value,d=S().garments.find(g=>g.id===form.garment)?.blank||'';form.blank=v===d?null:v}
  form.garment=f.elements.garment.value;form.source=f.elements.source.value;form.design=f.elements.design.value;
  for(const [k] of SPOTS){form.spots[k]=f.elements['spot_'+k]?.value||'';const w=Number(f.elements['w_'+k]?.value),h=Number(f.elements['h_'+k]?.value);if(f.elements['w_'+k])form.custom[k]={w:w>0?Math.min(22,w):'',h:h>0?Math.min(30,h):''}}
  form.inPerson=!!f.elements.in_person?.checked;form.discType=['Percent','Fixed'].includes(f.elements.disc_type?.value)?f.elements.disc_type.value:'None';
  {const x=Number(f.elements.disc_value?.value);form.discValue=Number.isFinite(x)&&x>0?Math.min(form.discType==='Percent'?100:100000,Math.round(x*100)/100):0}
  {const x=Number(f.elements.owner_price?.value);form.ownerPrice=Number.isFinite(x)&&x>0&&x<=1000?Math.round(x*100)/100:0}
  {const x=Number(f.elements.own_cost?.value);form.ownCost=Number.isFinite(x)&&x>0&&x<=10000?Math.round(x*100)/100:0}
  form.deco=f.elements.deco?.value==='emb'?'emb':'dtf';{const x=Number(f.elements.shipping?.value);form.shipping=Number.isFinite(x)&&x>0&&x<=100000?Math.round(x*100)/100:0}
  for(const z of P().SIZES){const n=Number(f.elements['size_'+z].value);form.sizes[z]=Number.isSafeInteger(n)&&n>0&&n<=100000?n:0}
  const m=document.getElementById('pr-make');if(m){form.contact=m.elements.contact.value;form.name=m.elements.name.value;form.email=m.elements.email.value}
 }
 function discountsFor(s,li){return P().discountQuote(li.items.map(x=>({...x,qty:x.quantity,unit:x.unit_price})),{inPerson:form.inPerson,inPersonPct:s.inPersonPct,type:form.discType,value:form.discValue})}
 function quoteOut(s){
  const li=P().lineItems(s,form.garment,form.sizes,placesFor(s,form.spots,form.custom),{design:form.design,source:form.source,price:form.ownerPrice,deco:form.deco,shipping:form.shipping,ownCost:form.ownCost,deal:P().dealFor(s,form.contact)});
  if(!li){const q=P().SIZES.reduce((n,z)=>n+(form.sizes[z]||0),0);return `<div class="owner-empty">${q?(form.source==='india'?'Your bulk supplier needs a price for this garment (My garments) and at least '+esc(S().india.minQty)+' pieces.':'Pick a garment.'):'Enter how many of each size to see the price.'}</div>`}
  const r=li.quote,c=r.cost,other=r.bulk&&r.bulk.deco==='emb'?null:c.source==='inhouse'?r.india:r.inhouse;
  if(r.needsPrice&&!li.ownerSet)return `<div class="owner-empty pr-mine"><strong>${li.qty} pieces: you set the price.</strong> Type your price per piece above. ${s.india.auto?`There's no Harsh ${form.deco==='emb'?'embroidery':'DTF'} price for this garment yet: ask him, then add it on My garments and the price will be suggested for you.`:`There's no blank cost for this garment yet: add it on My garments and the price will be worked out for you.`}</div>`;
  const each=li.ownerSet?form.ownerPrice:li.special?li.special.price:r.price,dq=discountsFor(s,li),pay=dq.total,profit=r2(pay-li.cost);
  const o=r.own,ownLine=o?`<div class="pr-bulk"><strong>${li.ownerSet?'Suggested was':'Suggested price'} ${usd(r.price)} each</strong> = your cost ${usd(o.each)} + your handling ${usd(o.handling)} + profit ${usd(o.profitEach)}${r.smoothed?' (raised to keep your price scale smooth)':''}. <br>You make ${usd(r2((li.ownerSet?form.ownerPrice:r.price)-o.each))} a piece (handling + profit).</div>`:'';
  const b=r.bulk,bulkLine=b?`<div class="pr-bulk${b.shipEstimated?' pr-est':''}"><strong>${li.ownerSet?'Suggested was':'Suggested price'} ${usd(r.price)} each</strong> = (Harsh ${usd(b.base)}${b.extra?` + extra prints ${usd(b.extra)}`:''}${b.duty?` + duty ${usd(b.duty)}`:''} + shipping ${usd(b.ship)}${b.shipEstimated?' (estimate)':''}${b.fee?` + order fee ${usd(b.fee)}`:''} + your handling ${usd(b.handling)}) + ${b.markupPct}% profit${b.fleecePct?` + ${b.fleecePct}% hoodie raise`:''}, rounded up${r.smoothed?` = ${usd(b.formulaPrice)}, raised to ${usd(r.price)} to keep your price scale smooth (each quantity step at most ${esc(S().maxStepDrop)}% cheaper than the one before)`:''}. <br>You make <strong>${usd(r2((li.ownerSet?form.ownerPrice:r.price)-b.each))} a piece</strong> (handling ${usd(b.handling)} + profit ${usd(r2((li.ownerSet?form.ownerPrice:r.price)-b.each-b.handling))}).${b.shipEstimated?' <em>Shipping is an estimate: type Harsh\'s real shipping above to finalize.</em>':''}</div>`:'';
  const how=c.source==='own'?'Made outside Ninja (Harsh, embroidery…): your cost is what you typed.':c.source==='inhouse'?(c.sheets.shared?`Shares a ${c.sheets.usualFt} ft gang sheet with other orders (about ${c.sheets.feet} ft of it).`:`Order ${c.sheets.sheets.map(f=>f+' ft').join(' + ')} of gang sheet (${c.inches}" of transfers).`):`Made by Harsh${c.leadDays?`: about ${esc(c.leadDays)} days`:''}${b?` (${b.deco==='emb'?'embroidery':'DTF'})`:''}. Your cost includes his price and shipping${b?'':', duty and order fee you entered'}.`;
  return `<div class="tl-sum pr-sum"><div><span>Charge each${li.ownerSet?' (your price)':li.special?' (special price)':''}</span><strong>${usd(each)}</strong><small>${r.garment.oneSize?'One size':esc(upsText(s))}</small></div><div><span>${dq.discountAmount?'Customer pays':'Order total'}</span><strong>${usd(pay)}</strong><small>${li.qty} pieces${dq.discountAmount?' · '+esc(dq.note):''}</small></div><div><span>Your cost</span><strong>${usd(li.cost)}</strong><small>${usd(r.costEach)} each</small></div><div class="${pay>0&&100*profit/pay<20?'pr-warn':''}"><span>Your profit</span><strong>${usd(profit)}</strong><small>${pay>0?Math.round(100*profit/pay):0}% of what they pay</small></div></div>
  ${li.special?`<div class="pr-bulk"><strong>Special price for ${esc(P().dealFor(s,form.contact)?.name||'this customer')}: ${usd(li.special.price)} each</strong> (usual ${usd(li.special.normal)}${li.special.how==='pct'?', '+esc(P().dealFor(s,form.contact)?.pct)+'% off':', their set price'}). Size fees stay full price.</div>`:''}${bulkLine}${ownLine}
  ${dq.discountAmount?`<p class="owner-mini pr-disc">Quote shows: standard price ${usd(dq.listSubtotal)}${dq.inPersonAmount?` · in-person discount (${esc(dq.inPersonPct)}%) −${usd(dq.inPersonAmount)}`:''}${dq.extraAmount?` · discount −${usd(dq.extraAmount)}`:''} · <strong>they pay ${usd(pay)}</strong>${profit<0?' · ⚠ this loses money':''}</p>`:''}
  <p class="owner-mini">${how} ${c.source==='inhouse'?`Cost each: blank ${usd(c.blank)} + transfers ${usd(c.transfers)} + pressing and supplies.`:''}${b||o?'':S().profitMode==='dollars'?` Profit at ${li.qty} pieces: ${usd(P().profitFor(S(),li.qty))} a shirt${P().isFleece(r.garment)?` + ${usd(S().fleeceDollars)} on hoodies and sweatshirts`:''}.`:` Profit target at ${li.qty} pieces: ${r.tier.margin}% (minimum ${usd(S().minProfit)} a shirt).${r.smoothed?` Raised from ${usd(r.smoothedFrom)} to keep your price scale smooth.`:''}`}</p>
  ${other?`<p class="owner-mini">${other.source==='india'?'Your bulk supplier':'Making it yourself'} would cost ${usd(other.each)} each (${other.each<r.costEach?'cheaper':'more'}).</p>`:''}
  ${blankOut(s,r.garment,c.source)}
  <table class="pr-table"><thead><tr><th>Size</th><th>Qty</th><th>Each</th><th>Line</th></tr></thead><tbody>${dq.lines.map(x=>`<tr><td>${x.fee?esc(x.name):SIZE_LABEL[x.size]}</td><td>${x.quantity}</td><td>${usd(x.unit)}</td><td>${usd(x.quantity*x.unit)}</td></tr>`).join('')}</tbody></table>`;
 }
 // What blanks to buy for this job, after what is already in inventory.
 function blankOut(s,g,source){
  if(source==='india')return `<div class="pr-blanks"><strong>Blanks:</strong> your bulk supplier provides the blanks, so you don't need to order any.</div>`;
  const id=blankFor(g);
  if(!id)return `<div class="pr-blanks"><strong>Blanks to order:</strong> pick the blank you're using above (or link one on My garments) to check your inventory first.</div>`;
  const rows=(blanks().find(x=>x[0]===id)||[null,[]])[1],b=P().blankOrder(form.sizes,rows);
  const L=z=>SIZE_LABEL[z];
  const head=b.order===0?`✅ You have enough ${esc(id)} in inventory. Don't order blanks for this job.`:b.have===0?`🛒 Order ${b.order} ${esc(id)} blank${b.order===1?'':'s'}. None of these sizes are in inventory.`:`🛒 Order ${b.order} ${esc(id)} blank${b.order===1?'':'s'}. You already have ${b.have} in inventory.`;
  return `<div class="pr-blanks${b.order?' pr-order':' pr-enough'}"><strong>${head}</strong><table class="pr-table"><thead><tr><th>Size</th><th>Need</th><th>In inventory</th><th>Order</th></tr></thead><tbody>${b.rows.map(r=>`<tr><td>${L(r.size)}</td><td>${r.need}</td><td>${r.have}</td><td>${r.order?`<strong>${r.order}</strong>`:'Don\'t order'}</td></tr>`).join('')}</tbody></table><small class="owner-mini">Inventory counts don't change until you update them on the Inventory page.</small></div>`;
 }
 function sheetView(s){
  const ids=placesFor(s,sheetSpots,{});
  return `<section class="owner-section"><div class="owner-row"><div><span class="eyebrow">PRICE SHEET</span><h2>Price per shirt by quantity</h2><p>Bigger orders get a lower price per shirt, and every price still covers your cost and profit. "Your price" shows the prices you entered on My garments, for comparison.</p></div><div class="pr-actions"><button type="button" class="btn ghost sm" data-pr="print-sheet">🖨 Print for customers</button><button type="button" class="btn ghost sm" data-pr="copy-sheet">Copy as text</button></div></div>
  <div class="pr-chips pr-sheet-pick">${SPOTS.slice(0,2).map(([k,label,kind])=>`<label class="pr-spot"><span class="pr-spot-name">${label}</span>${spotSelect(s,k,label,kind,sheetSpots[k]||'','sheet_'+k,false)}</label>`).join('')}<label class="pr-check"><input type="checkbox" data-pr="showcost"${showCost?' checked':''}> Show my cost & profit</label></div>
  <div class="pr-scroll"><table class="pr-table pr-sheet"><thead><tr><th>Garment</th>${P().QTYS.map(q=>`<th>${q===1?'1':q+'+'}</th>`).join('')}</tr></thead><tbody>${s.garments.map((g,gi)=>{const rows=P().sheet(s,g.id,ids);return `${gi===0||s.garments[gi-1].cat!==g.cat?`<tr class="pr-cat"><th colspan="${P().QTYS.length+1}">${esc(g.cat)}</th></tr>`:''}<tr><th>${esc(g.name)}</th>${rows.map(r=>r.missing?'<td>—</td>':r.bulk?`<td><strong>${usd(r.price)}</strong><small>suggested · Harsh</small>${showCost?`<small>cost ${usd(r.costEach)} · you make ${usd(r.bulk.youEach)}</small>`:''}${r.mine?`<small>your price ${usd(r.mine)}</small>`:''}</td>`:r.needsPrice?`<td><strong>You set</strong>${r.mine?`<small>your price ${usd(r.mine)}</small>`:''}</td>`:`<td><strong>${usd(r.price)}</strong>${showCost?`<small>cost ${usd(r.costEach)} · ${r.marginPct}%</small>`:''}${r.mine?`<small class="${r.mineProfitEach<0?'pr-bad':r.mineMarginPct<20?'pr-thin':''}">your price ${usd(r.mine)}${showCost?' · '+r.mineMarginPct+'%':''}</small>`:''}</td>`).join('')}</tr>`}).join('')}</tbody></table></div>
  <p class="owner-mini">Bigger sizes add per piece: ${esc(upsText(s))}. ${s.india.auto?`${esc(s.ownerPriceMin)}+ pieces: suggested from Harsh's DTF price with estimated shipping ("You set" where there's no Harsh price yet); the printed and copied sheets say "call for price" so you can finalize with real shipping.`:`Every price comes from your Ninja cost, ${esc(s.ownerPriceMin)}+ too. When Harsh makes an order, type your own price on the quote.`} Prices round up to the next ${usd(s.roundTo)}.</p></section>`;
 }
 function sheetLabel(s){return placesFor(s,sheetSpots,{}).map(p=>p.name+' '+p.w+'" × '+p.h+'"').join(' + ')||'Blank, no print'}
 function sheetText(s){const ids=placesFor(s,sheetSpots,{}),label=sheetLabel(s);return `Persen Apparel custom DTF pricing (${label}), price per shirt\n`+s.garments.map(g=>g.name+': '+P().sheet(s,g.id,ids).filter(r=>!r.missing).map(r=>(r.qty===1?'1':r.qty+'+')+' '+(r.needsPrice||r.bulk?'call for price':usd(r.price))).join(' · ')).join('\n')+`\n${upsText(s)} per piece.`}
 function printSheet(s){const ids=placesFor(s,sheetSpots,{}),w=window.open('','_blank','width=900,height=700');if(!w){CC().toast('Allow pop-ups to print the price sheet.');return}
  const label=sheetLabel(s);
  w.document.write(`<!doctype html><title>Persen Apparel price sheet</title><style>body{font:14px/1.4 -apple-system,Segoe UI,Roboto,sans-serif;color:#0b1b33;margin:28px}h1{font-size:22px;margin:0}p{color:#5b6f8c}table{border-collapse:collapse;width:100%;margin-top:14px}th,td{border:1px solid #d6dfeb;padding:8px;text-align:center}th:first-child,td:first-child{text-align:left}thead th{background:#f1f5fb}</style><h1>Persen Apparel · Custom apparel pricing</h1><p>${esc(label)} · price per piece · DTF full color</p><table><thead><tr><th>Garment</th>${P().QTYS.map(q=>`<th>${q===1?'1':q+'+'}</th>`).join('')}</tr></thead><tbody>${s.garments.map(g=>`<tr><td>${esc(g.name)}</td>${P().sheet(s,g.id,ids).map(r=>`<td>${r.missing?'—':r.needsPrice||r.bulk?'Call':usd(r.price)}</td>`).join('')}</tr>`).join('')}</tbody></table><p>Bigger sizes add per piece: ${esc(upsText(s))}. ${esc(s.ownerPriceMin)}+ pieces: call for price. Prices before tax and shipping. Questions: (631) 644-0633 · persenapparel.com</p>`);
  w.document.close();w.focus();setTimeout(()=>w.print(),300)}
 function garmentsView(s){
  return `<section class="owner-section"><span class="eyebrow">MY GARMENTS</span><h2>Blank shirts and what they cost you</h2><p>Enter what you pay for each blank. "Blank in inventory" links it to your Inventory so quotes tell you what to order. "Harsh DTF" and "Harsh embroidery" are what Harsh charges per finished piece at 100 (leave 0 if you don't know yet); 100+ prices are suggested from them. "Your price" boxes: put in what you charge now; the price sheet shows them next to the suggested prices.</p>
  <form id="pr-garments" class="pr-form" autocomplete="off"><label class="pr-findrow"><span>Find</span><input type="search" placeholder="Search brand, style, type…" data-pr-find="rows" autocomplete="off"></label><p class="owner-mini">Costs for the S&amp;S items are typical S&amp;S prices entered Dec 10, not read from your S&amp;S account. Check them against your account and change any that are off.</p><div class="pr-scroll"><table class="pr-table pr-edit"><thead><tr><th>Type</th><th>Name</th><th>Blank S–XL</th><th>2XL</th><th>3XL+</th><th>Harsh DTF</th><th>Harsh embroidery</th><th>Blank in inventory</th>${[1,12,24,48,100].map(q=>`<th>Your price ${q===1?'1':q+'+'}</th>`).join('')}<th></th></tr></thead><tbody>${s.garments.map((g,i)=>`<tr data-row="${i}" data-search="${esc([g.name,g.brand,g.style,g.cat].join(' ').toLowerCase())}"><td><input name="cat" maxlength="40" value="${esc(g.cat)}" aria-label="Type" class="pr-cat-in"></td><td><input name="name" maxlength="80" value="${esc(g.name)}" aria-label="Garment name"><input type="hidden" name="id" value="${esc(g.id)}"><input type="hidden" name="type" value="${esc(g.type)}"></td>${['cost','cost2x','cost3x','india','indiaEmb'].map(k=>`<td><input name="${k}" type="number" step="0.01" min="0" max="1000" value="${g[k]||0}" aria-label="${k}"></td>`).join('')}<td><select name="blank" aria-label="Blank in inventory for ${esc(g.name)}">${blankOptions(g.blank,'— None —')}</select></td>${[1,12,24,48,100].map(q=>`<td><input name="my_${q}" type="number" step="0.01" min="0" max="1000" value="${g.my?.[q]||''}" placeholder="—" aria-label="Your price for ${q}"></td>`).join('')}<td><button type="button" class="btn ghost sm" data-pr="del-garment" data-id="${i}" aria-label="Remove ${esc(g.name)}">✕</button></td></tr>`).join('')}</tbody></table></div>
  <div class="pr-actions"><button type="button" class="btn ghost" data-pr="add-garment">+ Add garment</button><button type="button" class="btn primary" data-pr="save-garments">Save garments</button></div></form></section>`;
 }
 function readGarments(){
  const rows=[...document.querySelectorAll('#pr-garments tr[data-row]')];
  return rows.map(r=>{const v=n=>r.querySelector(`[name="${n}"]`)?.value;const num=n=>{const x=Number(v(n));return Number.isFinite(x)&&x>=0&&x<=1000?Math.round(x*100)/100:0};
   const my={};for(const q of [1,12,24,48,100]){const x=num('my_'+q);if(x>0)my[q]=x}
   const was=S().garments.find(x=>x.id===v('id'))||{};
   return {...was,id:v('id'),type:v('type'),cat:String(v('cat')||'').trim().slice(0,40)||was.cat||'Other',name:String(v('name')||'').trim().slice(0,80)||'Garment',cost:num('cost'),cost2x:num('cost2x'),cost3x:num('cost3x'),india:num('india'),indiaEmb:num('indiaEmb'),blank:String(v('blank')||'').slice(0,200),my}});
 }
 function costsView(s){
  const n=(name,val,step='0.01',extra='')=>`<input name="${name}" type="number" step="${step}" min="0" value="${val}" ${extra}>`;
  return `<form id="pr-costs" class="tl-form pr-form" autocomplete="off">
  <section class="owner-section"><span class="eyebrow">NINJA TRANSFERS · DTF GANG SHEETS</span><h2>Transfer costs</h2><p>Price per square inch for each gang sheet length (22" wide). These are starting numbers: put in what you actually pay.</p>
   <div class="pr-grid">${s.ninja.sheets.map((x,i)=>`<label><span>${x.ft} ft sheet · $ per sq in</span>${n('rate_'+i,x.rate,'0.001')}<input type="hidden" name="ft_${i}" value="${x.ft}"></label>`).join('')}</div>
   <div class="pr-grid"><label><span>Shipping per Ninja order</span>${n('ship',s.ninja.shipping)}</label><label><span>Sheet you usually order (ft)</span>${n('usual',s.ninja.usualFt,'1')}</label><label><span>Space between designs (in)</span>${n('gap',s.ninja.gap,'0.1')}</label></div>
   <h3 class="pr-h3">Print sizes to pick from</h3><p class="owner-mini">These show up in Quote a job and the price sheet. Any other size can be typed in on the quote.</p>
   <div class="pr-scroll"><table class="pr-table pr-edit"><thead><tr><th>Name</th><th>Where</th><th>Width (in)</th><th>Height (in)</th></tr></thead><tbody>${s.placements.map((p,i)=>`<tr><td><input name="pn_${i}" maxlength="60" value="${esc(p.name)}" aria-label="Print size name"></td><td>${{front:'Front',back:'Back',sleeve:'Sleeve'}[p.spot]||esc(p.spot)}</td><td>${n('pw_'+i,p.w,'0.25','max="22"')}</td><td>${n('ph_'+i,p.h,'0.25','max="30"')}</td></tr>`).join('')}</tbody></table></div>
   <div class="pr-grid"><label><span>Pressing time per print ($)</span>${n('labor',s.inhouse.labor)}</label><label><span>Bags, tags, supplies per shirt ($)</span>${n('supplies',s.inhouse.supplies)}</label></div></section>
  <section class="owner-section"><span class="eyebrow">BULK SUPPLIER · HARSH</span><h2>Bigger orders made by Harsh</h2><label class="pr-check"><input type="checkbox" name="indiaAuto"${s.india.auto?' checked':''}> Suggest ${esc(s.ownerPriceMin)}+ prices from Harsh's costs. Off: every price comes from your Ninja cost and you type the price for Harsh orders yourself.</label><p>Each garment's Harsh price (DTF and embroidery) is on My garments. When the box above is on, from ${esc(s.ownerPriceMin)} pieces the suggested price is (Harsh + shipping + your handling fee) plus the profit below, rounded up. You check every quote and can type your own price.</p>
   <div class="pr-grid"><label><span>Your handling fee per piece ($)</span>${n('handling',s.india.handlingEach)}</label>${s.india.markups.map((t,i)=>`<label><span>${t.min}+ pieces · profit on top (%)</span>${n('mk_'+i,t.pct,'1','max="300"')}<input type="hidden" name="mkmin_${i}" value="${t.min}"></label>`).join('')}</div>
   <div class="pr-grid"><label><span>Only for orders of at least</span>${n('minQty',s.india.minQty,'1')}</label><label><span>Extra print location ($ each)</span>${n('extra',s.india.extraPlacement)}</label><label><span>Shipping estimate per piece ($, when you don't type the order's shipping)</span>${n('shipEach',s.india.shippingEach)}</label><label><span>Import duty / tariff (%)</span>${n('duty',s.india.dutyPct,'0.1')}</label><label><span>Fixed cost per order ($)</span>${n('fee',s.india.orderFee)}</label><label><span>Days to arrive</span>${n('lead',s.india.leadDays,'1')}</label></div></section>
  <section class="owner-section"><span class="eyebrow">PROFIT</span><h2>How much you keep</h2>
   <label class="pr-check-row"><span>How profit is added</span><select name="profitMode"><option value="dollars"${s.profitMode==='dollars'?' selected':''}>A set $ profit per shirt (recommended)</option><option value="percent"${s.profitMode==='percent'?' selected':''}>A % of the price</option></select></label>
   <p>${s.profitMode==='dollars'?'Each shirt makes this much on top of what it costs you (your pressing pay is already in the cost). Bigger orders make a little less per shirt so they stay competitive.':'Profit target as a share of the price, by order size. Bigger orders take a smaller share so they stay competitive. Every shirt still makes at least the minimum.'}</p>
   <div class="pr-grid"${s.profitMode==='dollars'?'':' hidden'}>${s.profitSteps.map((t,i)=>`<label><span>${t.min===1?'1':t.min+'+'} pieces · profit per shirt ($)</span>${n('ps_'+i,t.amount)}<input type="hidden" name="psmin_${i}" value="${t.min}"></label>`).join('')}<label><span>Hoodies, crewnecks &amp; zips: extra profit ($)</span>${n('fleeceDollars',s.fleeceDollars)}</label></div>
   <div class="pr-grid"${s.profitMode==='dollars'?' hidden':''}>${s.tiers.map((t,i)=>`<label><span>${t.min===1?'1':t.min+'+'} pieces · profit %</span>${n('m_'+i,t.margin,'1','max="85"')}<input type="hidden" name="min_${i}" value="${t.min}"></label>`).join('')}</div>
   <div class="pr-grid"><label><span>Minimum profit per shirt ($)</span>${n('minProfit',s.minProfit)}</label><label><span>Round prices up to ($)</span>${n('roundTo',s.roundTo)}</label>${['XXL','XXXL','XXXXL','XXXXXL'].map(z=>`<label><span>${SIZE_LABEL[z]} extra ($)</span>${n('up_'+z,s.ups[z])}</label>`).join('')}<label><span>You set the price from (pieces)</span>${n('ownerMin',s.ownerPriceMin,'1')}</label><label><span>Orders under (pieces)</span>${n('smallQty',s.smallOrderQty,'1')}</label><label><span>…keep at least this profit (%)</span>${n('smallMargin',s.smallOrderMargin,'1','max="85"')}</label><label><span>In-person discount (%)</span>${n('inPersonPct',s.inPersonPct,'1','max="50"')}</label><label><span>Hoodies, crewnecks &amp; zips: price raised by (%) — % mode only</span>${n('fleeceExtra',s.fleeceExtra,'1','max="100"')}</label><label><span>Smooth price scale: biggest drop from one quantity step to the next (%, 0 = off)</span>${n('maxStepDrop',s.maxStepDrop,'1','max="90"')}</label></div><p class="owner-mini">Steps: ${esc(P().steps(s).join(', '))} pieces. A bigger step is never more than this % cheaper than the one before, whoever makes it, so there's no sudden price cliff. It only ever raises prices.</p></section>
  <div class="pr-actions"><button type="button" class="btn ghost" data-pr="reset">Reset to starting numbers</button><button type="button" class="btn primary" data-pr="save-costs">Save costs & profit</button></div></form>`;
 }
 function readCosts(s){
  const f=document.getElementById('pr-costs'),v=(k,d)=>{const x=Number(f.elements[k]?.value);return Number.isFinite(x)&&x>=0?x:d};
  const next=JSON.parse(JSON.stringify(s));
  next.ninja.sheets=s.ninja.sheets.map((x,i)=>({ft:x.ft,rate:v('rate_'+i,x.rate)}));
  next.ninja.shipping=v('ship',s.ninja.shipping);next.ninja.usualFt=v('usual',s.ninja.usualFt);next.ninja.gap=v('gap',s.ninja.gap);
  next.placements=s.placements.map((p,i)=>({...p,name:String(f.elements['pn_'+i]?.value||'').trim().slice(0,60)||p.name,w:v('pw_'+i,p.w)||p.w,h:v('ph_'+i,p.h)||p.h}));
  next.inhouse={labor:v('labor',s.inhouse.labor),supplies:v('supplies',s.inhouse.supplies)};
  next.india={minQty:v('minQty',s.india.minQty),extraPlacement:v('extra',s.india.extraPlacement),shippingEach:v('shipEach',s.india.shippingEach),dutyPct:v('duty',s.india.dutyPct),orderFee:v('fee',s.india.orderFee),leadDays:v('lead',s.india.leadDays),handlingEach:v('handling',s.india.handlingEach),auto:!!f.elements.indiaAuto?.checked,markups:s.india.markups.map((t,i)=>({min:t.min,pct:Math.min(300,v('mk_'+i,t.pct))}))};
  next.profitMode=f.elements.profitMode?.value==='percent'?'percent':'dollars';next.profitSteps=s.profitSteps.map((t,i)=>({min:t.min,amount:Math.min(500,v('ps_'+i,t.amount))}));next.fleeceDollars=Math.min(500,v('fleeceDollars',s.fleeceDollars));
  next.tiers=s.tiers.map((t,i)=>({min:t.min,margin:Math.min(85,v('m_'+i,t.margin))}));
  for(const k of ['minProfit','roundTo'])next[k]=v(k,s[k]);
  next.ups={};for(const z of ['XXL','XXXL','XXXXL','XXXXXL'])next.ups[z]=v('up_'+z,s.ups[z]);delete next.up2x;delete next.up3x;
  next.ownerPriceMin=Math.max(2,v('ownerMin',s.ownerPriceMin)|0);
  next.smallOrderQty=Math.max(1,v('smallQty',s.smallOrderQty)|0);next.smallOrderMargin=Math.min(85,v('smallMargin',s.smallOrderMargin));next.inPersonPct=Math.min(50,v('inPersonPct',s.inPersonPct));next.maxStepDrop=Math.min(90,v('maxStepDrop',s.maxStepDrop));next.fleeceExtra=Math.min(100,Math.max(0,v('fleeceExtra',s.fleeceExtra)));
  if(!(next.roundTo>0))next.roundTo=0.5;
  return next;
 }
 function profitView(){
  const d=CC().data(),r=P().profitReport(d.invoices,d.payments,state.jobCosts);
  return `<section class="owner-section"><span class="eyebrow">PROFIT CHECK</span><h2>Which jobs made money</h2><p>Price charged (before tax and shipping) minus what the job cost you. Jobs created from Quote a job have their cost filled in. For older ones, type the cost and press Save.</p>
  <div class="tl-sum pr-sum"><div><span>Jobs with a cost</span><strong>${r.known}</strong><small>${r.unknown} still need one</small></div><div><span>Charged</span><strong>${usd(r.revenue)}</strong></div><div><span>Profit</span><strong>${usd(r.profit)}</strong><small>${r.margin==null?'':r.margin+'% of the price'}</small></div><div class="${r.losses?'pr-warn':''}"><span>Lost money</span><strong>${r.losses}</strong><small>${r.thin} under 20% profit</small></div></div>
  ${r.rows.length?`<form id="pr-profit" class="pr-form"><div class="pr-scroll"><table class="pr-table"><thead><tr><th>Invoice</th><th>Customer</th><th>Charged</th><th>Paid</th><th>Job cost</th><th>Profit</th></tr></thead><tbody>${r.rows.map(x=>`<tr class="pr-${x.flag}"><td>${esc(x.number)}<small>${esc(x.date)}</small></td><td>${esc(x.customer)}</td><td>${usd(x.revenue)}</td><td>${usd(x.paid)}</td><td><input name="cost_${esc(x.id)}" type="number" step="0.01" min="0" max="1000000" value="${x.cost??''}" placeholder="Enter cost" aria-label="Job cost for ${esc(x.number)}"></td><td>${x.profit==null?'—':`<strong>${usd(x.profit)}</strong><small>${x.margin}%${x.flag==='loss'?' · lost money':x.flag==='thin'?' · thin':''}</small>`}</td></tr>`).join('')}</tbody></table></div><div class="pr-actions"><button type="button" class="btn primary" data-pr="save-costs-jobs">Save job costs</button></div></form>`:'<div class="owner-empty">No sent invoices yet.</div>'}</section>`;
 }
 // Old (grandfathered) prices for chosen customers: a % off the usual price, or a set price per garment.
 // Size fees (2XL and up) are always added at full price.
 function dealsView(s){
  const contacts=(CC().data().contacts||[]).slice().sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||'')));
  const deals=s.customerDeals||{},ids=Object.keys(deals),d=deals[dealWho]||{pct:0,prices:{},note:''};
  return `<section class="owner-section"><span class="eyebrow">CUSTOMER PRICES</span><h2>Old prices for some customers</h2><p>Give a customer a % off your usual prices, or set their price per garment (a set price wins). When you pick them under "Send it to the customer" on Quote a job, their price is used. Size fees are always charged in full.</p>
  ${ids.length?`<div class="pr-scroll"><table class="pr-table"><thead><tr><th>Customer</th><th>% off</th><th>Set prices</th><th>Note</th><th></th></tr></thead><tbody>${ids.map(id=>{const x=deals[id];return `<tr><td>${esc(x.name||id)}</td><td>${x.pct?esc(x.pct)+'%':'—'}</td><td>${Object.entries(x.prices||{}).map(([g,v])=>esc(s.garments.find(y=>y.id===g)?.name||g)+' '+usd(v)).join('<br>')||'—'}</td><td>${esc(x.note||'')}</td><td><button type="button" class="btn ghost sm" data-pr="edit-deal" data-id="${esc(id)}">Change</button> <button type="button" class="btn ghost sm" data-pr="del-deal" data-id="${esc(id)}">Remove</button></td></tr>`}).join('')}</tbody></table></div>`:'<div class="owner-empty">No customers have special prices yet.</div>'}
  <form id="pr-deals" class="tl-form pr-form" autocomplete="off"><div class="pr-grid"><label><span>Customer</span><select name="who"><option value="">— Pick a customer —</option>${contacts.map(c=>`<option value="${esc(c.id)}"${c.id===dealWho?' selected':''}>${esc(c.full_name||c.email||'(no name)')}${deals[c.id]?' ⭐':''}</option>`).join('')}</select></label>
  <label><span>% off usual prices</span><input name="pct" type="number" inputmode="decimal" min="0" max="90" step="0.5" value="${d.pct||''}" placeholder="0"></label><label><span>Note (private)</span><input name="note" maxlength="200" value="${esc(d.note||'')}" placeholder="e.g. old 2025 price"></label></div>
  <fieldset class="pr-fs"><legend>Set price per piece (optional, before size fees)</legend><div class="pr-grid">${s.garments.map(g=>`<label><span>${esc(g.name)}</span><input name="dp_${esc(g.id)}" type="number" inputmode="decimal" min="0" max="10000" step="0.01" value="${d.prices?.[g.id]||''}" placeholder="usual"></label>`).join('')}</div></fieldset>
  <div class="pr-actions"><button type="button" class="btn primary" data-pr="save-deal">Save customer price</button></div></form></section>`;
 }
 function readDeal(s){
  const f=document.getElementById('pr-deals'),id=f.elements.who.value;if(!id)throw Error('Pick a customer first.');
  const c=(CC().data().contacts||[]).find(x=>x.id===id),pct=Math.min(90,Math.max(0,Number(f.elements.pct.value)||0)),prices={};
  for(const g of s.garments){const x=Number(f.elements['dp_'+g.id]?.value);if(Number.isFinite(x)&&x>0)prices[g.id]=Math.round(Math.min(10000,x)*100)/100}
  return {id,deal:{name:String(c?.full_name||c?.email||'').slice(0,150),pct,prices,note:String(f.elements.note.value||'').trim().slice(0,200)}};
 }
 // ---------- actions ----------
 async function makeDoc(kind){
  readQuote();const s=S();
  const li=P().lineItems(s,form.garment,form.sizes,placesFor(s,form.spots,form.custom),{design:form.design,source:form.source,price:form.ownerPrice,deco:form.deco,shipping:form.shipping,ownCost:form.ownCost,deal:P().dealFor(s,form.contact)});
  if(!li)return CC().toast('Enter sizes and quantities first.');
  if(li.quote.needsPrice&&!li.ownerSet)return CC().toast('Orders of '+s.ownerPriceMin+'+ pieces need your price per piece first.');
  const c=(CC().data().contacts||[]).find(x=>x.id===form.contact);
  const name=String(c?.full_name||form.name||'').trim().slice(0,150),email=String(c?.email||form.email||'').trim().slice(0,250);
  if(!name)return CC().toast('Pick a customer or type their name.');
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return CC().toast('Check the email address.');
  const dq=discountsFor(s,li),items=li.items.map((x,i)=>({...x,unit_price:dq.lines[i].unit}));
  const inv={document_type:kind,contact_id:c?.id||null,invoice_number:await CC().nextInvoiceNumber(kind),customer_name:name,customer_email:email,customer_organization:String(c?.organization||'').slice(0,160),line_items:items,subtotal:dq.listSubtotal,shipping:0,tax_amount:0,...dq.invoice,total:dq.total,due_date:null,public_notes:dq.note,status:'Draft'};
  const {data:row,error}=await PA.db.from('business_invoices').insert(inv).select('id').single();
  if(error)throw error;
  if(row?.id){state.jobCosts={...state.jobCosts,[row.id]:li.cost};try{await save('job_costs',state.jobCosts)}catch(_){CC().toast('Created, but the job cost could not be saved.')}}
  form.sizes=Object.fromEntries(P().SIZES.map(z=>[z,0]));
  CC().toast(kind+' '+inv.invoice_number+' created as a draft for '+name+'. Check it, then send it when you approve.');
  await CC().refresh();CC().go(kind==='Estimate'?'estimates':'invoices');
 }
 async function act(btn){
  const a=btn.dataset.pr,s=S();
  if(a==='print-sheet')return printSheet(s);
  if(a==='copy-sheet'){try{await navigator.clipboard.writeText(sheetText(s));CC().toast('Price sheet copied.')}catch(_){CC().toast('Copy is blocked in this browser.')}return}
  if(a==='make')return makeDoc(btn.dataset.doc==='Estimate'?'Estimate':'Invoice');
  if(a==='add-garment'){const g=readGarments();g.push({id:'g'+Date.now().toString(36),type:'other',cat:'Other',name:'New garment',cost:0,cost2x:0,cost3x:0,india:0,indiaEmb:0,blank:'',my:{}});state.settings={...s,garments:g};return draw()}
  if(a==='del-garment'){const g=readGarments();if(g.length<=1)return CC().toast('Keep at least one garment.');const i=Number(btn.dataset.id);if(!confirm('Remove '+(g[i]?.name||'this garment')+'?'))return;const gone=g.splice(i,1)[0];return saveSettings({...s,garments:g,removed:[...new Set([...(s.removed||[]),gone?.id].filter(Boolean))]},'Garment removed.')}
  if(a==='save-garments')return saveSettings({...s,garments:readGarments()},'Garments saved.');
  if(a==='save-costs')return saveSettings(readCosts(s),'Costs & profit saved.');
  if(a==='edit-deal'){dealWho=btn.dataset.id||'';return draw()}
  if(a==='save-deal'){const {id,deal}=readDeal(s);if(!deal.pct&&!Object.keys(deal.prices).length)return CC().toast('Enter a % off or at least one set price.');dealWho=id;return saveSettings({...s,customerDeals:{...(s.customerDeals||{}),[id]:deal}},'Special prices saved for '+(deal.name||'this customer')+'.')}
  if(a==='del-deal'){const id=btn.dataset.id,x=(s.customerDeals||{})[id];if(!x||!confirm('Remove the special prices for '+(x.name||'this customer')+'?'))return;const next={...s.customerDeals};delete next[id];if(dealWho===id)dealWho='';return saveSettings({...s,customerDeals:next},'Special prices removed.')}
  if(a==='reset'){if(!confirm('Put every cost and profit number back to the starting numbers? Your garments stay.'))return;const d=P().normalize({});return saveSettings({...d,garments:s.garments,removed:s.removed},'Starting numbers restored.')}
  if(a==='save-costs-jobs'){const next={...state.jobCosts};for(const el of document.querySelectorAll('#pr-profit input[name^="cost_"]')){const id=el.name.slice(5),v=el.value.trim();if(v===''){delete next[id];continue}const x=Number(v);if(!Number.isFinite(x)||x<0||x>1000000)return CC().toast('Check the job costs.');next[id]=Math.round(x*100)/100}state.jobCosts=next;await save('job_costs',next);CC().toast('Job costs saved.');return draw()}
 }
 function draw(){const root=document.getElementById('pr-root');if(!root)return;if(!state.loaded){root.textContent='Loading pricing…';return}root.innerHTML=shell()}
 let wired=false;
 function wire(){
  if(wired)return;wired=true;
  document.addEventListener('click',async e=>{
   const t=e.target.closest('[data-pr-tab]');if(t&&document.getElementById('pr-root')?.contains(t)){if(tab==='quote')readQuote();tab=t.dataset.prTab;return draw()}
   const b=e.target.closest('button[data-pr]');if(!b||!document.getElementById('pr-root')?.contains(b))return;
   if(busy)return;busy=true;b.disabled=true;
   try{await act(b)}catch(err){CC().toast(String(err?.message||err||'Something went wrong.').slice(0,200))}finally{busy=false;if(document.body.contains(b))b.disabled=false}
  });
  document.addEventListener('change',e=>{if(e.target.matches?.('[data-pr="showcost"]')){showCost=e.target.checked;draw()}if(e.target.matches?.('#pr-quote select[name="garment"],#pr-quote select[name^="spot_"],#pr-quote select[name="deco"]')){readQuote();draw()}if(e.target.matches?.('#pr-root select[name^="sheet_"]')){sheetSpots[e.target.name.slice(6)]=e.target.value;draw()}});
  document.addEventListener('input',e=>{const fd=e.target.dataset?.prFind;if(fd){const words=String(e.target.value||'').toLowerCase().split(/\s+/).filter(Boolean);
    if(fd==='rows')for(const tr of document.querySelectorAll('#pr-garments tr[data-row]'))tr.hidden=!words.every(w=>tr.dataset.search.includes(w));
    if(fd==='garment'){const sel=document.querySelector('#pr-quote select[name="garment"]'),hits=words.length?P().findGarments(S(),e.target.value).map(g=>g.id):null;if(sel){for(const o of sel.options)o.hidden=!!hits&&!hits.includes(o.value);if(hits&&hits.length&&!hits.includes(sel.value)){sel.value=hits[0];readQuote();draw();const fi=document.querySelector('#pr-quote [data-pr-find="garment"]');if(fi){fi.value=words.join(' ');fi.focus()}}}}
    return}
   if(e.target.closest?.('#pr-quote')||e.target.closest?.('#pr-make')){readQuote();if(e.target.closest('#pr-quote')){const o=document.getElementById('pr-quote-out');if(o)o.innerHTML=quoteOut(S())}}});
  // A customer with special prices changes the quote, so redraw it when the customer is picked.
  document.addEventListener('change',e=>{if(e.target.matches?.('#pr-make select[name="contact"]')){readQuote();const o=document.getElementById('pr-quote-out');if(o)o.innerHTML=quoteOut(S())}if(e.target.matches?.('#pr-deals select[name="who"]')){dealWho=e.target.value;draw()}});
 }
 async function mount(){wire();if(!state.loaded){draw();await load()}draw()}
 return Object.freeze({view,mount,_state:()=>state});
})();
