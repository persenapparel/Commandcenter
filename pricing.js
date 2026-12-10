'use strict';
// Persen pricing engine: garment costs + DTF gang-sheet costs (Ninja Transfers)
// or an overseas (India) supplier, then a fair price per quantity tier.
// Pure functions only; the page is pricing-ui.js. All money in dollars.
(function(root){
 const r2=n=>Math.round(n*100)/100;
 const QTYS=[1,6,12,24,48,100,250,500];
 // Starting numbers only. The owner types in their own costs on the Pricing page.
 const DEFAULTS=Object.freeze({
  version:1,
  garments:[
   {id:'tee',name:'T-shirt',type:'tee',cost:4.5,cost2x:6,cost3x:7.5,india:0},
   {id:'ls',name:'Long-sleeve tee',type:'ls',cost:7,cost2x:8.5,cost3x:10,india:0},
   {id:'crew',name:'Crewneck sweatshirt',type:'crew',cost:11,cost2x:13,cost3x:15,india:0},
   {id:'hoodie',name:'Hoodie',type:'hoodie',cost:15,cost2x:17.5,cost3x:20,india:0},
   {id:'zip',name:'Zip hoodie',type:'zip',cost:19,cost2x:21.5,cost3x:24,india:0},
  ],
  // Print sizes to pick from. spot = where on the shirt (front, back or sleeve). Any other size can be typed in on the quote.
  placements:[
   {id:'front',spot:'front',name:'Left chest',w:4.5,h:4.5},
   {id:'front-full',spot:'front',name:'Full front',w:10,h:10},
   {id:'front-big',spot:'front',name:'Oversized front',w:12,h:14},
   {id:'back',spot:'back',name:'Full back',w:10,h:10},
   {id:'back-big',spot:'back',name:'Oversized back',w:12,h:16},
   {id:'back-neck',spot:'back',name:'Back neck',w:3,h:3},
   {id:'sleeve',spot:'sleeve',name:'Sleeve',w:3,h:3},
   {id:'sleeve-long',spot:'sleeve',name:'Down the sleeve',w:3,h:12},
  ],
  ninja:{width:22,gap:0.5,shipping:8,usualFt:5,sheets:[{ft:2,rate:0.034},{ft:5,rate:0.033},{ft:7,rate:0.029},{ft:10,rate:0.026},{ft:15,rate:0.023},{ft:20,rate:0.022}]},
  inhouse:{labor:1.5,supplies:0.25},
  india:{minQty:100,extraPlacement:0,shippingEach:0,dutyPct:0,orderFee:0,leadDays:0},
  tiers:[{min:1,margin:55},{min:6,margin:50},{min:12,margin:46},{min:24,margin:42},{min:48,margin:38},{min:100,margin:35},{min:250,margin:32},{min:500,margin:30}],
  minProfit:6,roundTo:0.5,up2x:2,up3x:4,
 });
 const clone=x=>JSON.parse(JSON.stringify(x));
 const num=(v,d=0)=>{const n=Number(v);return Number.isFinite(n)?n:d};
 const size=(v,d)=>Math.min(30,Math.max(0.5,num(v,d)));
 // Fill in anything missing so older saved settings keep working.
 function normalize(s){
  const d=clone(DEFAULTS),o=s&&typeof s==='object'?s:{};
  const out={...d,...o,ninja:{...d.ninja,...(o.ninja||{})},inhouse:{...d.inhouse,...(o.inhouse||{})},india:{...d.india,...(o.india||{})}};
  out.garments=(Array.isArray(o.garments)&&o.garments.length?o.garments:d.garments).map(g=>({id:String(g.id||'g'+Math.random().toString(36).slice(2,8)),name:String(g.name||'Garment').slice(0,80),type:String(g.type||'other'),cost:num(g.cost),cost2x:num(g.cost2x,num(g.cost)),cost3x:num(g.cost3x,num(g.cost2x,num(g.cost))),india:num(g.india),blank:String(g.blank||'').slice(0,200),my:g.my&&typeof g.my==='object'?g.my:{}}));
  // Saved sizes are kept as the owner left them; any new starting size they don't have yet is added.
  const saved=Array.isArray(o.placements)&&o.placements.length?o.placements:[];
  const list=[...saved,...d.placements.filter(x=>!saved.some(y=>String(y.id)===x.id))];
  out.placements=list.map(p=>({id:String(p.id),spot:['front','back','sleeve'].includes(p.spot)?p.spot:(d.placements.find(x=>x.id===String(p.id))?.spot||(/back/i.test(p.id)?'back':/sleeve/i.test(p.id)?'sleeve':'front')),name:String(p.name||p.id).slice(0,60),w:size(p.w,4),h:size(p.h,4)}));
  out.ninja.sheets=(Array.isArray(out.ninja.sheets)?out.ninja.sheets:d.ninja.sheets).map(x=>({ft:Math.max(1,num(x.ft,1)),rate:Math.max(0,num(x.rate))})).filter(x=>x.rate>0).sort((a,b)=>a.ft-b.ft);
  if(!out.ninja.sheets.length)out.ninja.sheets=d.ninja.sheets;
  out.tiers=(Array.isArray(out.tiers)&&out.tiers.length?out.tiers:d.tiers).map(t=>({min:Math.max(1,num(t.min,1)|0),margin:Math.min(85,Math.max(0,num(t.margin)))})).sort((a,b)=>a.min-b.min);
  if(out.tiers[0].min!==1)out.tiers.unshift({min:1,margin:out.tiers[0].margin});
  return out;
 }
 // How many inches of a 22" gang sheet the transfers need.
 function sheetLength(designs,{width=22,gap=0.5}={}){
  let len=0;const fits=[];
  for(const d of designs){
   const count=Math.max(0,d.count|0);if(!count)continue;
   // Try both orientations; use whichever packs shorter.
   const opt=[[d.w,d.h],[d.h,d.w]].map(([w,h])=>{const across=Math.floor((width+gap)/(w+gap));return across<1?null:{across,rows:Math.ceil(count/across),h,inches:Math.ceil(count/across)*(h+gap)}}).filter(Boolean).sort((a,b)=>a.inches-b.inches)[0];
   if(!opt)return {inches:Infinity,fits:[{...d,across:0}]};
   len+=opt.inches;fits.push({...d,across:opt.across,rows:opt.rows});
  }
  return {inches:r2(len),fits};
 }
 // Cheapest set of Ninja sheets that covers the length (sheets can be repeated).
 function cheapestSheets(inches,ninja){
  if(!(inches>0))return {cost:0,sheets:[],feet:0};
  if(!Number.isFinite(inches))return null;
  const sq=ninja.width*12,price=s=>r2(s.ft*sq*s.rate),need=Math.ceil(inches/12);
  const max=need+Math.max(...ninja.sheets.map(s=>s.ft));
  const best=Array(max+1).fill(null);best[0]={cost:0,pick:[]};
  for(let f=1;f<=max;f++)for(const s of ninja.sheets){if(s.ft>f||!best[f-s.ft])continue;const c=r2(best[f-s.ft].cost+price(s));if(!best[f]||c<best[f].cost)best[f]={cost:c,pick:[...best[f-s.ft].pick,s.ft]}}
  let win=null;for(let f=need;f<=max;f++)if(best[f]&&(!win||best[f].cost<win.cost))win={...best[f],feet:f};
  return win?{cost:win.cost,sheets:win.pick.sort((a,b)=>b-a),feet:win.feet}:null;
 }
 // ids: saved size ids ('front-full') or a typed-in size ({name,w,h}). The same size can be used twice (both sleeves).
 const placementsOf=(s,ids)=>(ids||[]).map(x=>x&&typeof x==='object'?{id:String(x.id||'custom'),spot:String(x.spot||''),name:String(x.name||'Custom').slice(0,60),w:size(x.w,4),h:size(x.h,4)}:s.placements.find(p=>p.id===x)).filter(Boolean);
 const placeLabel=p=>`${p.name} ${p.w}"×${p.h}"`;
 // Cost of one finished shirt made here (blank + transfers + press time + supplies).
 function inhouseCost(s,g,qty,ids){
  const q=Math.max(1,qty|0),places=placementsOf(s,ids);
  const len=sheetLength(places.map(p=>({...p,count:q})),s.ninja);
  if(!Number.isFinite(len.inches))return null;
  // Small jobs share a gang sheet with other orders: pay only for the inches used, at the usual sheet's rate.
  const usual=s.ninja.sheets.find(x=>x.ft>=num(s.ninja.usualFt,5))||s.ninja.sheets[s.ninja.sheets.length-1],usualIn=usual.ft*12;
  let sheets;
  if(len.inches<usualIn){const gap=num(s.ninja.gap,0.5),area=places.reduce((n,p)=>n+q*(p.w+gap)*(p.h+gap),0),share=area/(usualIn*s.ninja.width);sheets={shared:true,cost:r2(area*usual.rate),sheets:[],feet:r2(area/s.ninja.width/12),usualFt:usual.ft,shipping:r2(num(s.ninja.shipping)*share)}}
  else{sheets=cheapestSheets(len.inches,s.ninja);if(!sheets)return null;sheets.shipping=num(s.ninja.shipping)}
  const transfers=places.length?r2((sheets.cost+sheets.shipping)/q):0;
  const each=r2(num(g.cost)+transfers+num(s.inhouse.labor)*Math.max(1,places.length)+num(s.inhouse.supplies));
  return {source:'inhouse',each,blank:num(g.cost),transfers,sheets,inches:len.inches,fits:len.fits};
 }
 // Cost of one finished shirt from the overseas supplier, landed (shipping, duty, order fee).
 function indiaCost(s,g,qty,ids){
  const q=Math.max(1,qty|0),base=num(g.india),places=placementsOf(s,ids).length;
  if(!(base>0)||q<num(s.india.minQty,1))return null;
  const extra=Math.max(0,places-1)*num(s.india.extraPlacement),duty=r2((base+extra)*num(s.india.dutyPct)/100);
  const each=r2(base+extra+duty+num(s.india.shippingEach)+num(s.india.orderFee)/q);
  return {source:'india',each,base,extra,duty,leadDays:num(s.india.leadDays)};
 }
 function tierFor(s,qty){return s.tiers.filter(t=>qty>=t.min).pop()||s.tiers[0]}
 function roundUp(n,step){const st=num(step,0.5)>0?num(step,0.5):0.5;return r2(Math.ceil(n/st-1e-9)*st)}
 // Fair price for one quantity. source: 'best' | 'inhouse' | 'india'.
 function quote(settings,garmentId,qty,ids,source='best'){
  const s=normalize(settings),g=s.garments.find(x=>x.id===garmentId);if(!g)return null;
  const q=Math.max(1,qty|0),here=inhouseCost(s,g,q,ids),away=indiaCost(s,g,q,ids);
  const pick=source==='inhouse'?here:source==='india'?away:[here,away].filter(Boolean).sort((a,b)=>a.each-b.each)[0];
  if(!pick)return null;
  // The customer's price is the same whoever makes it: it comes from the cost of making it here.
  // Who makes it only changes your cost and profit.
  const base=here||pick;
  const t=tierFor(s,q),byMargin=base.each/(1-t.margin/100),floor=base.each+num(s.minProfit);
  const price=roundUp(Math.max(byMargin,floor),s.roundTo);
  return {garment:g,qty:q,tier:t,cost:pick,costEach:pick.each,price,profitEach:r2(price-pick.each),marginPct:Math.round(100*(price-pick.each)/price),total:r2(price*q),profit:r2((price-pick.each)*q),inhouse:here,india:away,up2x:num(s.up2x),up3x:num(s.up3x)};
 }
 // Price sheet row for one garment: never more per shirt as the quantity goes up.
 function sheet(settings,garmentId,ids,qtys=QTYS){
  let last=Infinity;
  return qtys.map(q=>{const r=quote(settings,garmentId,q,ids);if(!r)return {qty:q,missing:true};
   if(r.price>last){const price=last;r.price=price;r.profitEach=r2(price-r.costEach);r.marginPct=Math.round(100*r.profitEach/price);r.total=r2(price*q);r.profit=r2(r.profitEach*q)}
   last=r.price;const mine=num(r.garment.my?.[q],0);if(mine>0){r.mine=mine;r.mineProfitEach=r2(mine-r.costEach);r.mineMarginPct=Math.round(100*(mine-r.costEach)/mine)}
   return r});
 }
 // Line items for an estimate/invoice. sizes: {S:2,M:5,XL:1,XXL:2,XXXL:1}. Prices: base, +2XL, +3XL and up.
 const SIZES=['S','M','L','XL','XXL','XXXL','XXXXL'];
 // Inventory sizes come in many spellings ("Medium", "2XL", "xxl"). Map them to SIZES.
 const SIZE_ALIAS={S:'S',SM:'S',SMALL:'S',M:'M',MD:'M',MED:'M',MEDIUM:'M',L:'L',LG:'L',LARGE:'L',XL:'XL',XLARGE:'XL','X-LARGE':'XL',XXL:'XXL','2XL':'XXL','2X':'XXL',XXXL:'XXXL','3XL':'XXXL','3X':'XXXL',XXXXL:'XXXXL','4XL':'XXXXL','4X':'XXXXL'};
 function sizeKey(v){return SIZE_ALIAS[String(v||'').trim().toUpperCase().replace(/\s+/g,'')]||null}
 // Blanks to order for a job: what the sizes need minus what inventory already has.
 // stock: rows like {size, quantity} for the blank being used.
 function blankOrder(sizes,stock){
  const have={};for(const r of stock||[]){const k=sizeKey(r.size);if(k)have[k]=(have[k]||0)+Math.max(0,num(r.quantity)|0)}
  const rows=SIZES.map(z=>{const need=Math.max(0,sizes?.[z]|0),h=have[z]||0;return {size:z,need,have:h,order:Math.max(0,need-h),use:Math.min(need,h)}}).filter(r=>r.need>0);
  const sum=k=>rows.reduce((n,r)=>n+r[k],0);
  return {rows,need:sum('need'),have:sum('use'),order:sum('order')};
 }
 function lineItems(settings,garmentId,sizes,ids,{design='',source='best'}={}){
  const s=normalize(settings),q=SIZES.reduce((n,z)=>n+Math.max(0,sizes?.[z]|0),0);if(!q)return null;
  const r=quote(s,garmentId,q,ids,source);if(!r)return null;
  const places=placementsOf(s,ids).map(placeLabel).join(' + ')||'Blank';
  const g=r.garment,items=[];let cost=0;
  for(const z of SIZES){const n=Math.max(0,sizes?.[z]|0);if(!n)continue;
   const up=z==='XXL'?num(s.up2x):['XXXL','XXXXL'].includes(z)?num(s.up3x):0;
   const blankUp=r.cost.source==='inhouse'?(z==='XXL'?num(g.cost2x,g.cost)-num(g.cost):['XXXL','XXXXL'].includes(z)?num(g.cost3x,g.cost)-num(g.cost):0):0;
   items.push({name:g.name.slice(0,100),description:('DTF · '+places).slice(0,250),size:z,design:String(design).slice(0,250),quantity:n,unit_price:r2(r.price+up)});
   cost+=n*(r.costEach+blankUp);
  }
  return {items,qty:q,quote:r,cost:r2(cost),subtotal:r2(items.reduce((n,x)=>n+x.quantity*x.unit_price,0))};
 }
 // Profit check over invoices. jobCosts: {invoiceId: totalCost}. Uses what was charged before tax and shipping.
 function profitReport(invoices,payments,jobCosts){
  const paid=id=>(payments||[]).filter(p=>p.invoice_id===id).reduce((n,p)=>n+num(p.amount),0);
  const rows=(invoices||[]).filter(i=>i.document_type!=='Estimate'&&!['Void','Draft'].includes(i.status)).map(i=>{
   const revenue=r2(num(i.subtotal)-num(i.discount_amount)),cost=jobCosts&&jobCosts[i.id]!=null&&jobCosts[i.id]!==''?num(jobCosts[i.id]):null;
   const profit=cost==null?null:r2(revenue-cost),margin=cost==null||!revenue?null:Math.round(100*profit/revenue);
   return {id:i.id,number:i.invoice_number||'',customer:i.customer_name||'',date:String(i.created_at||'').slice(0,10),revenue,paid:r2(paid(i.id)),cost,profit,margin,flag:cost==null?'unknown':profit<0?'loss':margin<20?'thin':'ok'};
  }).sort((a,b)=>b.date.localeCompare(a.date));
  const known=rows.filter(r=>r.cost!=null),rev=r2(known.reduce((n,r)=>n+r.revenue,0)),prof=r2(known.reduce((n,r)=>n+r.profit,0));
  return {rows,known:known.length,unknown:rows.length-known.length,revenue:rev,profit:prof,margin:rev?Math.round(100*prof/rev):null,losses:rows.filter(r=>r.flag==='loss').length,thin:rows.filter(r=>r.flag==='thin').length};
 }
 const api=Object.freeze({DEFAULTS,QTYS,SIZES,normalize,sheetLength,cheapestSheets,inhouseCost,indiaCost,quote,sheet,lineItems,profitReport,roundUp,sizeKey,blankOrder,placementsOf,placeLabel});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PersenPricing=api;
})(typeof window!=='undefined'?window:globalThis);
