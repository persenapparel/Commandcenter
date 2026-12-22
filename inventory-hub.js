/* Persen Command Center — simple owner-only inventory hub (the Stock page).
   Dec 22: youth sizes, "Counted" date on each product, and Paste a count (a whole count in one save,
   through inventory_import_count). Parsing lives in stock-match.js. */
(()=>{'use strict';
 const YOUTH=['YXS','YS','YM','YL','YXL'];
 const SIZES=[...YOUTH,'XS','S','M','L','XL','2XL','3XL','4XL','5XL','OS'];
 const isYouth=s=>YOUTH.includes(String(s||'').toUpperCase());
 const shortDate=d=>{const t=Date.parse(d);return Number.isFinite(t)?new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'}):''};
 let tab='blanks',search='',state=null,working=false;
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const dollars=n=>'$'+(Number(n||0)/100).toFixed(2);
 const nameKey=s=>String(s||'').trim().toLowerCase();
 const $=(parent,selector)=>parent.querySelector(selector);
 const $$=(parent,selector)=>[...parent.querySelectorAll(selector)];
 const node=(tag,cls,txt)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(txt!==undefined)el.textContent=txt;return el};
 async function checked(query){const r=await query;if(r.error)throw r.error;return r.data}
 function note(text){const e=document.querySelector('#inventory-hub-message');if(e)e.textContent=text}
 function sum(list){return list.reduce((n,x)=>n+(Number(x.quantity)||0),0)}
 async function load(host){
  if(!window.PA?.ready||!window.PA?.db){host.textContent='Connect to your Command Center to edit inventory.';return;}
  const db=PA.db;
  const [stock,catalog,events,tiles]=await Promise.all([
   checked(db.from('stock_items').select('*').order('product_name').limit(2500)),
   checked(db.from('inventory_catalog').select('name,inventory_type,price_cents,is_active').order('name').limit(1000)),
   checked(db.from('inventory_event_profiles').select('id,name,event_date,active').order('event_date',{ascending:false}).limit(150)),
   checked(db.from('inventory_event_quick_products').select('event_id,product_name,sort_order').order('sort_order').limit(1200))
  ]);
  // Boxes need the Dec 22 database update; until it's in, the Boxes tab says so and the rest works.
  let boxes=null;try{const r=await db.from('stock_boxes').select('id,code,name,location,note,updated_at').order('name').limit(500);if(!r.error&&Array.isArray(r.data))boxes=r.data}catch(_){}
  state={stock,catalog,events,tiles,boxes};draw(host);
 }
 function groups(){
  const map=new Map();
  for(const c of state.catalog){map.set(nameKey(c.name),{name:c.name,meta:c,rows:[]})}
  for(const s of state.stock){const key=nameKey(s.product_name||s.sku);if(!map.has(key))map.set(key,{name:s.product_name||s.sku,meta:{inventory_type:'blanks',price_cents:null},rows:[]});map.get(key).rows.push(s)}
  return [...map.values()].sort((a,b)=>a.name.localeCompare(b.name));
 }
 function draw(host){
  host.replaceChildren();host.className='inventory-hub';
  const header=node('header','hub-header');header.innerHTML='<div><span class="hub-eyebrow">PERSEN STOCK</span><h2>Everything in its place.</h2><p>One product, every size. Tap the pencil to edit quantities, or paste a whole count.</p></div>';
  const tabs=node('div','hub-tabs');for(const [id,label] of [['blanks','Blanks'],['sales','Sales Products'],['boxes','Boxes'],['events','Event Quick Tiles']]){
   const b=node('button','hub-tab'+(tab===id?' selected':''),label);b.type='button';b.setAttribute('aria-pressed',String(tab===id));b.onclick=()=>{tab=id;draw(host)};tabs.append(b)
  }header.append(tabs);host.append(header);
  const status=node('p','hub-status');status.id='inventory-hub-message';status.setAttribute('role','status');status.setAttribute('aria-live','polite');host.append(status);
  const SB=window.PersenStockBoxes;
  if(SB){const glance=node('div','sb-glance');glance.innerHTML=SB.factsHtml(SB.facts(state.stock,state.catalog,state.boxes||[]));host.append(glance);scanBar(host)}
  if(tab==='boxes'){showBoxes(host);return}
  if(tab==='events'){showEvents(host);return}
  const items=groups().filter(x=>(x.meta.inventory_type||'blanks')===tab);
  const total=sum(items.flatMap(x=>x.rows));
  const summary=node('div','hub-summary');summary.innerHTML='<span><strong>'+items.length+'</strong><small>Products</small></span><span><strong>'+total+'</strong><small>Units on hand</small></span><span><strong>'+items.reduce((n,x)=>n+x.rows.filter(r=>r.quantity>0).length,0)+'</strong><small>Sizes in stock</small></span>';host.append(summary);
  const tools=node('div','hub-toolbar');
  const searchInput=node('input','field');searchInput.type='search';searchInput.placeholder='Find a product';searchInput.value=search;searchInput.setAttribute('aria-label','Search inventory products');searchInput.oninput=()=>{search=searchInput.value;showCards(host)};tools.append(searchInput);
  const add=node('button','btn primary sm','+ Add Product');add.type='button';add.onclick=()=>editor(host,null);tools.append(add);
  const paste=node('button','btn ghost sm','📋 Paste a count');paste.type='button';paste.onclick=()=>pasteCount(host);tools.append(paste);
  host.append(tools);
  const list=node('div','hub-cards');list.id='hub-card-list';host.append(list);showCards(host);
 }
 function showCards(host){
  const list=$(host,'#hub-card-list');if(!list)return;list.replaceChildren();
  const items=groups().filter(x=>(x.meta.inventory_type||'blanks')===tab&&x.name.toLowerCase().includes(search.trim().toLowerCase()));
  if(!items.length){list.append(node('p','hub-empty',search?'No products matched your search.':'Nothing here yet. Use + Add Product to begin.'));return}
  for(const g of items){
   const card=node('article','hub-product');
   const top=node('div','hub-product-top');
   const info=node('div');const title=node('h3','',g.name);info.append(title);
   const units=sum(g.rows),colors=[...new Set(g.rows.map(x=>x.color).filter(Boolean))];
   const counted=g.rows.reduce((m,r)=>r.updated_at&&r.updated_at>m?r.updated_at:m,'');
   info.append(node('p','',units+' total · '+(colors.length?colors.join(' / '):'No color set')+(tab==='sales'?' · '+(g.meta.price_cents!=null?dollars(g.meta.price_cents):'Set selling price'):'')+(counted?' · Counted '+shortDate(counted):'')));
   const button=node('button','hub-pencil','✎ Edit');button.type='button';button.setAttribute('aria-label','Edit '+g.name+' stock and sizes');button.onclick=()=>editor(host,g);const labels=node('button','hub-pencil','🏷️ Labels');labels.type='button';labels.setAttribute('aria-label','Print barcode labels for '+g.name);labels.onclick=()=>labelDialog(host,g.rows,g.name);const acts=node('div','hub-card-acts');acts.append(labels,button);top.append(info,acts);card.append(top);
   const bySize=new Map(SIZES.map(x=>[x,0]));for(const r of g.rows)bySize.set(r.size.toUpperCase(),(bySize.get(r.size.toUpperCase())||0)+r.quantity);
   const pills=node('div','hub-size-pills');for(const size of SIZES){const count=bySize.get(size)||0;if(!count)continue;const el=node('span','hub-size-chip',size+'  '+count);pills.append(el)}
   if(!pills.childElementCount)pills.append(node('span','hub-size-chip','No stock on hand'));
   card.append(pills);list.append(card)
  }
 }
 function editor(host,group){
  if(working)return;
  const old=$(host,'.hub-editor');if(old)old.remove();
  const wrap=node('section','hub-editor');wrap.setAttribute('aria-label','Edit product and size quantities');
  const heading=node('div','hub-editor-heading');heading.append(node('h3','',group?'Edit '+group.name:'New '+(tab==='sales'?'sales product':'blank product')));
  const cancel=node('button','btn ghost sm','Cancel');cancel.type='button';cancel.onclick=()=>wrap.remove();heading.append(cancel);wrap.append(heading);
  const form=node('form','hub-edit-form');
  const nameLabel=node('label','hub-field');nameLabel.append(node('span','', 'Product name'));
  const nameInput=node('input','field');nameInput.name='name';nameInput.required=true;nameInput.maxLength=140;nameInput.value=group?.name||'';nameInput.readOnly=!!group;nameInput.placeholder='e.g. Christmas Hoodie';nameLabel.append(nameInput);form.append(nameLabel);
  const categoryLabel=node('label','hub-field');categoryLabel.append(node('span','','Inventory type'));
  const category=node('select','select');category.name='inventory_type';
  for(const [value,label] of [['blanks','Blank apparel / supplies'],['sales','Finished products for sale']]){const option=node('option','',label);option.value=value;category.append(option)}
  category.value=group?.meta.inventory_type||tab;categoryLabel.append(category);form.append(categoryLabel);
  const priceLabel=node('label','hub-field');priceLabel.append(node('span','','Selling price ($)'));
  const price=node('input','field');price.type='number';price.min=0;price.max=1000000;price.step='0.01';price.inputMode='decimal';price.value=group?.meta.price_cents!=null?(group.meta.price_cents/100).toFixed(2):'';price.placeholder='e.g. 25.00';priceLabel.append(price);form.append(priceLabel);
  const togglePrice=()=>{priceLabel.hidden=category.value!=='sales';price.required=category.value==='sales'};category.onchange=togglePrice;togglePrice();
  const youthLabel=node('label','hub-check');const youth=node('input');youth.type='checkbox';youth.checked=(group?.rows||[]).some(r=>isYouth(r.size)&&r.quantity>0);youthLabel.append(youth,node('span','',' Youth sizes (YXS to YXL)'));form.append(youthLabel);
  const editColors=node('div','hub-colors');form.append(editColors);
  const showYouth=()=>{for(const c of $$(editColors,'.hub-size-input[data-youth]'))c.hidden=!youth.checked};youth.onchange=()=>{showYouth();updatePreview()};
  const colorList=[...new Set((group?.rows||[]).map(x=>x.color||'Unspecified'))];if(!colorList.length)colorList.push('Unspecified');
  const showColor=color=>{
   const colorRows=(group?.rows||[]).filter(x=>nameKey(x.color||'Unspecified')===nameKey(color));
   if($$(editColors,'.hub-color').some(el=>nameKey(el.dataset.color)===nameKey(color))){note('That color is already included.');return}
   const fieldset=node('fieldset','hub-color');fieldset.dataset.color=color;fieldset.append(node('legend','',color));
   const sizeGrid=node('div','hub-size-grid');
   for(const size of SIZES){const cell=node('label','hub-size-input');if(isYouth(size)){cell.dataset.youth='1';cell.hidden=!youth.checked}cell.append(node('span','',size));const inp=node('input','field');inp.type='number';inp.min=0;inp.max=1000000;inp.step='1';inp.inputMode='numeric';inp.required=true;inp.dataset.size=size;inp.value=String(colorRows.find(x=>x.size.toUpperCase()===size)?.quantity??0);inp.setAttribute('aria-label',color+' '+size+' quantity');cell.append(inp);sizeGrid.append(cell)}
   fieldset.append(sizeGrid);editColors.append(fieldset)
  };
  colorList.forEach(showColor);
  const addColorRow=node('div','hub-add-color');const newColor=node('input','field');newColor.placeholder='Add another color (e.g. Navy)';newColor.maxLength=60;addColorRow.append(newColor);
  const addColor=node('button','btn ghost sm','+ Add Color');addColor.type='button';addColor.onclick=()=>{const val=newColor.value.trim();if(!val){note('Enter a color first.');return}if($$(editColors,'.hub-color').length>=18){note('Maximum 18 colors per edit.');return}showColor(val);newColor.value='';updatePreview()};addColorRow.append(addColor);form.append(addColorRow);
  const preview=node('div','hub-edit-total');form.append(preview);
  const updatePreview=()=>{const n=$$(editColors,'.hub-size-input:not([hidden]) input[data-size]').reduce((a,x)=>a+(Number(x.value)||0),0);preview.textContent='TOTAL IN THIS PRODUCT: '+n+' items';};
  form.addEventListener('input',updatePreview);updatePreview();
  const save=node('button','btn primary','Save Product & Quantities');save.type='submit';form.append(save);
  form.onsubmit=async e=>{e.preventDefault();if(working)return;
   const name=nameInput.value.trim(),type=category.value;
   const cents=type==='sales'?Math.round(Number(price.value)*100):null;
   if(!name||name.length>140||type==='sales'&&(!price.value||!Number.isSafeInteger(cents)||cents<0)){note('Check the product name and price.');return}
   const rows=[];for(const fset of $$(editColors,'.hub-color'))for(const inp of $$(fset,'.hub-size-input:not([hidden]) input[data-size]')){
    const q=Number(inp.value);if(!Number.isSafeInteger(q)||q<0||q>1000000){note('Quantities must be whole numbers between 0 and 1,000,000.');return}
    rows.push({color:fset.dataset.color,size:inp.dataset.size,quantity:q})
   }
   if(rows.length>200){note('That is '+rows.length+' sizes at once. Save 13 colors or fewer while youth sizes are on.');return}
   working=true;save.disabled=true;
   try{await checked(PA.db.rpc('inventory_save_size_grid',{p_name:name,p_type:type,p_price_cents:cents,p_items:rows}));
    await load(host);note(name+' saved. Size totals updated successfully.');
   }catch(error){note('Could not save: '+error.message);save.disabled=false}finally{working=false}
  };
  wrap.append(form);
  const target=$(host,'.hub-toolbar')||$(host,'.hub-header');target.insertAdjacentElement('afterend',wrap);wrap.scrollIntoView({behavior:'smooth',block:'nearest'});
 }

 // Paste a count: a whole stock count (or a delivery) in one save. Nothing is saved until the
 // preview is clean and the owner presses Save. Sizes that aren't in the paste are left as they are.
 function pasteCount(host){
  if(working)return;
  const SM=window.PersenStockMatch;if(!SM){note('The count reader did not load. Refresh the page.');return}
  const old=$(host,'.hub-editor');if(old)old.remove();
  const wrap=node('section','hub-editor hub-paste');wrap.setAttribute('aria-label','Paste a stock count');
  const heading=node('div','hub-editor-heading');heading.append(node('h3','','Paste a count'));
  const cancel=node('button','btn ghost sm','Cancel');cancel.type='button';cancel.onclick=()=>wrap.remove();heading.append(cancel);wrap.append(heading);
  const help=node('p','hub-paste-help');help.innerHTML='One line per product and color. Either <code>Gildan 64000 Softstyle Tee, Black, M, 12</code> or <code>Eagles Hoodie, Navy, YM 5, S 3, M 4</code>. Commas or tabs both work, so you can paste straight from a spreadsheet. Youth sizes: YXS, YS, YM, YL, YXL.';wrap.append(help);
  const area=node('textarea','textarea hub-paste-text');area.rows=10;area.setAttribute('aria-label','Stock count, one line per product and color');area.placeholder='Gildan 64000 Softstyle Tee, Black, M, 12\nGildan 64000 Softstyle Tee, Black, L, 9\nRocky Point Eagles Hoodie, Navy, YM 5, S 3, M 4';wrap.append(area);
  const opts=node('div','hub-paste-opts');
  const typeLabel=node('label','hub-field');typeLabel.append(node('span','','New products go in'));const type=node('select','select');type.name='paste_type';
  for(const [v,l] of [['blanks','Blanks'],['sales','Sales Products (finished, printed)']]){const o=node('option','',l);o.value=v;type.append(o)}type.value=tab==='sales'?'sales':'blanks';typeLabel.append(type);
  const modeLabel=node('label','hub-field');modeLabel.append(node('span','','These numbers are'));const mode=node('select','select');mode.name='paste_mode';
  for(const [v,l] of [['set','What we counted (replaces what Stock says)'],['add','A delivery that came in (adds to Stock)']]){const o=node('option','',l);o.value=v;mode.append(o)}modeLabel.append(mode);
  opts.append(typeLabel,modeLabel);wrap.append(opts);
  const check=node('button','btn ghost sm','Check it');check.type='button';wrap.append(check);
  const preview=node('div','hub-paste-preview');preview.setAttribute('role','region');preview.setAttribute('aria-label','Count preview');wrap.append(preview);
  const save=node('button','btn primary','Save count');save.type='button';save.disabled=true;wrap.append(save);
  let ready=null;
  const existing=()=>{const m=new Map();for(const r of state.stock)m.set([nameKey(r.product_name),nameKey(r.color),String(r.size||'').toUpperCase()].join('|'),r);return m};
  const known=()=>new Set([...state.catalog.map(c=>nameKey(c.name)),...state.stock.map(r=>nameKey(r.product_name))]);
  const allNames=()=>[...new Set([...state.catalog.map(c=>c.name),...state.stock.map(r=>r.product_name).filter(Boolean)])];
  const run=()=>{
   ready=null;save.disabled=true;preview.replaceChildren();
   const out=SM.parseCount(area.value);
   if(!out.rows.length&&!out.problems.length){preview.append(node('p','hub-empty','Paste or type the count above, then press Check it.'));return}
   if(out.problems.length){const box=node('div','hub-paste-problems');box.append(node('strong','','Fix these lines first. Nothing has been saved.'));const ul=node('ul');for(const p of out.problems.slice(0,30))ul.append(node('li','',p));if(out.problems.length>30)ul.append(node('li','','…and '+(out.problems.length-30)+' more.'));box.append(ul);preview.append(box);return}
   const have=existing(),names=known(),add=mode.value==='add';
   const newProducts=[...new Set(out.rows.filter(r=>!names.has(nameKey(r.product))).map(r=>r.product))];
   const units=out.rows.reduce((n,r)=>n+r.quantity,0);
   preview.append(node('p','hub-paste-sum',out.rows.length+' sizes, '+units+' pieces. '+(newProducts.length?newProducts.length+' new product'+(newProducts.length===1?'':'s')+' ('+(type.value==='sales'?'Sales Products':'Blanks')+').':'No new products.')+(add?' These are added on top of what Stock has.':' Sizes you leave out stay as they are.')));
   for(const m of out.merged.slice(0,10))preview.append(node('p','hub-paste-note',m));
   for(const n of newProducts){const nums=(n.match(/\b\d{3,6}\b/g)||[]);const twin=allNames().find(x=>nums.some(d=>new RegExp('\\b'+d+'\\b').test(x)));if(twin)preview.append(node('p','hub-paste-note','"'+n+'" is new, but Stock already has "'+twin+'". If they are the same, use that exact name so the counts land together.'))}
   const table=node('table','hub-paste-table');const thead=node('thead');const head=node('tr');for(const h of ['Product','Color','Size','Stock now','After save'])head.append(node('th','',h));thead.append(head);table.append(thead);
   const tb=node('tbody');table.append(tb);
   for(const r of out.rows.slice(0,400)){const cur=have.get([nameKey(r.product),nameKey(r.color),r.size].join('|'));const now=cur?Number(cur.quantity)||0:0;const after=add?now+r.quantity:r.quantity;
    const tr=node('tr',after!==now?'changed':'');tr.append(node('td','',r.product+(names.has(nameKey(r.product))?'':' (new)')),node('td','',r.color),node('td','',r.size),node('td','',String(now)),node('td','',String(after)));tb.append(tr)}
   preview.append(table);if(out.rows.length>400)preview.append(node('p','hub-paste-note','Showing the first 400 sizes. All '+out.rows.length+' will be saved.'));
   ready=out.rows;save.disabled=false;
  };
  check.onclick=run;mode.onchange=()=>{if(ready)run()};type.onchange=()=>{if(ready)run()};area.oninput=()=>{ready=null;save.disabled=true};
  save.onclick=async()=>{
   if(working||!ready)return;working=true;save.disabled=true;check.disabled=true;
   try{const res=await checked(PA.db.rpc('inventory_import_count',{p_items:ready.map(r=>({product:r.product,color:r.color,size:r.size,quantity:r.quantity})),p_mode:mode.value,p_type:type.value}));
    const t=type.value;await load(host);
    note('Count saved: '+(res?.added||0)+' new sizes, '+(res?.changed||0)+' changed, '+(res?.unchanged||0)+' already right'+(res?.new_products?', '+res.new_products+' new product'+(res.new_products===1?'':'s'):'')+'.'+(t!==tab?' New products are under '+(t==='sales'?'Sales Products':'Blanks')+'.':''));
   }catch(e){note('Could not save the count: '+(e?.message||e)+'. Nothing was saved.');save.disabled=false}
   finally{working=false;check.disabled=false}
  };
  const target=$(host,'.hub-toolbar')||$(host,'.hub-header');target.insertAdjacentElement('afterend',wrap);wrap.scrollIntoView({behavior:'smooth',block:'nearest'});area.focus();
 }

 // ---------- scan, labels and boxes (stock-boxes.js, barcode.js) ----------
 const boxesOn=()=>Array.isArray(state.boxes);
 const NEEDS_DB='Boxes and barcodes need the new database update switched on first.';
 function scanBar(host){
  const form=node('form','sb-scan');form.setAttribute('role','search');
  const input=node('input','field');input.type='search';input.name='code';input.placeholder='Scan a label or type a code (PA… or BX…)';input.setAttribute('aria-label','Scan a label or type a code');input.autocomplete='off';
  const go=node('button','btn primary sm','Find');go.type='submit';form.append(input,go);host.append(form);
  const out=node('div','sb-result');out.id='sb-result';out.setAttribute('aria-live','polite');host.append(out);
  form.onsubmit=e=>{e.preventDefault();showCode(host,input.value);input.select()};
  if(!scanBar.focused){scanBar.focused=true;setTimeout(()=>{if(!document.querySelector('.hub-editor'))input.focus()},50)}
 }
 function showCode(host,code){
  const out=$(host,'#sb-result');if(!out)return;out.replaceChildren();
  const SB=window.PersenStockBoxes;if(!SB)return;
  if(!boxesOn()){out.append(node('p','hub-empty',NEEDS_DB));return}
  const hit=SB.findCode(code,state.stock,state.boxes);
  if(!String(code||'').trim())return;
  if(!hit){out.append(node('p','hub-empty','No item or box has the code '+String(code).trim().toUpperCase()+'.'));return}
  const card=node('article','sb-hit');out.append(card);
  if(hit.kind==='box'){boxPanel(host,hit.box,card);return}
  const r=hit.row;
  card.innerHTML='<div class="sb-hit-top"><div><span class="hub-eyebrow">ITEM · '+esc(r.barcode)+'</span><h3>'+esc(r.product_name)+'</h3><p>'+esc(r.color)+' · '+esc(String(r.size).toUpperCase())+'</p></div><div class="sb-big"><strong>'+(Number(r.quantity)||0)+'</strong><small>on hand</small></div></div><p>'+(hit.box?'In box <strong>'+esc(hit.box.name)+'</strong> ('+esc(hit.box.code)+')'+(hit.box.location?', '+esc(hit.box.location):'')+'.':'Not in a box yet.')+(r.updated_at?' Counted '+esc(shortDate(r.updated_at))+'.':'')+'</p>';
  const acts=node('div','sb-acts');card.append(acts);
  if(hit.box){const open=node('button','btn ghost sm','Open box');open.type='button';open.onclick=()=>{out.replaceChildren();const c=node('article','sb-hit');out.append(c);boxPanel(host,hit.box,c)};acts.append(open)}
  if(state.boxes.length){const sel=node('select','select');sel.setAttribute('aria-label','Box to put it in');const o0=node('option','','Put it in a box…');o0.value='';sel.append(o0);for(const b of state.boxes){if(b.id===r.box_id)continue;const o=node('option','',b.name+' ('+b.code+')');o.value=b.id;sel.append(o)}
   const move=node('button','btn ghost sm','Move');move.type='button';move.onclick=async()=>{if(!sel.value||working)return;working=true;move.disabled=true;try{await checked(PA.db.rpc('stock_box_set_items',{p_box:sel.value,p_add:[r.id],p_remove:[]}));const b=state.boxes.find(x=>x.id===sel.value);await load(host);note(r.product_name+' '+r.color+' '+r.size+' is now in '+(b?b.name:'the box')+'.');showCode(host,r.barcode)}catch(e){note('Could not move it: '+(e?.message||e));move.disabled=false}finally{working=false}};acts.append(sel,move)}
  const lab=node('button','btn ghost sm','🏷️ Print label');lab.type='button';lab.onclick=()=>labelDialog(host,[r],r.product_name+' '+r.color+' '+r.size);acts.append(lab);
 }
 function labelDialog(host,rows,title){
  const old=$(host,'.hub-editor');if(old)old.remove();
  const wrap=node('section','hub-editor sb-labels');wrap.setAttribute('aria-label','Print labels');
  const heading=node('div','hub-editor-heading');heading.append(node('h3','','Labels: '+title));const cancel=node('button','btn ghost sm','Cancel');cancel.type='button';cancel.onclick=()=>wrap.remove();heading.append(cancel);wrap.append(heading);
  if(!boxesOn()){wrap.append(node('p','hub-empty',NEEDS_DB));const t=$(host,'.hub-toolbar')||$(host,'.hub-header');t.insertAdjacentElement('afterend',wrap);return}
  const list=rows.filter(r=>r.barcode);const pieces=list.reduce((n,r)=>n+(Number(r.quantity)||0),0);
  const opts=node('div','hub-paste-opts');
  const cl=node('label','hub-field');cl.append(node('span','','How many'));const copies=node('select','select');copies.name='label_copies';for(const [v,l] of [['one','One per size ('+list.length+')'],['each','One per piece ('+pieces+')']]){const o=node('option','',l);o.value=v;copies.append(o)}cl.append(copies);
  const sl=node('label','hub-field');sl.append(node('span','','Printing on'));const size=node('select','select');size.name='label_size';for(const [v,l] of [['sheet','Sheet, 30 per page (2⅝ × 1 in)'],['roll','Label printer (2¼ × 1¼ in)']]){const o=node('option','',l);o.value=v;size.append(o)}sl.append(size);
  opts.append(cl,sl);wrap.append(opts);
  const preview=node('div','sb-label-preview');wrap.append(preview);
  const paint=()=>{const r=list[0];if(!r){preview.textContent='Nothing here has a code yet.';return}preview.innerHTML='<div class="sb-label-sample"><div>'+esc(r.product_name)+'</div><strong>'+esc(r.color)+' · '+esc(String(r.size).toUpperCase())+'</strong>'+PersenBarcode.svg(r.barcode,{height:30})+'<code>'+esc(r.barcode)+'</code></div>'};paint();
  const go=node('button','btn primary','Print labels');go.type='button';wrap.append(go);
  go.onclick=()=>{const sheet=window.PersenStockBoxes.labelSheet(list,{copies:copies.value,size:size.value});if(!sheet.count){note('Nothing to print.');return}window.PersenStockBoxes.print(sheet.html);note('Sent '+sheet.count+' label'+(sheet.count===1?'':'s')+' to the printer.'+(sheet.count>=600?' That is the most at once; print the rest after.':''))};
  const t=$(host,'.hub-toolbar')||$(host,'#sb-result')||$(host,'.hub-header');t.insertAdjacentElement('afterend',wrap);wrap.scrollIntoView({behavior:'smooth',block:'nearest'});
 }
 function boxRows(box){return state.stock.filter(r=>r.box_id===box.id).sort(window.PersenStockBoxes.bySize)}
 function showBoxes(host){
  if(!boxesOn()){host.append(node('p','hub-empty',NEEDS_DB));return}
  const intro=node('div','hub-event-intro');intro.innerHTML='<h3>Label a box, scan it, see what\'s inside.</h3><p>Make a box, put sizes in it, and print its label. Scanning the label (or typing its code above) opens it. Each size sits in one box.</p>';host.append(intro);
  const form=node('form','hub-event-new');const name=node('input','field');name.placeholder='Box name (e.g. Black tees S–L)';name.maxLength=80;name.required=true;name.setAttribute('aria-label','Box name');const where=node('input','field');where.placeholder='Where it is (optional, e.g. Shelf A)';where.maxLength=80;where.setAttribute('aria-label','Where the box is');const add=node('button','btn primary sm','+ New Box');add.type='submit';form.append(name,where,add);host.append(form);
  form.onsubmit=async e=>{e.preventDefault();if(working)return;const n=name.value.trim();if(!n){note('Give the box a name.');return}if(state.boxes.some(b=>nameKey(b.name)===nameKey(n))){note('There is already a box called '+n+'.');return}
   working=true;add.disabled=true;try{const b=await checked(PA.db.from('stock_boxes').insert({name:n,location:where.value.trim()}).select('id,code,name,location,note').single());await load(host);note('Box '+(b?.code||'')+' made: '+n+'. Open it to put stock in.');}catch(err){note('Could not make the box: '+(err?.message||err));add.disabled=false}finally{working=false}};
  const loose=state.stock.filter(r=>Number(r.quantity)>0&&!r.box_id).length;
  if(loose)host.append(node('p','hub-paste-note',loose+' size'+(loose===1?' is':'s are')+' not in a box yet.'));
  const list=node('div','hub-cards');host.append(list);
  if(!state.boxes.length){list.append(node('p','hub-empty','No boxes yet. Make one above.'));return}
  for(const b of state.boxes){
   const rows=boxRows(b),pieces=rows.reduce((n,r)=>n+(Number(r.quantity)||0),0);
   const card=node('article','hub-product sb-box');card.dataset.box=b.code;
   const top=node('div','hub-product-top');const info=node('div');info.append(node('span','hub-eyebrow',b.code),node('h3','',b.name),node('p','',pieces+' pieces · '+rows.length+' sizes'+(b.location?' · '+b.location:'')));
   const acts=node('div','hub-card-acts');
   const open=node('button','hub-pencil','Open');open.type='button';open.setAttribute('aria-label','Open box '+b.name);open.onclick=()=>{const out=$(host,'#sb-result');out.replaceChildren();const c=node('article','sb-hit');out.append(c);boxPanel(host,b,c);out.scrollIntoView({behavior:'smooth',block:'nearest'})};
   const lab=node('button','hub-pencil','🏷️ Label');lab.type='button';lab.setAttribute('aria-label','Print the label for box '+b.name);lab.onclick=()=>{window.PersenStockBoxes.print(window.PersenStockBoxes.boxLabel([b],state.stock));note('Box label for '+b.name+' sent to the printer.')};
   acts.append(lab,open);top.append(info,acts);card.append(top);
   const pills=node('div','hub-size-pills');for(const r of rows.slice(0,8))pills.append(node('span','hub-size-chip',r.color+' '+r.size+'  '+r.quantity));if(rows.length>8)pills.append(node('span','hub-size-chip','+'+(rows.length-8)+' more'));if(!rows.length)pills.append(node('span','hub-size-chip','Empty'));card.append(pills);list.append(card);
  }
  if(state.boxes.length>1){const all=node('button','btn ghost sm','🏷️ Print all box labels');all.type='button';all.onclick=()=>{window.PersenStockBoxes.print(window.PersenStockBoxes.boxLabel(state.boxes,state.stock));note(state.boxes.length+' box labels sent to the printer.')};host.append(all)}
 }
 // One box: what's in it, take things out, put things in, rename, print, delete.
 function boxPanel(host,box,card){
  const rows=boxRows(box),pieces=rows.reduce((n,r)=>n+(Number(r.quantity)||0),0);
  card.replaceChildren();card.classList.add('sb-boxpanel');
  const top=node('div','sb-hit-top');top.innerHTML='<div><span class="hub-eyebrow">BOX · '+esc(box.code)+'</span><h3>'+esc(box.name)+'</h3><p>'+(box.location?esc(box.location):'No place set')+'</p></div><div class="sb-big"><strong>'+pieces+'</strong><small>pieces · '+rows.length+' sizes</small></div>';card.append(top);
  const table=node('table','hub-paste-table');const thead=node('thead');const hr=node('tr');for(const h of ['','Product','Color','Size','On hand','Code'])hr.append(node('th','',h));thead.append(hr);table.append(thead);const tb=node('tbody');table.append(tb);
  for(const r of rows){const tr=node('tr');const td=node('td');const cb=node('input');cb.type='checkbox';cb.value=r.id;cb.name='take_out';cb.setAttribute('aria-label','Take '+r.product_name+' '+r.color+' '+r.size+' out of the box');td.append(cb);tr.append(td,node('td','',r.product_name),node('td','',r.color),node('td','',r.size),node('td','',String(r.quantity)),node('td','',r.barcode||''));tb.append(tr)}
  if(rows.length)card.append(table);else card.append(node('p','hub-empty','This box is empty.'));
  const addWrap=node('details','sb-add');const sum=node('summary','','Put stock in this box');addWrap.append(sum);
  const find=node('input','field');find.type='search';find.placeholder='Find a product, color or size';find.setAttribute('aria-label','Find stock to put in the box');addWrap.append(find);
  const pick=node('div','sb-pick');addWrap.append(pick);
  const others=state.stock.filter(r=>r.box_id!==box.id&&String(r.product_name||'').trim()).sort(window.PersenStockBoxes.bySize);
  const paint=()=>{pick.replaceChildren();const q=find.value.trim().toLowerCase();const shown=others.filter(r=>!q||[r.product_name,r.color,r.size,r.barcode].join(' ').toLowerCase().includes(q)).slice(0,60);
   for(const r of shown){const l=node('label','hub-event-pick');const cb=node('input');cb.type='checkbox';cb.name='put_in';cb.value=r.id;const inBox=state.boxes.find(b=>b.id===r.box_id);const t=node('span');t.append(node('strong','',r.product_name+' · '+r.color+' · '+r.size),node('small','',(Number(r.quantity)||0)+' on hand'+(inBox?' · now in '+inBox.name:'')));l.append(cb,t);pick.append(l)}
   if(!shown.length)pick.append(node('p','hub-empty',others.length?'Nothing matches.':'Everything is already in this box.'))};
  find.oninput=paint;paint();card.append(addWrap);
  const acts=node('div','sb-acts');card.append(acts);
  const save=node('button','btn primary sm','Save box');save.type='button';
  save.onclick=async()=>{if(working)return;const add=$$(card,'input[name="put_in"]:checked').map(x=>x.value),remove=$$(card,'input[name="take_out"]:checked').map(x=>x.value);if(!add.length&&!remove.length){note('Tick what goes in or comes out first.');return}
   working=true;save.disabled=true;try{const res=await checked(PA.db.rpc('stock_box_set_items',{p_box:box.id,p_add:add,p_remove:remove}));await load(host);note(box.name+': '+(res?.put_in??add.length)+' put in, '+(res?.taken_out??remove.length)+' taken out.');const fresh=state.boxes.find(b=>b.id===box.id);const out=$(host,'#sb-result');if(fresh&&out){out.replaceChildren();const c=node('article','sb-hit');out.append(c);boxPanel(host,fresh,c)}}catch(e){note('Could not save the box: '+(e?.message||e));save.disabled=false}finally{working=false}};
  const lab=node('button','btn ghost sm','🏷️ Box label');lab.type='button';lab.onclick=()=>{window.PersenStockBoxes.print(window.PersenStockBoxes.boxLabel([box],state.stock));note('Box label for '+box.name+' sent to the printer.')};
  const itemLabs=node('button','btn ghost sm','🏷️ Labels for what\'s inside');itemLabs.type='button';itemLabs.disabled=!rows.length;itemLabs.onclick=()=>labelDialog(host,rows,box.name);
  const rename=node('button','btn ghost sm','Rename or move');rename.type='button';rename.onclick=async()=>{const n=prompt('Box name',box.name);if(n===null)return;const w=prompt('Where it is',box.location||'');if(w===null)return;if(!n.trim()){note('A box needs a name.');return}try{await checked(PA.db.from('stock_boxes').update({name:n.trim().slice(0,80),location:w.trim().slice(0,80),updated_at:new Date().toISOString()}).eq('id',box.id));await load(host);note('Box '+box.code+' saved.')}catch(e){note('Could not save: '+(e?.message||e))}};
  const del=node('button','btn ghost sm','Delete box');del.type='button';del.onclick=async()=>{if(!confirm('Delete box '+box.name+' ('+box.code+')? Its '+rows.length+' sizes stay in Stock, just not in a box. Its printed label will stop working.'))return;try{await checked(PA.db.from('stock_boxes').delete().eq('id',box.id));await load(host);note('Box '+box.name+' deleted. Its stock is still in Stock.')}catch(e){note('Could not delete: '+(e?.message||e))}};
  acts.append(save,lab,itemLabs,rename,del);
 }
 async function showEvents(host){
  const summary=node('div','hub-event-intro');summary.innerHTML='<h3>Pick what you are selling today.</h3><p>Choose your event, check the sales products you want on the cashier quick tiles, and save. You do not need to create duplicates or move inventory.</p>';host.append(summary);
  const eventForm=node('form','hub-event-new');const name=node('input','field');name.placeholder='New event name (e.g. Rocky Point Holiday Boutique)';name.maxLength=100;name.required=true;const date=node('input','field');date.type='date';date.setAttribute('aria-label','Event date');const add=node('button','btn primary sm','+ Add Event');add.type='submit';eventForm.append(name,date,add);host.append(eventForm);
  eventForm.onsubmit=async e=>{e.preventDefault();if(working)return;working=true;add.disabled=true;try{
    const res=await checked(PA.db.from('inventory_event_profiles').insert({name:name.value.trim(),event_date:date.value||null}).select('id').single());
    await checked(PA.db.rpc('inventory_activate_event',{p_event:res.id}));await load(host);note('Event added and selected. Choose the products below.');
  }catch(err){note('Could not create event: '+err.message);add.disabled=false}finally{working=false}};
  const eventSelect=node('select','select hub-event-select');eventSelect.setAttribute('aria-label','Choose event');
  if(!state.events.length){host.append(node('p','hub-empty','Create an event above to choose its products.'));return}
  for(const ev of state.events){const opt=node('option','',ev.name+(ev.active?' · ACTIVE':''));opt.value=ev.id;eventSelect.append(opt)}
  eventSelect.value=state.events.find(x=>x.active)?.id||state.events[0].id;
  const eventBar=node('div','hub-event-bar');eventBar.append(eventSelect);
  const activate=node('button','btn ghost sm','Set as Active Event');activate.type='button';
  activate.onclick=async()=>{activate.disabled=true;try{await checked(PA.db.rpc('inventory_activate_event',{p_event:eventSelect.value}));await load(host);note('Active POS event selected.');}catch(err){note(err.message);activate.disabled=false}};
  eventBar.append(activate);host.append(eventBar);
  const pick=node('div','hub-event-products');host.append(pick);
  const save=node('button','btn primary','Save POS Quick Tiles');save.type='button';host.append(save);
  const show=()=>{
    pick.replaceChildren();const ev=eventSelect.value,selected=state.tiles.filter(x=>x.event_id===ev).sort((a,b)=>a.sort_order-b.sort_order).map(x=>x.product_name);
    const products=groups().filter(x=>x.meta.inventory_type==='sales');
    if(!products.length){pick.append(node('p','hub-empty','Add at least one Sales Product with a price first.'));save.disabled=true;return}
    save.disabled=false;
    const sortProducts=[...products].sort((a,b)=>Number(selected.includes(b.name))-Number(selected.includes(a.name))||a.name.localeCompare(b.name));
    for(const p of sortProducts){
      const label=node('label','hub-event-pick');const input=node('input');input.type='checkbox';input.value=p.name;input.name='event_product';input.checked=selected.includes(p.name);input.disabled=!(p.meta.is_active!==false&&Number(p.meta.price_cents)>0);
      const info=node('span');info.append(node('strong','',p.name));
      info.append(node('small','',sum(p.rows)+' available · '+(p.meta.price_cents!=null?dollars(p.meta.price_cents):'No price set')));
      label.append(input,info);pick.append(label);
    }
  };
  eventSelect.onchange=show;show();
  save.onclick=async()=>{if(working)return;const names=$$(pick,'input:checked').map(x=>x.value);if(!names.length){note('Select at least one product for the event.');return}if(names.length>12){note('Choose at most 12 quick-tile products.');return}
   working=true;save.disabled=true;try{await checked(PA.db.rpc('inventory_save_event_tiles',{p_event:eventSelect.value,p_names:names}));await load(host);note(names.length+' event quick tiles saved. Reload the POS register to see changes when it shares this database.');}catch(e){note('Could not save event products: '+e.message);save.disabled=false}finally{working=false}
  };
 }
 function mount(){const host=document.getElementById('inventory-hub-root');if(!host||host.dataset.hubStarted)return;host.dataset.hubStarted='true';load(host).catch(e=>{host.textContent='Inventory could not load: '+e.message})}
 function start(){new MutationObserver(mount).observe(document.getElementById('owner-app')||document.body,{childList:true,subtree:true});mount()}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
