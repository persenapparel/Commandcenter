'use strict';
// Web shop prices and shop orders (Dec 31 2026, preview branch).
// 1) "Web shop prices" page: for each garment on the website's Design Lab, shows the cheapest blank in your
//    Pricing garment list, what your own price calculator charges for it, and the "from" price the website
//    shows. Nothing changes on the website until you press Publish; that saves site_content key shop_pricing_v1.
// 2) Shop orders in the quote inbox: the customer's sizes, prints and estimate, and a button that makes a
//    DRAFT invoice from it for you to check. Nothing is charged and nothing is sent to the customer.
window.PersenShopPrices=(()=>{
 const P=()=>window.PersenPricing, CC=()=>window.PersenCC;
 const KEY='shop_pricing_v1';
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const usd=n=>n==null||!Number.isFinite(Number(n))?'—':'$'+Number(n).toFixed(2);
 const r2=n=>Math.round(Number(n||0)*100)/100;
 const num=(v,d=0)=>{const n=Number(v);return Number.isFinite(n)?n:d};
 // Website garment -> blanks from your Pricing list that fit it. Standard items also take any other garment in
 // the same My garments category and are sorted cheapest first; premium and V-neck rows keep this list's order.
 const ITEMS=[
  ['tee','Essential T-Shirt','Tees',['g5000','h5250','g64000','g2000','pc54','nl3600','bc3001']],
  ['premium-tee','Premium Fitted Tee','',['bc3001','nl3600','bc3001cvc','cc1717']],
  ['vneck',"Women's V-Neck Tee",'',['nl3600','bc3001','g64000']],
  ['longsleeve','Performance Long Sleeve','Long sleeve',['g5400','st350ls','bc3501','cc6014']],
  ['kids','Kids & Toddler Tee','Youth',['g5000b','st350y']],
  ['hoodie','Pullover Hoodie (standard)','Hoodies',['j996m','g18500']],
  ['hoodie-heavy','Heavy Blend Hoodie (premium)','',['g18500','ss4500','bc3719','chs700','cc1567']],
  ['crew','Classic Crewneck','Crewnecks',['j562m','g18000','ss3000','cc1566']],
  ['zip','Full-Zip Hoodie','Zip hoodies',['g18600','ss4500z']],
  ['jacket','Rain Jacket','Jackets',['tt75','j317']],
  ['polo','Performance Polo','Polos',['g8800','j437m','st650','k500']],
  ['tank','Everyday Tank Top','Tanks',['g2200','bc3480']],
  ['sweats','Classic Sweatpants','Pants & shorts',['g18200','ind20pnt']],
  ['shorts','Active Shorts','Pants & shorts',['st355p']],
 ];
 // Same starting numbers the website uses until you publish (website app.js SHOP_DEFAULTS).
 const SITE_DEFAULTS={base:{tee:15,'premium-tee':19,vneck:17,longsleeve:20,kids:13,hoodie:27,'hoodie-heavy':32,crew:24,zip:34,jacket:38,polo:24,tank:15,sweats:26,shorts:20},
  options:[['tee','premium-tee'],['hoodie','hoodie-heavy']],print:{extraSmall:3,full:5,oversized:8,sleeve:3},sizeFee:{'2XL':2.5,'3XL':4,'4XL':5.5},breaks:[[1,0],[12,5],[24,10],[48,15]]};
 let state={loaded:false,settings:null,site:null,picks:{},where:'',issue:'',published:null};
 const S=()=>P().normalize(state.settings||{});
 function siteNow(){const v=state.site||{};return {...SITE_DEFAULTS,...v,base:{...SITE_DEFAULTS.base,...(v.base||{})},print:{...SITE_DEFAULTS.print,...(v.print||{})},sizeFee:{...SITE_DEFAULTS.sizeFee,...(v.sizeFee||{})},breaks:Array.isArray(v.breaks)&&v.breaks.length?v.breaks:SITE_DEFAULTS.breaks,blanks:{...(v.blanks||{})},options:Array.isArray(v.options)?v.options:SITE_DEFAULTS.options}}
 function candidates(s,item){const [, ,cat,ids]=item;const list=ids.map(id=>s.garments.find(g=>g.id===id)).filter(Boolean);if(!cat)return list.filter(g=>num(g.cost)>0);for(const g of s.garments)if(g.cat===cat&&!list.includes(g))list.push(g);return list.filter(g=>num(g.cost)>0).sort((a,b)=>num(a.cost)-num(b.cost))}
 function pickFor(s,item){const c=candidates(s,item);const id=state.picks[item[0]]||state.site?.picked?.[item[0]];return c.find(g=>g.id===id)||c[0]||null}
 const calc=(s,g,q,ids)=>{try{return P().quote(s,g.id,q,ids)?.price??null}catch(_){return null}};
 async function load(){
  try{
   const [a,b]=await Promise.all([PA.db.from('cc_pricing').select('key,value'),PA.db.from('site_content').select('key,value,updated_at').eq('key',KEY)]);
   if(a.error)throw a.error;if(b.error)throw b.error;
   state.settings=(a.data||[]).find(r=>r.key==='settings')?.value||null;
   const row=(b.data||[]).find(r=>r.key===KEY);let v=row?.value;if(typeof v==='string'){try{v=JSON.parse(v)}catch(_){v=null}}
   state.site=v&&typeof v==='object'?v:null;state.published=row?.updated_at||null;state.where='account';state.issue='';
  }catch(e){state.where='';state.issue=String(e?.message||e).slice(0,160)}
  state.loaded=true;
 }
 function view(){return `<div id="sp-root" class="sp-root" role="region" aria-label="Web shop prices">Loading web shop prices…</div>`}
 function row(s,site,item){
  const [id,name]=item,c=candidates(s,item),g=pickFor(s,item),base=num(site.base[id],0);
  const c1=g?calc(s,g,1,['front']):null,c12=g?calc(s,g,12,['front']):null,cf=g?calc(s,g,1,['front-full']):null;
  const low=c1!=null&&base>0&&base<c1;
  return `<tr data-sp-row="${esc(id)}"><td><strong>${esc(name)}</strong>${(site.options||[]).some(p=>p[1]===id)?'<span class="sp-tag">Premium option</span>':''}</td>
  <td>${c.length?`<select class="select sp-blank" name="blank_${esc(id)}" aria-label="Blank for ${esc(name)}">${c.map((x,i)=>`<option value="${esc(x.id)}"${x.id===g?.id?' selected':''}>${esc(x.name)} · ${usd(x.cost)}${i===0&&item[2]?' (cheapest)':''}</option>`).join('')}</select>`:'<span class="owner-mini">No blank with a cost on My garments</span>'}</td>
  <td class="sp-num">${usd(c1)}<small>12 pcs ${usd(c12)} · full front ${usd(cf)}</small></td>
  <td><label class="sp-price ${low?'sp-low':''}"><span>$</span><input name="base_${esc(id)}" type="number" min="0" max="500" step="0.5" value="${base||''}" inputmode="decimal" aria-label="Website from price for ${esc(name)}"></label>${low?'<small class="sp-warn">Below your calculator</small>':''}</td></tr>`;
 }
 function shell(){
  if(!state.loaded)return 'Loading web shop prices…';
  if(state.where!=='account')return `<section class="owner-section"><h2>Web shop prices</h2><div class="owner-flag">Could not load your prices: ${esc(state.issue)}. Refresh and try again.</div></section>`;
  const s=S(),site=siteNow();
  return `<section class="owner-section sp-wrap"><div class="owner-row"><div><span class="eyebrow">WEBSITE · DESIGN LAB</span><h2>Web shop prices</h2><p>What customers see as an estimate in the Design Lab and cart. Every website price is marked as an estimate, and no one is charged online: you check each order and send the invoice.</p></div><div class="owner-actions"><button class="btn ghost sm" data-sp="use-calc" type="button">Use my calculator prices</button><button class="btn primary sm" data-sp="publish" type="button">Publish to website</button></div></div>
  <p class="owner-mini">${state.published?'Last published '+esc(new Date(state.published).toLocaleString()):'Not published yet. The website is showing its starting prices.'} · "Your calculator" is your Pricing page price for 1 piece with a left-chest print, using the blank picked here.</p>
  <form id="sp-form" class="sp-form"><div class="pr-scroll"><table class="pr-table sp-table"><thead><tr><th>Website garment</th><th>Blank (cheapest first)</th><th>Your calculator</th><th>Website "from" price</th></tr></thead><tbody>${ITEMS.map(it=>row(s,site,it)).join('')}</tbody></table></div>
  <div class="sp-grid"><fieldset><legend>Print add-ons (per piece)</legend>
   <label><span>Each extra small print</span><input name="p_extraSmall" type="number" min="0" max="100" step="0.5" value="${site.print.extraSmall}"></label>
   <label><span>Full front or back</span><input name="p_full" type="number" min="0" max="100" step="0.5" value="${site.print.full}"></label>
   <label><span>Oversized front or back</span><input name="p_oversized" type="number" min="0" max="100" step="0.5" value="${site.print.oversized}"></label>
   <label><span>Sleeve print</span><input name="p_sleeve" type="number" min="0" max="100" step="0.5" value="${site.print.sleeve}"></label>
   <p class="owner-mini">The first small print (like a left chest) is in the "from" price.</p></fieldset>
  <fieldset><legend>Bigger sizes (per piece, never discounted)</legend>${['2XL','3XL','4XL'].map(z=>`<label><span>${z}</span><input name="z_${z}" type="number" min="0" max="100" step="0.5" value="${site.sizeFee[z]??0}"></label>`).join('')}<p class="owner-mini">Your Pricing page uses ${esc(['XXL','XXXL','XXXXL'].map((z,i)=>['2XL','3XL','4XL'][i]+' +'+usd(s.ups?.[z])).join(' · '))}.</p></fieldset>
  <fieldset><legend>Quantity savings (same design)</legend>${site.breaks.map((b,i)=>`<label><span>${i===0?'1+ pieces':esc(b[0])+'+ pieces'} · % off</span><input type="hidden" name="bmin_${i}" value="${esc(b[0])}"><input name="b_${i}" type="number" min="0" max="60" step="1" value="${esc(b[1])}"${i===0?' readonly':''}></label>`).join('')}<p class="owner-mini">Comes off the garment and print, not the size fees.</p></fieldset></div></form>
  </section>`;
 }
 function read(){
  const f=document.getElementById('sp-form');if(!f)return null;const site=siteNow(),s=S();const v=n=>f.elements[n]?.value;const okNum=(x,max)=>{const n=Number(x);return Number.isFinite(n)&&n>=0&&n<=max};
  const base={},blanks={},picked={};
  for(const it of ITEMS){const id=it[0],x=v('base_'+id);if(x===''||x==null)continue;if(!okNum(x,500))throw Error('Check the price for '+it[1]+'.');base[id]=r2(x);const gid=v('blank_'+id);const g=s.garments.find(y=>y.id===gid);if(g){picked[id]=g.id;blanks[id]=g.name}}
  const print={};for(const k of ['extraSmall','full','oversized','sleeve']){const x=v('p_'+k);if(!okNum(x,100))throw Error('Check the print add-ons.');print[k]=r2(x)}
  const sizeFee={};for(const z of ['2XL','3XL','4XL']){const x=v('z_'+z);if(!okNum(x,100))throw Error('Check the size fees.');sizeFee[z]=r2(x)}
  const breaks=site.breaks.map((b,i)=>{const x=v('b_'+i);if(!okNum(x,60))throw Error('Check the quantity savings.');return [Number(v('bmin_'+i))||b[0],i===0?0:Math.round(Number(x))]});
  return {base,blanks,picked,print,sizeFee,breaks,options:site.options};
 }
 async function act(btn){
  const a=btn.dataset.sp;
  if(a==='use-calc'){const s=S();for(const it of ITEMS){const g=pickFor(s,it),el=document.querySelector(`#sp-form input[name="base_${it[0]}"]`);const p=g?calc(s,g,1,['front']):null;if(el&&p!=null)el.value=p}CC().toast('Filled in from your calculator. Press Publish to put them on the website.');return}
  if(a==='publish'){
   const next=read();if(!next)return;
   if(!confirm('Put these estimated prices on the website now? Customers will see them in the Design Lab and cart. Nobody is charged online.'))return;
   const now=new Date().toISOString(),value={...next,version:'cc-'+now.slice(0,10)};
   const {error}=await PA.db.from('site_content').upsert([{key:KEY,value:JSON.stringify(value),updated_at:now}],{onConflict:'key'});
   if(error)throw error;state.site=value;state.published=now;CC().toast('Web shop prices published.');draw();return}
  if(a==='invoice')return makeInvoice(btn.dataset.id);
  if(a==='copy-roster'){const q=(CC().data().quotes||[]).find(x=>x.id===btn.dataset.id),r=q?.design_summary?.roster||[];const text=['Name\tSize\tQty\tNumber\tBack',...r.map(x=>[x.name,x.size,x.quantity,x.number||'',x.name_on_back||''].join('\t'))].join('\n');try{await navigator.clipboard.writeText(text);CC().toast('List copied. Paste it into a sheet.')}catch(_){CC().toast('Copy is blocked in this browser.')}return}
 }
 // ---------- shop orders in the quote inbox ----------
 const SIZE_CC={'2XL':'XXL','3XL':'XXXL','4XL':'XXXXL'};
 const tagFor=q=>(q.design_summary?.kind==='group_order'?'Website group order ':'Website shop order ')+String(q.id).slice(0,8);
 function invoiceFor(q){return (CC().data().invoices||[]).find(i=>String(i.public_notes||'').includes(tagFor(q)))}
 function orderPanel(q){
  const d=q.design_summary||{};if(d.kind!=='shop_order'&&d.kind!=='group_order')return '';const group=d.kind==='group_order',roster=Array.isArray(d.roster)?d.roster:[];const items=Array.isArray(d.items)?d.items:[];const inv=invoiceFor(q);
  return `<div class="sp-order"><div class="owner-flag">${group?'GROUP ORDER'+(d.group_title?' · '+esc(d.group_title):'')+' · '+roster.length+' people':'SHOP ORDER'} · Estimated total ${d.estimated_total==null?'to price':usd(d.estimated_total)}${d.all_priced===false&&d.estimated_total!=null?' plus items to price':''} · ${esc(d.fulfillment||(group?'Pickup or shipping to set with the organizer':'Pickup or shipping not chosen'))}${d.needed_by?' · needed by '+esc(d.needed_by):''} · Not charged. ${inv?'Draft invoice '+esc(inv.invoice_number)+' made; check it under Invoices.':'Check the design and prices, then make the invoice.'}</div>
  <div class="pr-scroll"><table class="pr-table sp-order-table"><thead><tr><th>Item</th><th>Sizes</th><th>Prints</th><th>Estimate</th></tr></thead><tbody>${items.map(x=>`<tr><td><strong>${esc(x.product)}</strong>${x.option==='premium'?' <span class="sp-tag">Premium</span>':''}<small>${esc(x.color_name||x.color||'')}</small></td><td>${Object.entries(x.sizes||{}).map(([z,n])=>esc(z)+' × '+esc(n)).join(', ')||esc(x.size||'')}</td><td>${esc((x.print_locations||[]).join(', ')||'None')}${(x.estimate?.prints||[]).length?'<small>'+x.estimate.prints.map(p=>esc(p.side)+' '+esc(p.size)+(p.add_on?' +'+usd(p.add_on):'')).join(' · ')+'</small>':''}</td><td>${x.estimate?usd(x.estimate.line_total)+'<small>'+usd(x.estimate.each_before_size_fees)+' each'+(x.estimate.quantity_savings_pct?' · '+esc(x.estimate.quantity_savings_pct)+'% off':'')+(x.estimate.size_fees?' · size fees '+usd(x.estimate.size_fees):'')+'</small>':'By quote'}</td></tr>`).join('')}</tbody></table></div>
  ${roster.length?`<details class="sp-roster"><summary>Who's in (${roster.length})</summary><div class="pr-scroll"><table class="pr-table"><thead><tr><th>Name</th><th>Size</th><th>Qty</th><th>#</th><th>Back</th></tr></thead><tbody>${roster.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.size)}</td><td>${esc(r.quantity)}</td><td>${esc(r.number||'')}</td><td>${esc(r.name_on_back||'')}</td></tr>`).join('')}</tbody></table></div><button type="button" class="btn ghost sm" data-sp="copy-roster" data-id="${esc(q.id)}">Copy list for printing</button></details>`:''}${inv?'<button type="button" class="btn ghost sm" data-click="view" data-id="invoices">Review Draft Invoice</button>':`<button type="button" class="btn primary sm" data-sp="invoice" data-id="${esc(q.id)}">Make Draft Invoice from these estimates</button>`}</div>`;
 }
 async function makeInvoice(id){
  const q=(CC().data().quotes||[]).find(x=>x.id===id),d=q?.design_summary;if(!q||!['shop_order','group_order'].includes(d?.kind))return CC().toast('Pick a shop or group order first.');
  if(invoiceFor(q)){CC().go('invoices');return CC().toast('This order already has a draft invoice.')}
  const site=siteNow(),lines=[];
  for(const x of d.items||[]){const e=x.estimate;const each=num(e?.each_before_size_fees,0);const desc=['DTF',(x.print_locations||[]).join(' + ')||'Blank',x.color_name||x.color||''].filter(Boolean).join(' · ').slice(0,250);
   for(const [z,n] of Object.entries(x.sizes||{})){const qn=Math.max(0,n|0);if(!qn)continue;lines.push({name:String(x.product||'Garment').slice(0,100),description:desc,size:SIZE_CC[z]||z,design:'',quantity:qn,unit_price:r2(each+num(site.sizeFee[z],0))})}}
  if(!lines.length)return CC().toast('This order has no sizes to invoice.');
  if(lines.some(l=>!(l.unit_price>0))&&!confirm('Some items have no estimate and will be $0 on the draft. Make it anyway and fill those in?'))return;
  if(!confirm('Make a DRAFT invoice for '+(q.name||'this customer')+' from the website estimates? Nothing is sent or charged. Check every price before you send it.'))return;
  const subtotal=r2(lines.reduce((n,l)=>n+l.quantity*l.unit_price,0)),c=(CC().data().contacts||[]).find(x=>String(x.email||'').toLowerCase()===String(q.email||'').toLowerCase());
  const inv={document_type:'Invoice',contact_id:c?.id||null,invoice_number:await CC().nextInvoiceNumber('Invoice'),customer_name:String(q.name||c?.full_name||'Customer').slice(0,150),customer_email:String(q.email||'').slice(0,250),customer_organization:String(c?.organization||'').slice(0,160),line_items:lines,subtotal,shipping:0,tax_amount:0,total:subtotal,due_date:null,public_notes:(tagFor(q)+(d.fulfillment==='Shipping'?' · Shipping to be added':'')).slice(0,500),status:'Draft'};
  const {error}=await PA.db.from('business_invoices').insert(inv);if(error)throw error;
  CC().toast('Draft invoice '+inv.invoice_number+' made for '+inv.customer_name+'. Check it, then send it when you approve.');await CC().refresh();CC().go('invoices');
 }
 function draw(){const root=document.getElementById('sp-root');if(root)root.innerHTML=shell()}
 let wired=false,busy=false;
 function wire(){if(wired)return;wired=true;
  document.addEventListener('click',async e=>{const b=e.target.closest('button[data-sp]');if(!b)return;e.preventDefault();if(busy)return;busy=true;b.disabled=true;try{await act(b)}catch(err){CC().toast(String(err?.message||err||'Something went wrong.').slice(0,200))}finally{busy=false;if(document.body.contains(b))b.disabled=false}});
  document.addEventListener('change',e=>{if(e.target.matches?.('#sp-form select.sp-blank')){state.picks[e.target.name.slice(6)]=e.target.value;let keep={};try{keep=read()||{}}catch(_){}state.site={...siteNow(),...keep,picked:{...(siteNow().picked||{}),...state.picks}};draw()}});
 }
 async function mount(){wire();if(!state.loaded){draw();await load()}draw()}
 return Object.freeze({view,mount,orderPanel,wire,ITEMS,_state:()=>state});
})();
document.addEventListener('DOMContentLoaded',()=>window.PersenShopPrices?.wire());
