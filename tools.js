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
  laborPerPiece:2,margin:45,setupFee:0,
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
 function paymentRequest({name='',number='',due=0,dueDate='',perk='',settings=DEFAULTS}={}){
  const first=String(name||'').trim().split(/\s+/)[0]||'there';
  const amt='$'+Number(due||0).toFixed(2);
  const ways=[settings.venmo&&('Venmo: @'+String(settings.venmo).replace(/^@/,'')+' (venmo.com/u/'+String(settings.venmo).replace(/^@/,'')+')'),settings.appleCash&&('Apple Cash: '+settings.appleCash),'Cash at pickup',settings.checksPayableTo&&('Check payable to '+settings.checksPayableTo)].filter(Boolean);
  const subject='Payment for invoice '+number+' — '+amt;
  const body=['Hi '+first+',','',`Your Persen Apparel invoice ${number} has ${amt} due${dueDate?' by '+dueDate:''}.`,perk?'\n'+perk:'','','You can pay any of these ways:',...ways.map(w=>'• '+w),'',`Please put "${number}" in the payment note so I can match it.`,'','Thank you!','Luke · Persen Apparel'].filter((x,i,a)=>!(x===''&&a[i-1]==='')).join('\n');
  const text=`Hi ${first}, Persen Apparel invoice ${number}: ${amt} due${dueDate?' by '+dueDate:''}. Pay by Venmo @${String(settings.venmo||'').replace(/^@/,'')}, Apple Cash ${settings.appleCash||''}, cash or check. Note "${number}" with your payment. Thank you!`;
  return {subject,body,text,ways,amount:amt};
 }
 const api=Object.freeze({USPS_AS_OF,GROUND_RETAIL,PRIORITY_RETAIL,FLAT_RATE,REGIONS,GARMENTS,DEFAULTS,shipping,price,paymentRequest});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenTools=api;
})(typeof window!=='undefined'?window:null);
