'use strict';
// Persen Tools (dashboard plug-ins): shipping estimates, custom-order pricing,
// payment requests and the booth sign-up kit. Pure logic, no network.
// Settings (rates, costs, payment handles) are edited on the Tools page and
// saved in this browser; the defaults below are the starting point.
(function(root){
 // USPS retail prices, Notice 123 effective Oct 4, 2026 (time-limited prices in
 // effect until Jan 17, 2027). Online labels (Click-N-Ship, Pirate Ship) are cheaper.
 const USPS_AS_OF='Oct 4, 2026';
 const GROUND_RETAIL={ // [max lbs, zone1..zone9]
  rows:[[0.5,8.40,8.55,8.65,8.80,9.35,9.50,9.70,10.20,10.20],[1,10.05,10.45,10.70,11.10,11.70,12.10,12.70,13.65,13.65],[2,11.30,12.00,12.70,13.50,14.85,15.85,17.20,19.80,19.80],[3,11.80,12.50,13.15,14.20,15.70,17.20,19.70,23.15,23.15],[4,13.05,13.55,14.45,15.65,17.80,19.70,22.30,25.65,25.65],[5,13.75,14.35,15.35,16.60,18.85,21.00,23.80,27.45,27.45]]};
 const PRIORITY_RETAIL={rows:[[1,11.50,12.00,12.15,12.40,14.05,15.50,16.60,17.95,35.25],[2,12.45,13.15,13.95,14.85,17.85,19.15,20.45,22.55,43.40],[3,12.95,13.80,14.50,15.65,19.05,21.95,24.85,28.10,54.45],[5,15.10,15.75,16.85,18.30,24.20,29.10,34.80,39.00,75.10]]};
 const FLAT_RATE=[['Priority Mail Flat Rate Envelope',13.90,'12½ × 9½ in, fits 1–2 folded tees'],['Priority Mail Padded Flat Rate Envelope',15.00,'12½ × 9½ in, a hoodie or 2–3 tees'],['Priority Mail Small Flat Rate Box',14.65,'8⅝ × 5⅜ × 1⅝ in, hats, beanies, small items'],['Priority Mail Medium Flat Rate Box',25.80,'11 × 8½ × 5½ in, several hoodies'],['Priority Mail Large Flat Rate Box',36.10,'12 × 12 × 5½ in, bulk team orders']];
 // Long Island origin: rough USPS zones by destination region. Exact zone: USPS zone chart.
 const REGIONS=[['li','Long Island / NYC',1],['ny','Rest of NY, NJ, CT',2],['ne','Northeast (PA, MA, RI, VT, NH, ME)',3],['ma','Mid-Atlantic (MD, DE, DC, VA)',4],['mw','Southeast & Midwest',5],['c','Central (TX, plains, mountain)',6],['w','West (AZ, NV, UT, ID)',7],['wc','West Coast',8],['far','Alaska, Hawaii, territories',9]];
 // Approximate shipping weights in ounces. Weigh a real package to be exact.
 const GARMENTS=[['tee','T-shirt',6],['ls','Long-sleeve tee',8],['crew','Crewneck sweatshirt',16],['hoodie','Hoodie',20],['zip','Zip hoodie',22],['jersey','Jersey',7],['hat','Hat',4],['beanie','Beanie',3],['other','Other item',8]];
 const DEFAULTS=Object.freeze({
  packagingOz:2,handling:0,localDelivery:5,freeShipOver:100,
  venmo:'persenapparel',appleCash:'(631) 644-0633',checksPayableTo:'Persen Apparel',
  blank:{tee:4.5,ls:7,crew:11,hoodie:15,zip:19,jersey:12,hat:9,beanie:6,other:8},
  print:{dtf:4.5,vinyl:3,embroidery:8,screen:2.25},
  laborPerPiece:2,margin:45,setupFee:0,depositDefault:50,paper:80,
  breaks:[[1,0],[12,5],[24,10],[48,15],[100,20]],
  signupUrl:'',
 });
 const r2=n=>Math.round(n*100)/100;
 function lookup(table,lbs,zone){const z=Math.min(9,Math.max(1,zone|0));for(const row of table.rows)if(lbs<=row[0])return row[z];return null}
 // items: [{type, qty}] → weight and options, cheapest first.
 function shipping(items,{region='li',settings=DEFAULTS,subtotal=0}={}){
  const zone=(REGIONS.find(r=>r[0]===region)||REGIONS[0])[2];
  const pieces=(items||[]).reduce((n,i)=>n+Math.max(0,i.qty|0),0);
  const oz=(items||[]).reduce((n,i)=>{const g=GARMENTS.find(x=>x[0]===i.type)||GARMENTS[GARMENTS.length-1];return n+g[2]*Math.max(0,i.qty|0)},0)+(pieces?Number(settings.packagingOz)||0:0);
  const lbs=r2(oz/16),h=Number(settings.handling)||0,out=[];
  if(pieces){
   const ga=lookup(GROUND_RETAIL,lbs,zone);if(ga!=null)out.push({key:'ga',name:'USPS Ground Advantage',days:'2–5 business days',price:r2(ga+h),note:'Retail price, zone '+zone});
   const pm=lookup(PRIORITY_RETAIL,lbs,zone);if(pm!=null)out.push({key:'pm',name:'USPS Priority Mail',days:'1–3 business days',price:r2(pm+h),note:'Retail price, zone '+zone});
   const fits=lbs<=1.25?[0,1]:lbs<=4?[1,3]:[3,4];
   for(const i of fits){const f=FLAT_RATE[i];out.push({key:'fr'+i,name:f[0],days:'1–3 business days',price:r2(f[1]+h),note:'Any weight, '+f[2]})}
   if(lbs>5&&!out.some(o=>o.key==='ga'))out.push({key:'heavy',name:'Over 5 lb: weigh and price at usps.com',days:'',price:null,note:'Or split into two packages'});
  }
  out.push({key:'pickup',name:'Local pickup',days:'When ready',price:0,note:'No shipping charge'});
  if(region==='li')out.push({key:'local',name:'Local delivery (Long Island)',days:'You deliver',price:r2(Number(settings.localDelivery)||0),note:'Your local delivery fee'});
  const free=Number(settings.freeShipOver)||0;
  if(free&&subtotal>free){const ga=out.find(o=>o.key==='ga');if(ga)ga.free=true}
  const priced=out.filter(o=>o.price!=null&&o.key!=='pickup'&&o.key!=='local');
  const cheapest=priced.sort((a,b)=>a.price-b.price)[0]||null;
  return {zone,pieces,oz,lbs,options:out.sort((a,b)=>(a.price??1e9)-(b.price??1e9)),cheapest,freeShipping:!!(free&&subtotal>free),asOf:USPS_AS_OF};
 }
 // Custom order price per piece and total. methods: {dtf:2} = 2 DTF locations per piece.
 function price({type='tee',qty=1,methods={dtf:1},blankCost,settings=DEFAULTS}={}){
  const q=Math.max(1,qty|0);
  const blank=blankCost!=null&&blankCost!==''?Number(blankCost):Number(settings.blank[type]??settings.blank.other);
  const deco=Object.entries(methods||{}).reduce((n,[m,count])=>n+(Number(settings.print[m])||0)*Math.max(0,count|0),0);
  const cost=r2(blank+deco+(Number(settings.laborPerPiece)||0)+(Number(settings.setupFee)||0)/q);
  const margin=Math.min(90,Math.max(0,Number(settings.margin)||0))/100;
  const list=cost/(1-margin);
  const brk=(settings.breaks||[]).filter(b=>q>=b[0]).sort((a,b)=>b[0]-a[0])[0]||[1,0];
  const each=Math.ceil(list*(1-brk[1]/100)*4)/4; // round up to the next quarter
  const total=r2(each*q),profit=r2(total-cost*q);
  return {qty:q,blank:r2(blank),decoration:r2(deco),costEach:cost,priceEach:r2(each),discountPct:brk[1],total,profit,marginPct:total?Math.round(100*profit/total):0,
   tiers:(settings.breaks||[]).map(b=>({min:b[0],each:Math.ceil(list*(1-b[1]/100)*4)/4}))};
 }
 // Payment request text for an invoice. perk: optional Rewards line.
 function paymentRequest({name='',number='',due=0,dueDate='',perk='',link='',dep=null,settings=DEFAULTS}={}){
  const first=String(name||'').trim().split(/\s+/)[0]||'there';
  const askDeposit=dep&&!dep.met;const amt='$'+Number(askDeposit?dep.due:due||0).toFixed(2);
  const ways=[settings.venmo&&('Venmo: @'+String(settings.venmo).replace(/^@/,'')+' (venmo.com/u/'+String(settings.venmo).replace(/^@/,'')+')'),settings.appleCash&&('Apple Cash: '+settings.appleCash),'Cash at pickup',settings.checksPayableTo&&('Check payable to '+settings.checksPayableTo)].filter(Boolean);
  const subject=(askDeposit?'Deposit for order ':'Payment for invoice ')+number+' — '+amt;
  const body=['Hi '+first+',','',askDeposit?`Your Persen Apparel order ${number} needs a ${dep.pct}% deposit of ${amt} before production starts. The remaining $${Number(due-dep.due).toFixed(2)} is due at pickup.`:`Your Persen Apparel invoice ${number} has ${amt} due${dueDate?' by '+dueDate:''}.`,perk?'\n'+perk:'',link?'\nView your order and pay here: '+link:'','','You can pay any of these ways:',...ways.map(w=>'• '+w),'',`Please put "${number}" in the payment note so I can match it.`,'','Thank you!','Luke · Persen Apparel'].filter((x,i,a)=>!(x===''&&a[i-1]==='')).join('\n');
  const text=`Hi ${first}, Persen Apparel ${askDeposit?'order '+number+': '+dep.pct+'% deposit of '+amt+' to start production.':'invoice '+number+': '+amt+' due'+(dueDate?' by '+dueDate:'')+'.'} Pay by Venmo @${String(settings.venmo||'').replace(/^@/,'')}, Apple Cash ${settings.appleCash||''}, cash or check. Note "${number}" with your payment.${link?' Order & pay: '+link:''} Thank you!`;
  return {subject,body,text,ways,amount:amt};
 }

 /* ---- Production board ---- */
 // Columns group the dashboard's existing order statuses; moving a card sets the
 // first status of the next/previous column (only values the dashboard already uses).
 const BOARD=[['received','Received',['Received']],['art','Artwork & proof',['Artwork review','Awaiting proof']],['approved','Approved',['Approved']],['production','In production',['In production']],['ready','Ready / shipped',['Ready for pickup','Shipped']],['done','Done',['Completed']]];
 const dayDiff=(a,b)=>Math.round((new Date(b+'T12:00:00')-new Date(a+'T12:00:00'))/86400000);
 const ymdLocal=(d=new Date())=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 function board(manual,web,today=ymdLocal()){
  const cards=[];
  for(const o of manual||[])cards.push({id:o.id,source:'manual',title:o.title||'Order',customer:o.customer_name||'',qty:o.quantity||null,status:o.status||'Received',due:o.due_date||''});
  for(const o of web||[])cards.push({id:o.id,source:'web',title:o.title||'Web order',customer:o.customer_name||'',qty:o.item_quantity||null,status:o.status||'Received',due:o.due_date||''});
  const cols=BOARD.map(([key,label,statuses])=>({key,label,statuses,cards:[]}));
  for(const c of cards){
   if(c.status==='Cancelled')continue;
   const col=cols.find(x=>x.statuses.includes(c.status))||cols[0];
   if(/^\d{4}-\d{2}-\d{2}$/.test(c.due)){const d=dayDiff(today,c.due);c.dueIn=d;c.late=d<0&&col.key!=='done';c.rush=d>=0&&d<=3&&!['ready','done'].includes(col.key)}
   col.cards.push(c);
  }
  for(const col of cols)col.cards.sort((a,b)=>(a.due||'9999').localeCompare(b.due||'9999'));
  return cols;
 }
 function moveStatus(status,dir){const i=BOARD.findIndex(b=>b[2].includes(status));const j=Math.min(BOARD.length-1,Math.max(0,(i<0?0:i)+dir));return BOARD[j][2][0]}

 /* ---- Blank order builder ---- */
 const SIZE_ORDER=['YXS','YS','YM','YL','YXL','XS','S','M','L','XL','2XL','3XL','4XL','5XL','OSFA'];
 const SERVICE=/\b(shipping|setup|set-up|fee|design|digitiz|rush|delivery|discount|deposit|artwork|labor)\b/i;
 function blanks(invoices){
  const map=new Map();let skipped=0;
  for(const inv of invoices||[]){
   for(const li of Array.isArray(inv.line_items)?inv.line_items:[]){
    const name=String(li.name||li.item_name||li.description||'').trim(),qty=Math.max(0,Number(li.quantity||li.qty||0)|0);
    if(!name||!qty)continue;
    if(!li.size&&SERVICE.test(name)){skipped++;continue}
    const style=name,color=String(li.description||'').trim(),size=String(li.size||'').trim()||'—';
    const key=style.toLowerCase()+'|'+color.toLowerCase();
    if(!map.has(key))map.set(key,{style,color,sizes:{},total:0,invoices:new Set()});
    const row=map.get(key);row.sizes[size]=(row.sizes[size]||0)+qty;row.total+=qty;row.invoices.add(inv.invoice_number||inv.id);
   }
  }
  const rows=[...map.values()].map(r=>({...r,invoices:[...r.invoices]})).sort((a,b)=>b.total-a.total||a.style.localeCompare(b.style));
  const sizes=[...new Set(rows.flatMap(r=>Object.keys(r.sizes)))].sort((a,b)=>{const x=SIZE_ORDER.indexOf(a),y=SIZE_ORDER.indexOf(b);return (x<0?99:x)-(y<0?99:y)||a.localeCompare(b)});
  return {rows,sizes,total:rows.reduce((n,r)=>n+r.total,0),skipped};
 }
 function blanksText(res){return res.rows.map(r=>`${r.style}${r.color?' — '+r.color:''}: `+res.sizes.filter(z=>r.sizes[z]).map(z=>z+' ×'+r.sizes[z]).join(', ')+` (total ${r.total})`).join('\n')}

 /* ---- Event profit planner ---- */
 const SIZE_CURVE=[['XS',3],['S',12],['M',27],['L',28],['XL',18],['2XL',9],['3XL',3]];
 const PACKING=['Every size of each product, counted','Cash box + $100 float in small bills','iPad + 2 stands + chargers','Surge protector / extension cord','Receipt printer paper','Venmo & Apple Cash sign','Price signs','Table + tablecloth','Banner + display (tree, racks, hangers)','Bags for customers','Persen Rewards sign-up sign','Tape, scissors, pens, Sharpie','Water + snacks'];
 function eventPlan(e){
  const fee=Number(e.boothFee)||0,other=Number(e.otherCosts)||0,fixed=fee+other;
  const products=(e.products||[]).map(p=>({...p,price:Number(p.price)||0,cost:Number(p.cost)||0,expected:Math.max(0,Number(p.expected)|0)}));
  const units=products.reduce((n,p)=>n+p.expected,0);
  const revenue=products.reduce((n,p)=>n+p.price*p.expected,0),cogs=products.reduce((n,p)=>n+p.cost*p.expected,0);
  const avgMarginPer=units?(revenue-cogs)/units:0;
  const breakEvenPieces=avgMarginPer>0?Math.ceil(fixed/avgMarginPer):null;
  const curveTotal=SIZE_CURVE.reduce((n,c)=>n+c[1],0);
  const bring=products.map(p=>{const target=Math.ceil(p.expected*1.3);const by={};let sum=0;for(const [z,pct] of SIZE_CURVE){const n=Math.round(target*pct/curveTotal);by[z]=n;sum+=n}if(sum<target)by.M=(by.M||0)+(target-sum);return {name:p.name,target,by}});
  const sold=Math.max(0,Number(e.soldPieces)|0),actualRev=Number(e.actualRevenue)||0;
  const avgCost=units?cogs/units:(products[0]?.cost||0);
  const actual=e.actualRevenue!==''&&e.actualRevenue!=null?{revenue:r2(actualRev),cogs:r2(sold*avgCost),profit:r2(actualRev-sold*avgCost-fixed)}:null;
  return {fixed:r2(fixed),units,revenue:r2(revenue),cogs:r2(cogs),profit:r2(revenue-cogs-fixed),breakEvenPieces,bring,actual};
 }

 /* ---- Deposits ----
  * Stored as one plain line in the invoice's public notes, so it prints on the
  * invoice and shows on the checkout page without a database change:
  * "Deposit: 50% ($240.00) due before production starts." */
 const DEPOSIT_LINE=/^Deposit: (\d{1,3})% \(\$[\d,]+\.\d{2}\) due before production starts\.\s*$/m;
 function depositPct(notes){const m=DEPOSIT_LINE.exec(String(notes||''));const n=m?Number(m[1]):0;return n>0&&n<=100?n:0}
 function withDeposit(notes,pct,total){
  const rest=String(notes||'').replace(DEPOSIT_LINE,'').replace(/^\s*\n/,'').trim();
  const p=Math.round(Number(pct)||0);
  if(p<=0||p>100)return rest;
  const amt='$'+(Math.round(Number(total||0)*p)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  return (`Deposit: ${p}% (${amt}) due before production starts.`+(rest?'\n'+rest:'')).slice(0,1500);
 }
 function deposit(inv,paid){
  const pct=depositPct(inv?.public_notes);if(!pct||inv?.document_type==='Estimate')return null;
  const total=Number(inv.total||0),amount=r2(total*pct/100),p=Number(paid||0);
  return {pct,amount,paid:r2(Math.min(p,amount)),due:r2(Math.max(0,amount-p)),met:p+0.005>=amount,balanceAfter:r2(Math.max(0,total-Math.max(p,amount)))};
 }
 const api=Object.freeze({depositPct,withDeposit,deposit,BOARD,board,moveStatus,blanks,blanksText,SIZE_CURVE,PACKING,eventPlan,USPS_AS_OF,GROUND_RETAIL,PRIORITY_RETAIL,FLAT_RATE,REGIONS,GARMENTS,DEFAULTS,shipping,price,paymentRequest});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenTools=api;
})(typeof window!=='undefined'?window:null);
