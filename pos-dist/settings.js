/* POS Settings page (owner). Register buttons, lock time, Quick Quote, feature switches and the
 * Quick Quote price list (the same list as Command Center -> Pricing). Saving needs the owner PIN,
 * which the server checks; nothing is saved without it. */
(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const S=window.PersenPOSSettings,M=window.PersenPOSSettingsModel,P=window.PersenPricing;
 let db=null,saved=null,draft=null,pricingSaved=null,pricing=null,dirtyRegister=false,dirtyPricing=false,saving=false;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const say=t=>{$('notice').textContent=t};
 const money=n=>'$'+(Number(n)||0).toFixed(2);
 const list=v=>String(v||'').split(/[,\s]+/).map(x=>x.trim()).filter(Boolean);
 function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n}

 // ---------- Register, Quick Quote and features ----------
 function chips(host,values,fmt){host.replaceChildren(...values.map(v=>el('span','st-chip',fmt(v))))}
 function fillRegister(){
  $('set-amounts').value=draft.quickAmounts.join(', ');
  $('set-discounts').value=draft.discounts.join(', ');
  $('set-lock').value=String(draft.autoLockMinutes);
  $('set-qq-on').checked=draft.quickQuote.enabled;
  $('set-qq-qtys').value=draft.quickQuote.quantities.join(', ');
  $('set-f-preorders').checked=draft.features.preorders;
  previewRegister();
 }
 function previewRegister(){
  chips($('amounts-preview'),draft.quickAmounts,v=>'+$'+v);
  chips($('discounts-preview'),[0,...draft.discounts],v=>v?v+'%':'None');
 }
 function readRegister(){
  draft=M.normalizeSettings({
   quickAmounts:list($('set-amounts').value),
   discounts:list($('set-discounts').value),
   autoLockMinutes:Number($('set-lock').value),
   quickQuote:{enabled:$('set-qq-on').checked,quantities:list($('set-qq-qtys').value)},
   // Estimates and invoices were taken off the POS (Dec 10). Invoices stay on behind the scenes. 'preorders' now switches register orders (pickup or ship).
   features:{estimates:false,invoices:true,preorders:$('set-f-preorders').checked}
  });
  dirtyRegister=JSON.stringify(draft)!==JSON.stringify(saved);
  previewRegister();markDirty();
 }

 // ---------- Price list editors ----------
 // columns: [{key,label,type:'text'|'number'|'select',options,step,min,max}]
 function table(host,rows,columns,{add,addLabel,minRows=0,removeLabel='Remove'}){
  host.replaceChildren();
  const t=el('table','st-table'),head=el('tr');
  for(const c of columns)head.append(el('th','',c.label));head.append(el('th','',''));
  const thead=el('thead');thead.append(head);t.append(thead);
  const body=el('tbody');
  rows.forEach((row,i)=>{
   const tr=el('tr');
   for(const c of columns){
    const td=el('td');td.dataset.label=c.label;
    let input;
    if(c.type==='select'){input=el('select');for(const [v,l] of c.options)input.append(new Option(l,v));input.value=String(row[c.key]??'')}
    else{input=el('input');input.type=c.type==='number'?'number':'text';if(c.type==='number'){input.inputMode='decimal';input.step=c.step||'0.01';if(c.min!==undefined)input.min=c.min;if(c.max!==undefined)input.max=c.max}else input.maxLength=c.max||80;input.value=row[c.key]??''}
    input.setAttribute('aria-label',c.label+' (row '+(i+1)+')');
    input.addEventListener('input',()=>{row[c.key]=c.type==='number'?(input.value===''?0:Number(input.value)):input.value;pricingChanged(false)});
    td.append(input);tr.append(td);
   }
   const td=el('td');
   if(rows.length>minRows){const b=el('button','st-remove',removeLabel);b.type='button';b.onclick=()=>{rows.splice(i,1);pricingChanged(true)};td.append(b)}
   tr.append(td);body.append(tr);
  });
  t.append(body);host.append(t);
  if(add){const b=el('button','st-add',addLabel);b.type='button';b.onclick=()=>{rows.push(add());pricingChanged(true)};host.append(b)}
 }
 function fields(host,obj,defs){
  host.replaceChildren();
  for(const d of defs){
   const l=el('label','st-field',d.label);if(d.help)l.append(el('small','',d.help));
   const i=el('input');i.type='number';i.inputMode='decimal';i.step=d.step||'0.01';if(d.min!==undefined)i.min=d.min;if(d.max!==undefined)i.max=d.max;
   i.value=obj[d.key]??0;i.addEventListener('input',()=>{obj[d.key]=i.value===''?0:Number(i.value);pricingChanged(false)});
   l.append(i);host.append(l);
  }
 }
 function newId(prefix){return prefix+'-'+Math.random().toString(36).slice(2,8)}
 function renderPricing(){
  table($('ed-garments'),pricing.garments,[
   {key:'name',label:'Garment',type:'text',max:80},
   {key:'cost',label:'Blank cost (S–XL)',type:'number',min:0,max:1000},
   {key:'cost2x',label:'2XL cost',type:'number',min:0,max:1000},
   {key:'cost3x',label:'3XL+ cost',type:'number',min:0,max:1000},
   {key:'india',label:'Harsh DTF price (0 = none)',type:'number',min:0,max:1000},
   {key:'indiaEmb',label:'Harsh embroidery price (0 = none)',type:'number',min:0,max:1000}
  ],{minRows:1,addLabel:'+ Add garment',add:()=>({id:newId('g'),name:'New garment',type:'other',cost:0,cost2x:0,cost3x:0,india:0,indiaEmb:0})});
  table($('ed-places'),pricing.placements,[
   {key:'name',label:'Name',type:'text',max:60},
   {key:'spot',label:'Where',type:'select',options:[['front','Front'],['back','Back'],['sleeve','Sleeve']]},
   {key:'w',label:'Width (in)',type:'number',step:'0.5',min:0.5,max:30},
   {key:'h',label:'Height (in)',type:'number',step:'0.5',min:0.5,max:30}
  ],{minRows:1,addLabel:'+ Add print size',add:()=>({id:newId('p'),spot:'front',name:'New size',w:4,h:4})});
  if(!Array.isArray(pricing.profitSteps))pricing.profitSteps=P.normalize(pricing).profitSteps;
  table($('ed-steps'),pricing.profitSteps,[
   {key:'min',label:'From quantity',type:'number',step:'1',min:1,max:100000},
   {key:'amount',label:'Profit per shirt ($)',type:'number',step:'0.25',min:0,max:500}
  ],{minRows:1,addLabel:'+ Add quantity break',add:()=>({min:(pricing.profitSteps[pricing.profitSteps.length-1]?.min||1)*2,amount:2.5})});
  table($('ed-tiers'),pricing.tiers,[
   {key:'min',label:'From quantity',type:'number',step:'1',min:1,max:100000},
   {key:'margin',label:'Profit %',type:'number',step:'1',min:0,max:85}
  ],{minRows:1,addLabel:'+ Add quantity break',add:()=>({min:(pricing.tiers[pricing.tiers.length-1]?.min||1)*2,margin:30})});
  fields($('ed-profit'),pricing,[
   {key:'minProfit',label:'Minimum profit per shirt ($)',min:0},
   {key:'roundTo',label:'Round prices up to ($)',help:'0.50 gives $24.50, 1 gives $25.',min:0.01},
   {key:'ownerPriceMin',label:'You set the price from (pieces)',help:'At this many or more, Quick Quote asks for your price.',step:'1',min:2},
   {key:'smallOrderQty',label:'Orders under (pieces)',step:'1',min:1},
   {key:'smallOrderMargin',label:'…keep at least this profit (%)',help:'50 means the price is at least double your cost.',step:'1',min:0,max:85},
   {key:'inPersonPct',label:'In-person discount (%)',help:'Quotes show the standard price this much higher, then take it off.',step:'1',min:0,max:50},
   {key:'maxStepDrop',label:'Smooth price scale (%)',help:'Biggest drop from one quantity step to the next (1, 6, 12, 24, 48, 50, 100, 250, 500, 1000). Only raises prices. 0 = off.',step:'1',min:0,max:90},
   {key:'fleeceDollars',label:'Hoodies, crewnecks & zips: extra profit ($)',help:'Added on top of the profit above for every hoodie, crewneck, zip and quarter-zip.',min:0,max:500},
   {key:'fleeceExtra',label:'Hoodies, crewnecks & zips: price raised by (%) — % mode only',help:'Only used when profit is a % of the price.',step:'1',min:0,max:100}
  ]);
  // Size add-ons (customer price per piece). Older saved lists only had 2XL and 3XL+.
  if(!pricing.ups)pricing.ups=P.normalize(pricing).ups;delete pricing.up2x;delete pricing.up3x;
  const ups=el('div','st-grid');$('ed-profit').append(ups);
  fields(ups,pricing.ups,[
   {key:'XXL',label:'2XL extra charge ($)',min:0},
   {key:'XXXL',label:'3XL extra charge ($)',min:0},
   {key:'XXXXL',label:'4XL extra charge ($)',min:0},
   {key:'XXXXXL',label:'5XL extra charge ($)',min:0}
  ]);
  table($('ed-sheets'),pricing.ninja.sheets,[
   {key:'ft',label:'Sheet length (ft)',type:'number',step:'1',min:1,max:100},
   {key:'rate',label:'Price per sq in ($)',type:'number',step:'0.001',min:0,max:1}
  ],{minRows:1,addLabel:'+ Add sheet length',add:()=>({ft:10,rate:0.026})});
  fields($('ed-press'),pricing.ninja,[
   {key:'shipping',label:'Transfer shipping per order ($)',min:0},
   {key:'usualFt',label:'Usual sheet you buy (ft)',step:'1',min:1},
   {key:'gap',label:'Space between designs (in)',step:'0.1',min:0,max:3}
  ]);
  const press=el('div','st-grid');$('ed-press').append(press);
  fields(press,pricing.inhouse,[
   {key:'labor',label:'Pressing time per print ($)',min:0},
   {key:'supplies',label:'Supplies per shirt ($)',min:0}
  ]);
  fields($('ed-bulk'),pricing.india,[
   {key:'minQty',label:'Minimum order',step:'1',min:1},
   {key:'extraPlacement',label:'Extra print location ($ each)',min:0},
   {key:'shippingEach',label:'Shipping estimate per shirt ($)',min:0},
   {key:'handlingEach',label:'Your handling fee per piece ($)',min:0},
   {key:'dutyPct',label:'Duty (%)',step:'0.1',min:0,max:100},
   {key:'orderFee',label:'Fee per order ($)',min:0}
  ]);
  // Off (default): every price comes from the Ninja cost, 100+ too; the owner types the price for Harsh orders.
  {const l=el('label','st-field st-check'),c=el('input');c.type='checkbox';c.checked=pricing.india.auto===true;
   c.addEventListener('change',()=>{pricing.india.auto=c.checked;pricingChanged(false)});
   l.append(c,document.createTextNode(` Suggest ${pricing.ownerPriceMin||100}+ prices from Harsh's costs`),el('small','','Off: every price comes from your Ninja cost, and you type the price yourself when Harsh makes an order.'));
   $('ed-bulk').prepend(l)}
  if(!Array.isArray(pricing.india.markups))pricing.india.markups=P.normalize(pricing).india.markups;
  table($('ed-markups'),pricing.india.markups,[
   {key:'min',label:'From (pieces)',type:'number',step:'1',min:1,max:100000},
   {key:'pct',label:'Profit on top (%)',type:'number',step:'1',min:0,max:300}
  ],{minRows:1,addLabel:'+ Add a size',add:()=>({min:2000,pct:20})});
  renderPreviewOptions();renderPreview();
 }
 function renderPreviewOptions(){
  const g=$('pv-garment'),f=$('pv-front'),b=$('pv-back');
  const keep=[g.value,f.value,b.value];
  g.replaceChildren(...pricing.garments.map(x=>new Option(x.name||'Garment',x.id)));
  f.replaceChildren(new Option('None',''),...pricing.placements.filter(p=>p.spot==='front').map(p=>new Option(`${p.name} ${p.w}"×${p.h}"`,p.id)));
  b.replaceChildren(new Option('None',''),...pricing.placements.filter(p=>p.spot==='back').map(p=>new Option(`${p.name} ${p.w}"×${p.h}"`,p.id)));
  g.value=pricing.garments.some(x=>x.id===keep[0])?keep[0]:pricing.garments[0]?.id||'';
  f.value=[...f.options].some(o=>o.value===keep[1])?keep[1]:([...f.options].find(o=>o.value==='front-full')?.value||f.options[1]?.value||'');
  b.value=[...b.options].some(o=>o.value===keep[2])?keep[2]:'';
 }
 function renderPreview(){
  const host=$('pv-sheet');host.replaceChildren();
  let s;try{s=P.normalize(pricing)}catch{host.append(el('p','st-error','Check the numbers above.'));return}
  const ids=[$('pv-front').value,$('pv-back').value].filter(Boolean);
  const qtys=draft?.quickQuote?.quantities||[1,6,12,24,48,100];
  const rows=P.sheet(s,$('pv-garment').value,ids,qtys);
  const t=el('table','st-table st-preview-table'),h=el('tr');
  for(const x of ['Quantity','Price per shirt','Your cost','Profit each'])h.append(el('th','',x));
  const thead=el('thead');thead.append(h);t.append(thead);const body=el('tbody');
  for(const r of rows){const tr=el('tr');if(!r.missing&&r.bulk){tr.append(el('td','',r.qty+'+'),el('td','st-strong',money(r.price)+' (suggested, Harsh)'),el('td','',money(r.costEach)+' + '+money(r.bulk.handling)+' handling'),el('td','',money(r.bulk.profitEach)+' + handling'))}else if(!r.missing&&r.needsPrice){tr.append(el('td','',r.qty+'+'),el('td','st-strong','You set'),el('td','',s.india.auto?'no Harsh price yet':'no blank cost yet'),el('td','','—'))}else if(r.missing){tr.append(el('td','',r.qty+'+'),el('td','','—'),el('td','','—'),el('td','','—'))}else tr.append(el('td','',r.qty+(r.qty>1?'+':'')),el('td','st-strong',money(r.price)),el('td','',money(r.costEach)),el('td','',money(r.profitEach)+' ('+r.marginPct+'%)'));body.append(tr)}
  t.append(body);host.append(t);
 }
 function pricingChanged(rerender){
  dirtyPricing=JSON.stringify(pricing)!==JSON.stringify(pricingSaved);
  if(rerender)renderPricing();else{renderPreviewOptions();renderPreview()}
  markDirty();
 }
 function markDirty(){
  const dirty=dirtyRegister||dirtyPricing;
  $('savebar').hidden=!dirty;
  $('dirty-text').textContent=dirtyRegister&&dirtyPricing?'Register settings and prices have changes that aren\'t saved.':dirtyPricing?'Prices have changes that aren\'t saved.':'Register settings have changes that aren\'t saved.';
 }
 function discard(){
  draft=clone(saved);pricing=clone(pricingSaved);dirtyRegister=dirtyPricing=false;
  fillRegister();renderPricing();markDirty();say('Changes undone.');
 }
 // ---------- Save with PIN ----------
 function askPin(){
  if(saving)return;
  const d=$('pin-dialog');$('pin-input').value='';$('pin-error').textContent='';
  if(typeof d.showModal==='function')d.showModal();else d.setAttribute('open','');
  $('pin-input').focus();
 }
 async function save(pin){
  if(saving)return;saving=true;$('pin-ok').disabled=true;$('pin-error').textContent='';
  try{
   const changes={pin};
   if(dirtyRegister)changes.register=draft;
   if(dirtyPricing)changes.pricing=P.normalize(pricing);
   await S.save(db,changes);
   saved=clone(draft);
   if(dirtyPricing){pricing=clone(changes.pricing);pricingSaved=clone(pricing)}
   dirtyRegister=dirtyPricing=false;markDirty();
   $('pin-dialog').close?.();
   $('price-source').textContent='Your price list. Saved just now; Command Center → Pricing shows the same prices.';
   say('Saved. The register picks up the new settings the next time it loads.');
   if(changes.pricing)renderPricing();
  }catch(e){$('pin-error').textContent=e.message||'Could not save.'}
  finally{saving=false;$('pin-ok').disabled=false}
 }

 async function boot(){
  try{
   if(!window.PA?.ready)throw Error('POS database connection unavailable');
   db=PA.db;const me=await PA.me();
   if(!me){$('auth').hidden=false;say('Sign in with your POS owner account.');return}
   if(!await PA.isAdmin(me))throw Error('This account is not allowed to change POS settings');
   $('auth').hidden=true;$('workspace').hidden=false;
   say('Loading your settings…');
   const [reg,pr]=await Promise.all([S.load(db),S.loadPricing(db)]);
   saved=clone(reg);draft=clone(reg);
   pricingSaved=clone(P.normalize(pr.settings||null));pricing=clone(pricingSaved);
   $('price-source').textContent=pr.source==='command-center'?'Your price list from Command Center → Pricing. Changes here show there too.':pr.source==='device'?'Couldn\'t reach Command Center, showing the last copy saved on this device. Saving needs a connection.':'Starting prices. Change them here or in Command Center → Pricing, then save.';
   fillRegister();renderPricing();markDirty();
   say('Ready. Change anything, then press Save changes.');
  }catch(err){say('Cannot open Settings: '+err.message)}
 }
 // ---------- Wire up ----------
 for(let m=1;m<=15;m++)$('set-lock').append(new Option(m+(m===1?' minute':' minutes'),String(m)));
 for(const id of ['set-amounts','set-discounts','set-qq-qtys'])$(id).addEventListener('change',()=>{readRegister();fillRegister()});
 for(const id of ['set-amounts','set-discounts','set-qq-qtys'])$(id).addEventListener('input',()=>{readRegister()});
 for(const id of ['set-lock','set-qq-on','set-f-preorders'])$(id).addEventListener('change',readRegister);
 for(const id of ['pv-garment','pv-front','pv-back'])$(id).addEventListener('change',renderPreview);
 $('save').onclick=askPin;$('discard').onclick=discard;
 $('pin-cancel').onclick=()=>$('pin-dialog').close?.();
 $('pin-form').addEventListener('submit',e=>{e.preventDefault();const pin=$('pin-input').value.trim();if(!M.PIN.test(pin)){$('pin-error').textContent='Enter your 4 to 8 number PIN.';return}void save(pin)});
 window.addEventListener('beforeunload',e=>{if(dirtyRegister||dirtyPricing){e.preventDefault();e.returnValue=''}});
 $('login').onsubmit=async e=>{e.preventDefault();try{const f=new FormData(e.target);await PA.signIn(String(f.get('email')),String(f.get('password')));await boot()}catch(err){say('Sign in failed: '+err.message)}};
 boot();
})();
