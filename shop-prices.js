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
 // Website "more products" (website app.js MORE_PRODUCTS) with their starting prices.
 const PRODUCT_ROWS=[['hat-trucker','Trucker cap',12],['hat-snapback','Flat-bill snapback',14],['hat-dad','Dad hat',13],['beanie','Beanie',12],['banner-vinyl','Vinyl banner',45],['yard-sign','Yard sign',12],['window-decal','Window decal',20],['car-magnet','Car magnet',25],['business-cards','Business cards (250)',30],['flyers','Flyers (100)',40],['postcards','Postcards (100)',45],['stickers','Stickers (50)',35],['totes','Tote bag',9],['mugs','Mug or tumbler',12],['aprons','Apron',18],['koozies','Koozie',3],['mousepads','Mouse pad',10]];
 // Same starting numbers the website uses until you publish (website app.js SHOP_DEFAULTS).
 const SITE_DEFAULTS={base:{tee:15,'premium-tee':19,vneck:17,longsleeve:20,kids:13,hoodie:27,'hoodie-heavy':32,crew:24,zip:34,jacket:38,polo:24,tank:15,sweats:26,shorts:20},
  options:[['tee','premium-tee'],['hoodie','hoodie-heavy']],print:{extraSmall:3,full:5,oversized:8,sleeve:3},emb:{first:4,small:8,large:15},turnaround:{print:[7,10],emb:[10,14],bigOrder:144,bigExtra:3},bundles:[{label:'Tee and hoodie combo',groups:[['tee','premium-tee','vneck','longsleeve'],['hoodie','hoodie-heavy','zip','crew']],min:6,pct:5},{label:'Full set: tee, hoodie and bottoms',groups:[['tee','premium-tee','vneck','longsleeve'],['hoodie','hoodie-heavy','zip','crew'],['sweats','shorts']],min:6,pct:8}],pickup:['Weekdays 4 to 7 PM','Saturday 10 AM to 1 PM','I will text to set a time'],sizeFee:{'2XL':2.5,'3XL':4,'4XL':5.5},breaks:[[1,0],[12,5],[24,10],[48,15]]};
 let state={loaded:false,settings:null,site:null,picks:{},where:'',issue:'',published:null};
 const S=()=>P().normalize(state.settings||{});
 function siteNow(){const v=state.site||{};return {...SITE_DEFAULTS,...v,base:{...SITE_DEFAULTS.base,...(v.base||{})},print:{...SITE_DEFAULTS.print,...(v.print||{})},emb:{...SITE_DEFAULTS.emb,...(v.emb||{})},products:{...(v.products||{})},sizeFee:{...SITE_DEFAULTS.sizeFee,...(v.sizeFee||{})},breaks:Array.isArray(v.breaks)&&v.breaks.length?v.breaks:SITE_DEFAULTS.breaks,blanks:{...(v.blanks||{})},options:Array.isArray(v.options)?v.options:SITE_DEFAULTS.options}}
 function candidates(s,item){const [, ,cat,ids]=item;const list=ids.map(id=>s.garments.find(g=>g.id===id)).filter(Boolean);if(!cat)return list.filter(g=>num(g.cost)>0);for(const g of s.garments)if(g.cat===cat&&!list.includes(g))list.push(g);return list.filter(g=>num(g.cost)>0).sort((a,b)=>num(a.cost)-num(b.cost))}
 function pickFor(s,item){const c=candidates(s,item);const id=state.picks[item[0]]||state.site?.picked?.[item[0]];return c.find(g=>g.id===id)||c[0]||null}
 const calc=(s,g,q,ids)=>{try{return P().quote(s,g.id,q,ids)?.price??null}catch(_){return null}};
 async function load(){
  try{
   const [a,b]=await Promise.all([PA.db.from('cc_pricing').select('key,value'),PA.db.from('site_content').select('key,value,updated_at').in('key',[KEY,'venmo_username'])]);
   if(a.error)throw a.error;if(b.error)throw b.error;
   state.settings=(a.data||[]).find(r=>r.key==='settings')?.value||null;
   const row=(b.data||[]).find(r=>r.key===KEY);let v=row?.value;if(typeof v==='string'){try{v=JSON.parse(v)}catch(_){v=null}}
   state.site=v&&typeof v==='object'?v:null;state.venmo=String((b.data||[]).find(r=>r.key==='venmo_username')?.value||'');state.published=row?.updated_at||null;state.where='account';state.issue='';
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
  <details class="sp-products"><summary>Hats, signs, print and promo: starting prices</summary><div class="sp-prod-grid">${PRODUCT_ROWS.map(([id,name,def])=>`<label><span>${esc(name)}</span><span class="sp-price"><span>$</span><input name="prod_${esc(id)}" type="number" min="0" max="10000" step="0.5" value="${site.products[id]??''}" placeholder="${def}"></span></label>`).join('')}</div><p class="owner-mini">Leave one empty to keep the starting price shown in grey.</p></details>
  <div class="sp-grid"><fieldset><legend>Print add-ons (per piece)</legend>
   <label><span>Each extra small print</span><input name="p_extraSmall" type="number" min="0" max="100" step="0.5" value="${site.print.extraSmall}"></label>
   <label><span>Full front or back</span><input name="p_full" type="number" min="0" max="100" step="0.5" value="${site.print.full}"></label>
   <label><span>Oversized front or back</span><input name="p_oversized" type="number" min="0" max="100" step="0.5" value="${site.print.oversized}"></label>
   <label><span>Sleeve print</span><input name="p_sleeve" type="number" min="0" max="100" step="0.5" value="${site.print.sleeve}"></label>
   <p class="owner-mini">The first small print (like a left chest) is in the "from" price.</p></fieldset>
  <fieldset><legend>Embroidery (per piece, per spot)</legend>
   <label><span>First small logo (up to 4 in)</span><input name="e_first" type="number" min="0" max="100" step="0.5" value="${site.emb.first}"></label>
   <label><span>Each extra small logo</span><input name="e_small" type="number" min="0" max="100" step="0.5" value="${site.emb.small}"></label>
   <label><span>Large embroidery (back)</span><input name="e_large" type="number" min="0" max="200" step="0.5" value="${site.emb.large}"></label>
   <p class="owner-mini">For your own use only. The website shows embroidery as "price to be determined" and never shows these numbers.</p></fieldset>
  <fieldset><legend>Bigger sizes (per piece, never discounted)</legend>${['2XL','3XL','4XL'].map(z=>`<label><span>${z}</span><input name="z_${z}" type="number" min="0" max="100" step="0.5" value="${site.sizeFee[z]??0}"></label>`).join('')}<p class="owner-mini">Your Pricing page uses ${esc(['XXL','XXXL','XXXXL'].map((z,i)=>['2XL','3XL','4XL'][i]+' +'+usd(s.ups?.[z])).join(' · '))}.</p></fieldset>
  <fieldset><legend>Quantity savings (same design)</legend>${site.breaks.map((b,i)=>`<label><span>${i===0?'1+ pieces':esc(b[0])+'+ pieces'} · % off</span><input type="hidden" name="bmin_${i}" value="${esc(b[0])}"><input name="b_${i}" type="number" min="0" max="60" step="1" value="${esc(b[1])}"${i===0?' readonly':''}></label>`).join('')}<p class="owner-mini">Comes off the garment and print, not the size fees.</p></fieldset>
  <fieldset><legend>Turnaround the website promises (business days)</legend><label><span>Print, from</span><input name="t_p0" type="number" min="1" max="60" value="${esc(site.turnaround?.print?.[0]??7)}"></label><label><span>Print, up to</span><input name="t_p1" type="number" min="1" max="60" value="${esc(site.turnaround?.print?.[1]??10)}"></label><label><span>Embroidery, from</span><input name="t_e0" type="number" min="1" max="60" value="${esc(site.turnaround?.emb?.[0]??10)}"></label><label><span>Embroidery, up to</span><input name="t_e1" type="number" min="1" max="60" value="${esc(site.turnaround?.emb?.[1]??14)}"></label><p class="owner-mini">Orders of ${esc(site.turnaround?.bigOrder??144)} or more add ${esc(site.turnaround?.bigExtra??3)} days.</p></fieldset>
  <fieldset><legend>Bundle deals (% off when the cart has each part, 6+ pieces each)</legend>${(site.bundles||[]).map((b,i)=>`<label><span>${esc(b.label)}</span><input name="bd_${i}" type="number" min="0" max="40" step="1" value="${esc(b.pct)}"></label>`).join('')}<p class="owner-mini">Set to 0 to turn a bundle off.</p></fieldset>
  <fieldset><legend>Pickup times customers can pick</legend><label><span>One per line</span><textarea name="pickup" rows="3" maxlength="400">${esc((site.pickup||[]).join('\n'))}</textarea></label></fieldset></div></form>
  <form id="sp-venmo" class="sp-venmo"><fieldset><legend>Venmo for team stores</legend><p class="owner-mini">Players who pick Venmo see this name. Leave it empty and they're told you'll send it.</p><label><span>Your Venmo username</span><span class="sp-at">@<input name="venmo" maxlength="30" value="${esc(state.venmo||'')}" placeholder="username" autocomplete="off" spellcheck="false"></span></label><button type="button" class="btn ghost sm" data-sp="save-venmo">Save Venmo name</button></fieldset></form>
  </section>`;
 }
 function read(){
  const f=document.getElementById('sp-form');if(!f)return null;const site=siteNow(),s=S();const v=n=>f.elements[n]?.value;const okNum=(x,max)=>{const n=Number(x);return Number.isFinite(n)&&n>=0&&n<=max};
  const base={},blanks={},picked={};
  for(const it of ITEMS){const id=it[0],x=v('base_'+id);if(x===''||x==null)continue;if(!okNum(x,500))throw Error('Check the price for '+it[1]+'.');base[id]=r2(x);const gid=v('blank_'+id);const g=s.garments.find(y=>y.id===gid);if(g){picked[id]=g.id;blanks[id]=g.name}}
  const print={};for(const k of ['extraSmall','full','oversized','sleeve']){const x=v('p_'+k);if(!okNum(x,100))throw Error('Check the print add-ons.');print[k]=r2(x)}
  const emb={};for(const k of ['first','small','large']){const x=v('e_'+k);if(!okNum(x,200))throw Error('Check the embroidery prices.');emb[k]=r2(x)}
  const products={};for(const el of f.querySelectorAll('input[name^="prod_"]')){if(el.value==='')continue;if(!okNum(el.value,10000))throw Error('Check the product prices.');products[el.name.slice(5)]=r2(el.value)}
  const sizeFee={};for(const z of ['2XL','3XL','4XL']){const x=v('z_'+z);if(!okNum(x,100))throw Error('Check the size fees.');sizeFee[z]=r2(x)}
  const breaks=site.breaks.map((b,i)=>{const x=v('b_'+i);if(!okNum(x,60))throw Error('Check the quantity savings.');return [Number(v('bmin_'+i))||b[0],i===0?0:Math.round(Number(x))]});
  const n=(k,d)=>{const x=Number(v(k));return Number.isFinite(x)&&x>=1&&x<=60?Math.round(x):d};const tp=[n('t_p0',7),n('t_p1',10)],te=[n('t_e0',10),n('t_e1',14)];if(tp[1]<tp[0]||te[1]<te[0])throw Error('Turnaround "up to" must be the larger number.');
  const turnaround={...(site.turnaround||{}),print:tp,emb:te};
  const bundles=(site.bundles||[]).map((b,i)=>{const x=v('bd_'+i);if(!okNum(x,40))throw Error('Check the bundle percentages.');return {...b,pct:Math.round(Number(x))}});
  const pickup=String(v('pickup')||'').split('\n').map(x=>x.trim()).filter(Boolean).slice(0,8).map(x=>x.slice(0,60));
  return {base,blanks,picked,print,emb,products,sizeFee,breaks,options:site.options,turnaround,bundles,pickup:pickup.length?pickup:site.pickup};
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
  if(a==='save-venmo'){const v=String(document.querySelector('#sp-venmo input[name="venmo"]')?.value||'').trim().replace(/^@/,'');if(v&&!/^[A-Za-z0-9_-]{5,30}$/.test(v))return CC().toast('A Venmo username is 5 to 30 letters, numbers, dashes or underscores.');if(!confirm(v?'Show @'+v+' to players who pick Venmo?':'Remove the Venmo name from the website?'))return;const {error}=await PA.db.from('site_content').upsert([{key:'venmo_username',value:v,updated_at:new Date().toISOString()}],{onConflict:'key'});if(error)throw error;state.venmo=v;CC().toast(v?'Venmo name saved.':'Venmo name removed.');return}
  if(a==='team-price'){const id=btn.dataset.id,el=document.querySelector(`input[data-team-price="${CSS.escape(id)}"]`),v=Number(el?.value);if(!Number.isFinite(v)||v<0||v>1000)return CC().toast('Check the price.');const fe=document.querySelector(`input[data-team-fund="${CSS.escape(id)}"]`),fv=fe&&fe.value!==''?Number(fe.value):null;if(fv!=null&&(!Number.isFinite(fv)||fv<0||fv>500))return CC().toast('Check the team amount.');const {error}=await PA.db.rpc('group_order_set_price',{p_group:id,p_price:Math.round(v*100)/100,p_size_fees:null,p_fundraiser_each:fv==null?null:Math.round(fv*100)/100});if(error)throw error;CC().toast('Price saved. Players now see '+usd(v)+' each.');await loadTeams();return drawTeams()}
  if(a==='copy-roster'){const q=(CC().data().quotes||[]).find(x=>x.id===btn.dataset.id),r=q?.design_summary?.roster||[];const text=['Name\tSize\tQty\tNumber\tBack',...r.map(x=>[x.name,x.size,x.quantity,x.number||'',x.name_on_back||''].join('\t'))].join('\n');try{await navigator.clipboard.writeText(text);CC().toast('List copied. Paste it into a sheet.')}catch(_){CC().toast('Copy is blocked in this browser.')}return}
 }
 // ---------- shop orders in the quote inbox ----------
 const SIZE_CC={'2XL':'XXL','3XL':'XXXL','4XL':'XXXXL'};
 const tagFor=q=>({group_order:'Website group order ',kit_order:'Website kit order '}[q.design_summary?.kind]||'Website shop order ')+String(q.id).slice(0,8);
 function invoiceFor(q){return (CC().data().invoices||[]).find(i=>String(i.public_notes||'').includes(tagFor(q)))}
 function orderPanel(q){
  const d=q.design_summary||{};if(!['shop_order','group_order','kit_order'].includes(d.kind))return '';const group=d.kind==='group_order',kit=d.kind==='kit_order',roster=Array.isArray(d.roster)?d.roster:[];const items=Array.isArray(d.items)?d.items:[];const inv=invoiceFor(q);
  return `<div class="sp-order">${q.sms_consent&&q.contact_phone?`<div class="owner-flag sp-sms">TEXT WHEN READY · on for ${esc(q.contact_phone)}. Texting is not connected yet, so nothing is sent. When it is, setting the order to Ready for pickup would send: "Soundside Print Co.: your order is ready for pickup! Reply STOP to opt out."</div>`:''}<div class="owner-flag">${group?'GROUP ORDER'+(d.group_title?' · '+esc(d.group_title):'')+' · '+roster.length+' people':kit?'NEW HIRE KIT'+(d.kit_name?' · '+esc(d.kit_name):'')+(d.person?' for '+esc(d.person):''):'SHOP ORDER'} · Estimated total ${d.estimated_total==null?'to price':usd(d.estimated_total)}${d.all_priced===false&&d.estimated_total!=null?' plus items to price':''} · ${esc(d.fulfillment||(group?'Pickup or shipping to set with the organizer':'Pickup or shipping not chosen'))}${d.needed_by?' · needed by '+esc(d.needed_by):''} · Not charged. ${inv?'Draft invoice '+esc(inv.invoice_number)+' made; check it under Invoices.':'Check the design and prices, then make the invoice.'}</div>
  <div class="pr-scroll"><table class="pr-table sp-order-table"><thead><tr><th>Item</th><th>Sizes</th><th>Prints</th><th>Estimate</th></tr></thead><tbody>${items.map(x=>`<tr><td><strong>${esc(x.product)}</strong>${x.option==='premium'?' <span class="sp-tag">Premium</span>':''}<small>${esc(x.color_name||x.color||'')}</small></td><td>${Object.entries(x.sizes||{}).map(([z,n])=>esc(z)+' × '+esc(n)).join(', ')||esc(x.size||'')}</td><td>${esc((x.print_locations||[]).join(', ')||'None')}${(x.estimate?.prints||[]).length?'<small>'+x.estimate.prints.map(p=>esc(p.side)+' '+esc(p.size)+(p.add_on?' +'+usd(p.add_on):'')).join(' · ')+'</small>':''}</td><td>${x.estimate?usd(x.estimate.line_total)+'<small>'+usd(x.estimate.each_before_size_fees)+' each'+(x.estimate.quantity_savings_pct?' · '+esc(x.estimate.quantity_savings_pct)+'% off':'')+(x.estimate.size_fees?' · size fees '+usd(x.estimate.size_fees):'')+'</small>':'By quote'}</td></tr>`).join('')}</tbody></table></div>
  ${items.some(x=>x.decoration==='embroidery')?`<label class="owner-mini sp-embby">WHO STITCHES IT <select class="select" data-emb-by="${esc(q.id)}"><option value="">Not decided</option>${['Nick (local)','Overseas (Harsh)'].map(o=>`<option ${d.embroidery_by===o?'selected':''}>${esc(o)}</option>`).join('')}</select></label>`:''}
  ${roster.length?`<details class="sp-roster"><summary>Who's in (${roster.length})</summary><div class="pr-scroll"><table class="pr-table"><thead><tr><th>Name</th><th>Size</th><th>Qty</th><th>#</th><th>Back</th></tr></thead><tbody>${roster.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.size)}</td><td>${esc(r.quantity)}</td><td>${esc(r.number||'')}</td><td>${esc(r.name_on_back||'')}</td></tr>`).join('')}</tbody></table></div><button type="button" class="btn ghost sm" data-sp="copy-roster" data-id="${esc(q.id)}">Copy list for printing</button></details>`:''}${inv?'<button type="button" class="btn ghost sm" data-click="view" data-id="invoices">Review Draft Invoice</button>':`<button type="button" class="btn primary sm" data-sp="invoice" data-id="${esc(q.id)}">Make Draft Invoice from these estimates</button>`}</div>`;
 }
 async function makeInvoice(id){
  const q=(CC().data().quotes||[]).find(x=>x.id===id),d=q?.design_summary;if(!q||!['shop_order','group_order','kit_order'].includes(d?.kind))return CC().toast('Pick a shop, group or kit order first.');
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

 // ---------- team stores (open group orders) in the quote inbox ----------
 let teams={state:'idle',list:[]};
 async function loadTeams(){try{const g=await PA.db.from('group_orders').select('id,title,organizer_name,status,closes_on,price_each,size_fees,fundraiser,fundraiser_goal,fundraiser_each,design,quote_id,created_at').order('created_at',{ascending:false});if(g.error)throw g.error;const ids=(g.data||[]).map(x=>x.id);let e={data:[]};if(ids.length){e=await PA.db.from('group_order_entries').select('id,group_order_id,person_name,size,quantity,player_number,name_on_back,pay_method,paid,paid_at,created_at').in('group_order_id',ids);if(e.error)throw e.error}teams={state:'ready',list:(g.data||[]).map(x=>({...x,entries:(e.data||[]).filter(y=>y.group_order_id===x.id)}))}}catch(err){const m=String(err?.message||err);teams={state:/group_order|does not exist|schema cache/i.test(m)||err?.code==='42P01'||err?.code==='PGRST205'?'off':'error',list:[],msg:m.slice(0,160)}}}
 const amountOf=(g,e)=>g.price_each==null?null:r2((num(g.price_each)+num((g.size_fees||{})[e.size])+(g.fundraiser?num(g.fundraiser_each):0))*(num(e.quantity,1)||1));
 function teamCard(g){let owed=0,paid=0,raised=0;for(const e of g.entries){const a=amountOf(g,e)||0;owed+=a;if(e.paid){paid+=a;raised+=(g.fundraiser?num(g.fundraiser_each):0)*(num(e.quantity,1)||1)}}const pieces=g.entries.reduce((n,e)=>n+(num(e.quantity,1)||1),0);
  return `<article class="sp-team" data-team="${esc(g.id)}"><div class="owner-row"><div><h3>${esc(g.title)}</h3><p>${esc(g.organizer_name||'Organizer')} · ${esc(g.design?.product||'')}${g.design?.color_name?' · '+esc(g.design.color_name):''} · ${pieces} pieces · ${esc(g.status==='Sent'?'Sent to you':g.status==='Open'?'Taking sizes':'Closed')}${g.closes_on?' · last day '+esc(g.closes_on):''}</p></div><div class="sp-team-money"><span>Collected <b>${usd(paid)}</b></span><span>Still owed <b>${usd(Math.max(0,owed-paid))}</b></span></div></div>
  <div class="owner-actions"><label class="owner-mini">PRICE EACH (ESTIMATE PLAYERS SEE) <span class="sp-price"><span>$</span><input type="number" min="0" max="1000" step="0.5" data-team-price="${esc(g.id)}" value="${g.price_each??''}"></span></label>${g.fundraiser?`<label class="owner-mini">TEAM GETS PER ITEM <span class="sp-price"><span>$</span><input type="number" min="0" max="500" step="0.5" data-team-fund="${esc(g.id)}" value="${g.fundraiser_each??''}"></span></label>`:''}<button type="button" class="btn ghost sm" data-sp="team-price" data-id="${esc(g.id)}">Save price</button></div>${g.fundraiser?`<p class="owner-mini sp-fund">FUNDRAISER · ${usd(r2(raised))} raised for the team${g.fundraiser_goal?' of '+usd(g.fundraiser_goal)+' goal':''}${g.fundraiser_each==null?' · set the team amount per item so players see it':''}</p>`:''}
  ${g.entries.length?`<div class="pr-scroll"><table class="pr-table"><thead><tr><th>Name</th><th>Size</th><th>Qty</th><th>#</th><th>Amount</th><th>Pays by</th><th>Paid</th></tr></thead><tbody>${g.entries.map(e=>`<tr><td>${esc(e.person_name)}</td><td>${esc(e.size)}</td><td>${esc(e.quantity)}</td><td>${esc(e.player_number||'')}</td><td>${usd(amountOf(g,e))}</td><td>${esc(e.pay_method||'Cash')}</td><td><label class="sp-paid"><input type="checkbox" data-team-paid="${esc(e.id)}" ${e.paid?'checked':''} aria-label="${esc(e.person_name)} paid"> ${e.paid?'Paid':'Not yet'}</label></td></tr>`).join('')}</tbody></table></div>`:'<p class="owner-mini">No one has added a size yet.</p>'}</article>`}
 function teamsView(){return `<section class="owner-section sp-teams-wrap"><div class="owner-row"><div><span class="eyebrow">TEAM STORES</span><h2>Group orders and who has paid</h2><p>Players pay you by cash or Venmo. Check Paid when the money reaches you. Nothing is charged on the website.</p></div></div><div id="sp-teams">Loading team stores…</div></section>`}
 function drawTeams(){const el=document.getElementById('sp-teams');if(!el)return;if(teams.state==='off'){el.innerHTML='<div class="owner-empty">Team stores switch on after the group order database setup runs.</div>';return}if(teams.state==='error'){el.innerHTML=`<div class="owner-flag">Could not load team stores: ${esc(teams.msg)}</div>`;return}if(teams.state!=='ready'){el.textContent='Loading team stores…';return}el.innerHTML=teams.list.length?teams.list.map(teamCard).join(''):'<div class="owner-empty">No group orders yet.</div>'}
 // ---------- proofs (mockups the customer approves in their account) ----------
 let proofs={state:'idle',list:[]};
 async function loadProofs(){try{const r=await PA.db.from('proofs').select('id,user_id,quote_id,order_id,title,shop_note,status,customer_note,responded_at,created_at').order('created_at',{ascending:false});if(r.error)throw r.error;proofs={state:'ready',list:r.data||[]}}catch(err){const m=String(err?.message||err);proofs={state:/proofs|does not exist|schema cache/i.test(m)||err?.code==='42P01'||err?.code==='PGRST205'?'off':'error',list:[],msg:m.slice(0,160)}}}
 function proofSlot(q){return `<div class="sp-proofs" data-proofs-for="${esc(q.id)}"></div>`}
 function drawProofs(){for(const el of document.querySelectorAll('[data-proofs-for]')){const qid=el.dataset.proofsFor,q=(CC().data().quotes||[]).find(x=>x.id===qid);if(!q){el.innerHTML='';continue}if(proofs.state==='off'){el.innerHTML='<p class="owner-mini">Proofs switch on after the proof database setup runs.</p>';continue}if(proofs.state!=='ready'){el.innerHTML='';continue}const mine=proofs.list.filter(p=>p.quote_id===qid);
  el.innerHTML=`<div class="sp-proof-list">${mine.map(p=>`<div class="sp-proof"><strong>${esc(p.title)}</strong> <span class="sp-tag ${p.status==='Approved'?'sp-ok':p.status==='Waiting'?'':'sp-warn-tag'}">${esc(p.status==='Waiting'?'Waiting on customer':p.status)}</span>${p.customer_note?`<p class="owner-mini">Customer: ${esc(p.customer_note)}</p>`:''}</div>`).join('')}</div>${q.user_id?`<details class="sp-proof-send"><summary>Send a proof to ${esc(q.name||'the customer')}</summary><form data-proof-form="${esc(qid)}"><label class="owner-mini">TITLE <input class="input" name="title" maxlength="120" value="Your proof" required></label><label class="owner-mini">NOTE FOR THE CUSTOMER <textarea class="input" name="note" maxlength="1000" rows="2" placeholder="Size, ink colors, placement"></textarea></label><label class="owner-mini">MOCKUP PICTURE <input type="file" name="pic" accept="image/png,image/jpeg,image/webp" required></label><button class="btn primary sm" type="submit">Send proof</button></form></details>`:'<p class="owner-mini">This request has no customer account, so a proof cannot be sent here.</p>'}`}}
 function shrinkImage(file,max=1400){return new Promise((resolve,reject)=>{if(!file||!/^image\/(png|jpeg|webp)$/.test(file.type))return reject(Error('Pick a PNG, JPG or WEBP picture.'));if(file.size>15*1024*1024)return reject(Error('That picture is over 15 MB.'));const url=URL.createObjectURL(file),img=new Image();img.onload=()=>{const k=Math.min(1,max/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);let q=0.85,d=c.toDataURL('image/jpeg',q);while(d.length>1400000&&q>0.4){q-=0.15;d=c.toDataURL('image/jpeg',q)}d.length>1400000?reject(Error('That picture is too big even after shrinking.')):resolve(d)};img.onerror=()=>{URL.revokeObjectURL(url);reject(Error('Could not read that picture.'))};img.src=url})}
 async function sendProof(form){const qid=form.dataset.proofForm,q=(CC().data().quotes||[]).find(x=>x.id===qid);if(!q?.user_id)return CC().toast('This request has no customer account.');const f=new FormData(form),title=String(f.get('title')||'').trim().slice(0,120)||'Your proof',note=String(f.get('note')||'').trim().slice(0,1000);const data=await shrinkImage(f.get('pic'));if(!confirm('Send "'+title+'" to '+(q.name||q.email||'this customer')+'? They will see it in their account and can approve it or ask for changes.'))return;const {error}=await PA.db.from('proofs').insert({user_id:q.user_id,quote_id:q.id,title,shop_note:note,image_data:data});if(error)throw error;CC().toast('Proof sent. It shows in their account now.');await loadProofs();drawProofs()}
 async function mountTeams(){wire();await Promise.all([loadTeams(),loadProofs()]);drawTeams();drawProofs()}
 function draw(){const root=document.getElementById('sp-root');if(root)root.innerHTML=shell()}
 let wired=false,busy=false;
 function wire(){if(wired)return;wired=true;
  document.addEventListener('click',async e=>{const b=e.target.closest('button[data-sp]');if(!b)return;e.preventDefault();if(busy)return;busy=true;b.disabled=true;try{await act(b)}catch(err){CC().toast(String(err?.message||err||'Something went wrong.').slice(0,200))}finally{busy=false;if(document.body.contains(b))b.disabled=false}});
  document.addEventListener('submit',async e=>{const f=e.target.closest?.('form[data-proof-form]');if(!f)return;e.preventDefault();const b=f.querySelector('button[type=submit]');if(b)b.disabled=true;try{await sendProof(f)}catch(err){CC().toast(String(err?.message||err).slice(0,200))}finally{if(b&&document.body.contains(b))b.disabled=false}});
  document.addEventListener('change',async e=>{if(e.target.matches?.('select[data-emb-by]')){const id=e.target.dataset.embBy,q=(CC().data().quotes||[]).find(x=>x.id===id);if(!q)return;const next={...(q.design_summary||{}),embroidery_by:e.target.value||null};const {error}=await PA.db.from('quote_requests').update({design_summary:next}).eq('id',id);if(error){CC().toast(String(error.message||error).slice(0,200));return}q.design_summary=next;CC().toast(e.target.value?'Saved: '+e.target.value+' stitches this one.':'Cleared.');return}
   if(e.target.matches?.('input[data-team-paid]')){const box=e.target,want=box.checked;box.disabled=true;try{const {error}=await PA.db.rpc('group_order_mark_paid',{p_entry:box.dataset.teamPaid,p_paid:want,p_method:null});if(error)throw error;CC().toast(want?'Marked paid.':'Marked not paid.');await loadTeams();drawTeams()}catch(err){box.checked=!want;box.disabled=false;CC().toast(String(err?.message||err).slice(0,200))}return}
   if(e.target.matches?.('#sp-form select.sp-blank')){state.picks[e.target.name.slice(6)]=e.target.value;let keep={};try{keep=read()||{}}catch(_){}state.site={...siteNow(),...keep,picked:{...(siteNow().picked||{}),...state.picks}};draw()}});
 }
 async function mount(){wire();if(!state.loaded){draw();await load()}draw()}
 return Object.freeze({view,mount,orderPanel,teamsView,mountTeams,proofSlot,wire,ITEMS,_state:()=>state});
})();
document.addEventListener('DOMContentLoaded',()=>window.PersenShopPrices?.wire());
