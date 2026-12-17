'use strict';
// Persen pricing engine: garment costs + DTF gang-sheet costs (Ninja Transfers)
// or an overseas (India) supplier, then a fair price per quantity tier.
// Pure functions only; the page is pricing-ui.js. All money in dollars.
(function(root){
 const r2=n=>Math.round(n*100)/100;
 // 1 = a single sample; 2+ = a normal order (owner, Dec 17).
 const QTYS=[1,2,6,12,24,48,100,250,500];
 // Starting numbers only. The owner types in their own costs on the Pricing page.
 const DEFAULTS=Object.freeze({
  version:1,
  // Popular S&S Activewear blanks. Costs are typical S&S prices for colors (whites can be less),
  // entered Dec 10 2026 from general knowledge, NOT read from the owner's S&S account: check and edit on My garments.
  // india = bulk supplier (Harsh) cost per finished piece with DTF, at 100 pieces; indiaEmb = the same with embroidery.
  // From the owner, Dec 11 2026: tees about $7, long sleeves about $10, hoodies $12 DTF / $17 embroidery. 0 = not known yet.
  garments:[
   {id:'tee',cat:'Basic (any brand)',name:'T-shirt',type:'tee',cost:4,cost2x:5.5,cost3x:7,india:7},
   {id:'ls',cat:'Basic (any brand)',name:'Long-sleeve tee',type:'ls',cost:7,cost2x:8.5,cost3x:10,india:10},
   {id:'crew',cat:'Basic (any brand)',name:'Crewneck sweatshirt',type:'crew',cost:11,cost2x:13,cost3x:15,india:0},
   {id:'hoodie',cat:'Basic (any brand)',name:'Hoodie',type:'hoodie',cost:15,cost2x:17.5,cost3x:20,india:12,indiaEmb:17},
   {id:'zip',cat:'Basic (any brand)',name:'Zip hoodie',type:'zip',cost:19,cost2x:21.5,cost3x:24,india:0},
   {id:'g5000',cat:'Tees',brand:'Gildan',style:'5000',name:'Gildan 5000 Heavy Cotton Tee',cost:3.05,cost2x:4.65,cost3x:6.35,india:7},
   {id:'g64000',cat:'Tees',brand:'Gildan',style:'64000',name:'Gildan 64000 Softstyle Tee',cost:3.25,cost2x:4.95,cost3x:6.65,india:7},
   {id:'g2000',cat:'Tees',brand:'Gildan',style:'2000',name:'Gildan 2000 Ultra Cotton Tee',cost:3.45,cost2x:5.05,cost3x:6.85,india:7},
   {id:'bc3001',cat:'Tees',brand:'Bella+Canvas',style:'3001',name:'Bella+Canvas 3001 Unisex Jersey Tee',cost:4.15,cost2x:5.95,cost3x:7.55,india:7},
   {id:'bc3001cvc',cat:'Tees',brand:'Bella+Canvas',style:'3001CVC',name:'Bella+Canvas 3001CVC Heather CVC Tee',cost:4.35,cost2x:6.15,cost3x:7.75,india:7},
   {id:'nl3600',cat:'Tees',brand:'Next Level',style:'3600',name:'Next Level 3600 Cotton Tee',cost:3.95,cost2x:5.75,cost3x:7.45,india:7},
   {id:'cc1717',cat:'Tees',brand:'Comfort Colors',style:'1717',name:'Comfort Colors 1717 Garment-Dyed Heavyweight Tee',cost:7.35,cost2x:9.45,cost3x:11.25,india:7},
   {id:'pc54',cat:'Tees',brand:'Port & Company',style:'PC54',name:'Port & Company PC54 Core Cotton Tee',cost:3.55,cost2x:5.45,cost3x:7.05,india:7},
   {id:'h5250',cat:'Tees',brand:'Hanes',style:'5250',name:'Hanes 5250 Authentic Tee',cost:3.35,cost2x:5.05,cost3x:6.75,india:7},
   {id:'g5400',cat:'Long sleeve',brand:'Gildan',style:'5400',name:'Gildan 5400 Heavy Cotton Long Sleeve',cost:5.95,cost2x:8.15,cost3x:10.05,india:10},
   {id:'bc3501',cat:'Long sleeve',brand:'Bella+Canvas',style:'3501',name:'Bella+Canvas 3501 Jersey Long Sleeve',cost:8.25,cost2x:10.45,cost3x:12.35,india:10},
   {id:'cc6014',cat:'Long sleeve',brand:'Comfort Colors',style:'6014',name:'Comfort Colors 6014 Garment-Dyed Long Sleeve',cost:11.45,cost2x:13.95,cost3x:16.25,india:10},
   {id:'st350',cat:'Performance',brand:'Sport-Tek',style:'ST350',name:'Sport-Tek ST350 PosiCharge Competitor Tee',cost:4.45,cost2x:6.45,cost3x:8.45,india:0},
   {id:'g42000',cat:'Performance',brand:'Gildan',style:'42000',name:'Gildan 42000 Performance Tee',cost:4.25,cost2x:6.15,cost3x:7.95,india:0},
   {id:'a4n3142',cat:'Performance',brand:'A4',style:'N3142',name:'A4 N3142 Cooling Performance Tee',cost:4.55,cost2x:6.55,cost3x:8.55,india:0},
   {id:'b4120',cat:'Performance',brand:'Badger',style:'4120',name:'Badger 4120 B-Core Tee',cost:6.55,cost2x:8.55,cost3x:10.55,india:0},
   {id:'st350ls',cat:'Performance',brand:'Sport-Tek',style:'ST350LS',name:'Sport-Tek ST350LS Competitor Long Sleeve',cost:6.85,cost2x:8.85,cost3x:10.85,india:0},
   {id:'g2200',cat:'Tanks',brand:'Gildan',style:'2200',name:'Gildan 2200 Ultra Cotton Tank',cost:3.75,cost2x:5.35,cost3x:7.05,india:0},
   {id:'bc3480',cat:'Tanks',brand:'Bella+Canvas',style:'3480',name:'Bella+Canvas 3480 Jersey Tank',cost:4.55,cost2x:6.35,cost3x:8.05,india:0},
   {id:'g18000',cat:'Crewnecks',brand:'Gildan',style:'18000',name:'Gildan 18000 Heavy Blend Crewneck',cost:8.25,cost2x:10.55,cost3x:12.45,india:0},
   {id:'j562m',cat:'Crewnecks',brand:'Jerzees',style:'562M',name:'Jerzees 562M NuBlend Crewneck',cost:8.05,cost2x:10.35,cost3x:12.25,india:0},
   {id:'ss3000',cat:'Crewnecks',brand:'Independent',style:'SS3000',name:'Independent SS3000 Midweight Crewneck',cost:13.55,cost2x:16.05,cost3x:18.55,india:0},
   {id:'cc1566',cat:'Crewnecks',brand:'Comfort Colors',style:'1566',name:'Comfort Colors 1566 Garment-Dyed Crewneck',cost:22.55,cost2x:25.55,cost3x:28.55,india:0},
   {id:'g18500',cat:'Hoodies',brand:'Gildan',style:'18500',name:'Gildan 18500 Heavy Blend Hoodie',cost:12.45,cost2x:15.45,cost3x:17.55,india:12,indiaEmb:17},
   {id:'j996m',cat:'Hoodies',brand:'Jerzees',style:'996M',name:'Jerzees 996M NuBlend Hoodie',cost:11.35,cost2x:14.15,cost3x:16.45,india:12,indiaEmb:17},
   {id:'ss4500',cat:'Hoodies',brand:'Independent',style:'SS4500',name:'Independent SS4500 Midweight Hoodie',cost:17.55,cost2x:20.05,cost3x:22.05,india:12,indiaEmb:17},
   {id:'bc3719',cat:'Hoodies',brand:'Bella+Canvas',style:'3719',name:'Bella+Canvas 3719 Sponge Fleece Hoodie',cost:20.55,cost2x:23.05,cost3x:25.55,india:12,indiaEmb:17},
   {id:'cc1567',cat:'Hoodies',brand:'Comfort Colors',style:'1567',name:'Comfort Colors 1567 Garment-Dyed Hoodie',cost:29.05,cost2x:32.05,cost3x:35.05,india:12,indiaEmb:17},
   {id:'chs700',cat:'Hoodies',brand:'Champion',style:'S700',name:'Champion S700 Powerblend Hoodie',cost:23.05,cost2x:26.05,cost3x:29.05,india:12,indiaEmb:17},
   {id:'g18600',cat:'Zip hoodies',brand:'Gildan',style:'18600',name:'Gildan 18600 Heavy Blend Full-Zip',cost:18.55,cost2x:21.05,cost3x:23.55,india:0},
   {id:'ss4500z',cat:'Zip hoodies',brand:'Independent',style:'SS4500Z',name:'Independent SS4500Z Midweight Full-Zip',cost:25.05,cost2x:28.05,cost3x:31.05,india:0},
   {id:'st357',cat:'Quarter-zips',brand:'Sport-Tek',style:'ST357',name:'Sport-Tek ST357 Sport-Wick 1/4-Zip',cost:14.55,cost2x:16.55,cost3x:18.55,india:0},
   {id:'j995m',cat:'Quarter-zips',brand:'Jerzees',style:'995M',name:'Jerzees 995M NuBlend 1/4-Zip',cost:15.05,cost2x:17.55,cost3x:20.05,india:0},
   {id:'g8800',cat:'Polos',brand:'Gildan',style:'8800',name:'Gildan 8800 DryBlend Jersey Polo',cost:8.55,cost2x:10.55,cost3x:12.55,india:0},
   {id:'j437m',cat:'Polos',brand:'Jerzees',style:'437M',name:'Jerzees 437M SpotShield Polo',cost:8.55,cost2x:10.55,cost3x:12.55,india:0},
   {id:'st650',cat:'Polos',brand:'Sport-Tek',style:'ST650',name:'Sport-Tek ST650 Micropique Sport-Wick Polo',cost:11.05,cost2x:13.05,cost3x:15.05,india:0},
   {id:'k500',cat:'Polos',brand:'Port Authority',style:'K500',name:'Port Authority K500 Silk Touch Polo',cost:12.55,cost2x:14.55,cost3x:16.55,india:0},
   {id:'g5000b',cat:'Youth',brand:'Gildan',style:'5000B',name:'Gildan 5000B Youth Heavy Cotton Tee',cost:2.75,cost2x:2.75,cost3x:2.75,india:0},
   {id:'g18500b',cat:'Youth',brand:'Gildan',style:'18500B',name:'Gildan 18500B Youth Heavy Blend Hoodie',cost:10.65,cost2x:10.65,cost3x:10.65,india:0},
   {id:'st350y',cat:'Youth',brand:'Sport-Tek',style:'YST350',name:'Sport-Tek YST350 Youth Competitor Tee',cost:4.25,cost2x:4.25,cost3x:4.25,india:0},
   {id:'g18200',cat:'Pants & shorts',brand:'Gildan',style:'18200',name:'Gildan 18200 Heavy Blend Sweatpants',cost:12.55,cost2x:15.05,cost3x:17.55,india:0},
   {id:'ind20pnt',cat:'Pants & shorts',brand:'Independent',style:'IND20PNT',name:'Independent IND20PNT Midweight Fleece Pants',cost:20.05,cost2x:23.05,cost3x:26.05,india:0},
   {id:'st355p',cat:'Pants & shorts',brand:'Sport-Tek',style:'ST355P',name:'Sport-Tek ST355P PosiCharge Competitor Shorts',cost:8.55,cost2x:10.55,cost3x:12.55,india:0},
   {id:'tt75',cat:'Jackets',brand:'Team 365',style:'TT75',name:'Team 365 TT75 Zone Protect Lightweight Jacket',cost:16.05,cost2x:18.05,cost3x:20.05,india:0},
   {id:'j317',cat:'Jackets',brand:'Port Authority',style:'J317',name:'Port Authority J317 Core Soft Shell Jacket',cost:24.05,cost2x:26.05,cost3x:28.05,india:0},
   {id:'r112',cat:'Hats',brand:'Richardson',style:'112',name:'Richardson 112 Trucker Cap',cost:6.85,cost2x:6.85,cost3x:6.85,india:0,oneSize:true},
   {id:'y6606',cat:'Hats',brand:'Yupoong',style:'6606',name:'Yupoong 6606 Retro Trucker Cap',cost:5.55,cost2x:5.55,cost3x:5.55,india:0,oneSize:true},
   {id:'y6089',cat:'Hats',brand:'Yupoong',style:'6089M',name:'Yupoong 6089M Classic Snapback',cost:6.55,cost2x:6.55,cost3x:6.55,india:0,oneSize:true},
   {id:'sp12',cat:'Hats',brand:'Sportsman',style:'SP12',name:'Sportsman SP12 Knit Beanie',cost:3.25,cost2x:3.25,cost3x:3.25,india:0,oneSize:true},
   {id:'lb8502',cat:'Bags',brand:'Liberty Bags',style:'8502',name:'Liberty Bags 8502 Canvas Tote',cost:2.55,cost2x:2.55,cost3x:2.55,india:0,oneSize:true},
   {id:'q800',cat:'Bags',brand:'Q-Tees',style:'Q800',name:'Q-Tees Q800 Economical Tote',cost:1.75,cost2x:1.75,cost3x:1.75,india:0,oneSize:true},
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
  ninja:{width:22,gap:0.5,shipping:8,usualFt:5,sheets:[{ft:2,rate:0.034},{ft:5,rate:0.033},{ft:7,rate:0.029},{ft:10,rate:0.026},{ft:15,rate:0.023},{ft:20,rate:0.022},{ft:30,rate:0.0227},{ft:40,rate:0.02}]},
  inhouse:{labor:1.5,supplies:0.25},
  // Bulk supplier (Harsh). shippingEach = estimate per piece when the order's shipping isn't typed in.
  // handlingEach = the owner's handling fee per piece. markups = profit added on top of
  // (Harsh + shipping + handling), by order size. The owner checks and can change the price on every quote.
  // auto=false (owner, Dec 11): every price comes from the Ninja cost, 100+ too. For a Harsh order the owner
  // types the price. auto=true turns the Harsh-based suggestion back on.
  india:{minQty:100,extraPlacement:0,shippingEach:1,dutyPct:0,orderFee:0,leadDays:0,handlingEach:1.5,auto:false,markups:[{min:100,pct:25},{min:250,pct:20},{min:500,pct:15},{min:1000,pct:12}]},
  bulkVersion:2,
  // Market-checked prices (Dec 11): profit by order size, set to the top of what local shops charge.
  pricingVersion:4,
  // Hoodies, crewnecks, zips and quarter-zips sell for more everywhere: their price is raised by this %.
  fleeceExtra:15,
  // One smooth price scale (owner, Dec 11): from one quantity step to the next (1, 6, 12, 24, 48, 50, 100,
  // 250, 500, 1000) the price per piece drops at most this %. Prices are only ever raised by it. 0 = off.
  maxStepDrop:20,
  tiers:[{min:1,margin:47},{min:6,margin:45},{min:12,margin:43},{min:24,margin:38},{min:48,margin:36},{min:50,margin:34},{min:100,margin:30},{min:250,margin:28},{min:500,margin:26}],
  // Optional floor: orders under smallOrderQty pieces keep at least smallOrderMargin % profit.
  // Off since Dec 11 (owner: competitive prices); the tiers above already keep small orders profitable.
  smallOrderQty:1,smallOrderMargin:0,
  // In-person discount shown on quotes: the standard price is shown higher, then this % comes off.
  inPersonPct:10,
  // How profit is added (owner, Dec 11): 'dollars' = a set profit per shirt by order size, on top of what it
  // costs you (fair for left chest and for front + back alike). 'percent' = the % tiers above.
  profitMode:'dollars',
  profitSteps:[{min:1,amount:6.5},{min:6,amount:6},{min:12,amount:5.5},{min:24,amount:4.5},{min:48,amount:4},{min:100,amount:3.5},{min:250,amount:3},{min:500,amount:2.75},{min:1000,amount:2.5}],
  // Extra profit per piece on hoodies, crewnecks, zips and quarter-zips (dollars mode).
  fleeceDollars:8,
  minProfit:4,roundTo:0.5,up2x:2.5,up3x:4,
  // Added to the customer's price per piece for bigger sizes.
  ups:{XXL:2.5,XXXL:4,XXXXL:5.5,XXXXXL:7},
  // At this many pieces or more the owner types the price (usually made by the bulk supplier).
  ownerPriceMin:100,
 });
 const clone=x=>JSON.parse(JSON.stringify(x));
 const num=(v,d=0)=>{const n=Number(v);return Number.isFinite(n)?n:d};
 const size=(v,d)=>Math.min(30,Math.max(0.5,num(v,d)));
 // Fill in anything missing so older saved settings keep working.
 function normalize(s){
  const d=clone(DEFAULTS);let o=s&&typeof s==='object'?s:{};
  const out={...d,...o,ninja:{...d.ninja,...(o.ninja||{})},inhouse:{...d.inhouse,...(o.inhouse||{})},india:{...d.india,...(o.india||{})}};
  // Saved garments are kept as the owner left them; catalog items they don't have (and didn't remove) are added.
  const removed=new Set((Array.isArray(o.removed)?o.removed:[]).map(String));out.removed=[...removed];
  const mine=Array.isArray(o.garments)&&o.garments.length?o.garments:[];
  const glist=[...mine,...d.garments.filter(x=>!removed.has(x.id)&&!mine.some(y=>String(y.id)===x.id))];
  const known=id=>d.garments.find(x=>x.id===id)||{};
  out.garments=(glist.length?glist:d.garments).map(g=>({id:String(g.id||'g'+Math.random().toString(36).slice(2,8)),name:String(g.name||'Garment').slice(0,80),type:String(g.type||'other'),cat:String(g.cat||known(String(g.id)).cat||'Other').slice(0,40),brand:String(g.brand||known(String(g.id)).brand||'').slice(0,60),style:String(g.style||known(String(g.id)).style||'').slice(0,40),oneSize:g.oneSize===true||(g.oneSize===undefined&&known(String(g.id)).oneSize===true),cost:num(g.cost),cost2x:num(g.cost2x,num(g.cost)),cost3x:num(g.cost3x,num(g.cost2x,num(g.cost))),india:num(g.india),indiaEmb:num(g.indiaEmb),blank:String(g.blank||'').slice(0,200),my:g.my&&typeof g.my==='object'?g.my:{}}));
  // Saved sizes are kept as the owner left them; any new starting size they don't have yet is added.
  const saved=Array.isArray(o.placements)&&o.placements.length?o.placements:[];
  const list=[...saved,...d.placements.filter(x=>!saved.some(y=>String(y.id)===x.id))];
  out.placements=list.map(p=>({id:String(p.id),spot:['front','back','sleeve'].includes(p.spot)?p.spot:(d.placements.find(x=>x.id===String(p.id))?.spot||(/back/i.test(p.id)?'back':/sleeve/i.test(p.id)?'sleeve':'front')),name:String(p.name||p.id).slice(0,60),w:size(p.w,4),h:size(p.h,4)}));
  out.ninja.sheets=(Array.isArray(out.ninja.sheets)?out.ninja.sheets:d.ninja.sheets).map(x=>({ft:Math.max(1,num(x.ft,1)),rate:Math.max(0,num(x.rate))})).filter(x=>x.rate>0).sort((a,b)=>a.ft-b.ft);
  if(!out.ninja.sheets.length)out.ninja.sheets=d.ninja.sheets;
  out.tiers=(Array.isArray(out.tiers)&&out.tiers.length?out.tiers:d.tiers).map(t=>({min:Math.max(1,num(t.min,1)|0),margin:Math.min(85,Math.max(0,num(t.margin)))})).sort((a,b)=>a.min-b.min);
  if(out.tiers[0].min!==1)out.tiers.unshift({min:1,margin:out.tiers[0].margin});
  // Size add-ons. Older saved settings only had up2x (2XL) and up3x (3XL and up).
  const oldUps=o.ups&&typeof o.ups==='object'?o.ups:(o.up2x!=null||o.up3x!=null?{XXL:o.up2x,XXXL:o.up3x,XXXXL:o.up3x,XXXXXL:o.up3x}:{});
  out.ups={};for(const z of ['XXL','XXXL','XXXXL','XXXXXL'])out.ups[z]=Math.max(0,num(oldUps[z],d.ups[z]));
  out.up2x=out.ups.XXL;out.up3x=out.ups.XXXL;
  out.ownerPriceMin=Math.max(2,num(o.ownerPriceMin,d.ownerPriceMin)|0);
  out.india.markups=(Array.isArray(out.india.markups)&&out.india.markups.length?out.india.markups:d.india.markups).map(t=>({min:Math.max(1,num(t.min,1)|0),pct:Math.min(300,Math.max(0,num(t.pct)))})).sort((a,b)=>a.min-b.min);
  out.india.auto=out.india.auto===true;out.india.handlingEach=Math.max(0,num(out.india.handlingEach,d.india.handlingEach));out.india.shippingEach=Math.max(0,num(out.india.shippingEach));
  // Dec 11 upgrade: settings saved before then still hold the old starting supplier prices (tees $8, hoodies $15)
  // and no shipping estimate. Swap in the new starting numbers only where the owner never changed them.
  if(num(o.bulkVersion)<2&&Array.isArray(o.garments)){
   const old=g=>{const k=known(g.id);return k.cat==='Tees'||g.id==='tee'?8:k.cat==='Hoodies'||g.id==='hoodie'?15:0};
   for(const g of out.garments){const k=known(g.id);if(!k.id)continue;if(g.india===old(g))g.india=num(k.india);if(!(g.indiaEmb>0))g.indiaEmb=num(k.indiaEmb)}
   if(!(num(o.india?.shippingEach)>0))out.india.shippingEach=d.india.shippingEach;
  }
  out.bulkVersion=2;
  // Dec 11 upgrade: settings still on the old starting profit numbers (50% on every order under 50,
  // $6 minimum profit) move to the market-checked ones. Numbers the owner changed are kept.
  if(num(o.pricingVersion)<3){
   const OLD=[[1,55],[6,50],[12,50],[24,50],[48,50],[50,40],[100,35],[250,32],[500,30]];
   const same=Array.isArray(o.tiers)&&o.tiers.length===OLD.length&&o.tiers.every((t,i)=>num(t.min)===OLD[i][0]&&num(t.margin)===OLD[i][1]);
   if(!Array.isArray(o.tiers)||same)out.tiers=clone(d.tiers);
   if(o.smallOrderQty==null||(num(o.smallOrderQty)===50&&num(o.smallOrderMargin)===50)){o={...o,smallOrderQty:d.smallOrderQty,smallOrderMargin:d.smallOrderMargin}}
   if(o.minProfit==null||num(o.minProfit)===6)out.minProfit=d.minProfit;
   // Owner (Dec 11): a basic tee blank costs $4 (was $4.50 to start).
   const tee=out.garments.find(g=>g.id==='tee');if(tee&&tee.cost===4.5&&tee.cost2x===6&&tee.cost3x===7.5){tee.cost=4;tee.cost2x=5.5;tee.cost3x=7}
   const oldMk=[[100,40],[250,35],[500,30],[1000,25]],mk=o.india?.markups;
   if(Array.isArray(mk)&&mk.length===4&&mk.every((t,i)=>num(t.min)===oldMk[i][0]&&num(t.pct)===oldMk[i][1]))out.india.markups=clone(d.india.markups);
  }
  // Dec 11: Ninja's 30 ft ($179.99) and 40 ft ($210.99) sheets, for bigger orders. Added to saved lists
  // that stop at 20 ft; sheet prices the owner typed are kept.
  if(num(o.pricingVersion)<4&&Array.isArray(o.ninja?.sheets)&&!out.ninja.sheets.some(x=>x.ft>20)){
   out.ninja.sheets=[...out.ninja.sheets,...d.ninja.sheets.filter(x=>x.ft>20)].sort((a,b)=>a.ft-b.ft);
  }
  out.pricingVersion=4;
  out.profitMode=o.profitMode==='percent'?'percent':'dollars';
  out.profitSteps=(Array.isArray(o.profitSteps)&&o.profitSteps.length?o.profitSteps:d.profitSteps).map(x=>({min:Math.max(1,num(x.min,1)|0),amount:Math.min(500,Math.max(0,num(x.amount)))})).sort((a,b)=>a.min-b.min);
  if(out.profitSteps[0].min!==1)out.profitSteps.unshift({min:1,amount:out.profitSteps[0].amount});
  out.fleeceDollars=Math.min(500,Math.max(0,num(o.fleeceDollars,d.fleeceDollars)));
  out.fleeceExtra=Math.min(100,Math.max(0,num(o.fleeceExtra,d.fleeceExtra)));
  out.minProfit=Math.max(0,num(out.minProfit,d.minProfit));
  out.maxStepDrop=Math.min(90,Math.max(0,num(o.maxStepDrop,d.maxStepDrop)));
  out.inPersonPct=Math.min(50,Math.max(0,num(o.inPersonPct,d.inPersonPct)));
  out.smallOrderQty=Math.max(1,num(o.smallOrderQty,d.smallOrderQty)|0);out.smallOrderMargin=Math.min(85,Math.max(0,num(o.smallOrderMargin,d.smallOrderMargin)));
  out.customerDeals=cleanDeals(o.customerDeals);
  return out;
 }
 // Special prices for chosen customers (owner, Dec 17: "old customer pricing" from the old system).
 // customerDeals: {contactId: {name, pct, prices:{garmentId: price per piece}, note}}.
 // A set price wins; otherwise pct comes off the normal price. Size fees are never discounted.
 function cleanDeals(v){
  const out={};if(!v||typeof v!=='object'||Array.isArray(v))return out;
  for(const [id,d] of Object.entries(v).slice(0,500)){
   if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||!d||typeof d!=='object')continue;
   const prices={};for(const [g,x] of Object.entries(d.prices&&typeof d.prices==='object'?d.prices:{}).slice(0,200)){const n=r2(num(x));if(n>0&&n<=10000&&/^[A-Za-z0-9_-]{1,64}$/.test(g))prices[g]=n}
   const pct=Math.min(90,Math.max(0,r2(num(d.pct))));
   if(!pct&&!Object.keys(prices).length)continue;
   out[id]={name:String(d.name||'').slice(0,150),pct,prices,note:String(d.note||'').slice(0,200)};
  }
  return out;
 }
 function dealFor(settings,contactId){const s=settings&&settings.customerDeals?settings:normalize(settings);return contactId&&s.customerDeals?s.customerDeals[contactId]||null:null}
 // The price per piece (before size fees) for a customer with a deal. normal = the usual price.
 function dealPrice(deal,garmentId,normal){
  if(!deal)return {price:normal,special:false};
  const set=num(deal.prices?.[garmentId]);if(set>0)return {price:r2(set),special:true,how:'set'};
  if(deal.pct>0)return {price:r2(normal*(1-deal.pct/100)),special:true,how:'pct'};
  return {price:normal,special:false};
 }
 // Size fees (2XL and up) are their own lines and never discounted (owner, Dec 17).
 const FEE_NAME=/^\s*(size|xl|2xl|3xl|4xl|5xl|xxl|xxxl|xxxxl|xxxxxl|big size|oversize)\s+(size\s+)?fee\b/i;
 function isFeeLine(x){return !!x&&(x.fee===true||FEE_NAME.test(String(x.name||'')))}
 // A document's discount, with size-fee lines left out. items: [{quantity, unit_price, name, fee}].
 // Returns cents-exact amounts and the discount fields to save: a % with size fees on the document
 // is saved as the exact dollar amount, because the database takes a % off every line.
 function docDiscount(items,type,value){
  const c=n=>Math.round(num(n)*100);
  const sub=(items||[]).reduce((n,x)=>n+num(x.quantity)*c(x.unit_price),0);
  const fees=(items||[]).filter(isFeeLine).reduce((n,x)=>n+num(x.quantity)*c(x.unit_price),0);
  const t=['Percent','Fixed'].includes(type)?type:'None',v=Math.max(0,num(value));
  const base=sub-fees;
  let d=t==='Percent'?Math.round(base*Math.min(100,v)/100):t==='Fixed'?c(v):0;
  const over=d>base;if(over)d=base;
  const save=d<=0?{discount_type:'None',discount_value:0,discount_amount:0}:t==='Percent'&&!fees?{discount_type:'Percent',discount_value:Math.min(100,v),discount_amount:d/100}:{discount_type:'Fixed',discount_value:d/100,discount_amount:d/100};
  return {subtotal:sub/100,fees:fees/100,discountable:base/100,discount:d/100,over:t==='Fixed'&&c(v)>base,save};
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
  else{sheets=cheapestSheets(len.inches,s.ninja);if(!sheets)return null;sheets.shipping=num(s.ninja.shipping);
   // Space left on the last sheet goes to other orders, so charge this job only for the area it uses
   // at the rate of the sheet length it needs. This stops a price jump just past a full sheet.
   const gap=num(s.ninja.gap,0.5),area=places.reduce((n,p)=>n+q*(p.w+gap)*(p.h+gap),0),needFt=Math.ceil(len.inches/12);
   const fit=s.ninja.sheets.find(x=>x.ft>=needFt)||s.ninja.sheets[s.ninja.sheets.length-1],below=s.ninja.sheets.filter(x=>x.ft<=needFt).pop(),byArea=r2(area*Math.min(fit.rate,below?below.rate:fit.rate));
   if(byArea<sheets.cost){sheets.cost=byArea;sheets.leftoverShared=true}}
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
 // Bigger orders made by the bulk supplier (Harsh), priced from his cost:
 // (his price + shipping + your handling fee) plus the profit for this order size, rounded up.
 // opts: {deco:'dtf'|'emb', shipping: total shipping for the order in $ (blank = estimate per piece)}.
 function bulkQuote(s,g,qty,ids,opts={}){
  const q=Math.max(1,qty|0),emb=opts.deco==='emb',base=num(emb?g.indiaEmb:g.india);
  if(!(base>0))return null;
  const places=Math.max(1,placementsOf(s,ids).length),extra=r2((places-1)*num(s.india.extraPlacement));
  const duty=r2((base+extra)*num(s.india.dutyPct)/100),shipTotal=num(opts.shipping);
  const ship=shipTotal>0?r2(shipTotal/q):num(s.india.shippingEach),fee=r2(num(s.india.orderFee)/q);
  const cost=r2(base+extra+duty+ship+fee),handling=num(s.india.handlingEach);
  const m=s.india.markups.filter(t=>q>=t.min).pop()||s.india.markups[0]||{min:1,pct:0};
  const price=roundUp((cost+handling)*(1+m.pct/100)*fleeceLift(s,g),s.roundTo);
  return {source:'india',deco:emb?'emb':'dtf',each:cost,base,extra,duty,ship,shipEstimated:!(shipTotal>0),fee,handling,markupPct:m.pct,fleecePct:isFleece(g)?num(s.fleeceExtra):0,price,formulaPrice:price,profitEach:r2(price-cost-handling),youEach:r2(price-cost),leadDays:num(s.india.leadDays)};
 }
 function tierFor(s,qty){return s.tiers.filter(t=>qty>=t.min).pop()||s.tiers[0]}
 function roundUp(n,step){const st=num(step,0.5)>0?num(step,0.5):0.5;return r2(Math.ceil(n/st-1e-9)*st)}
 // Fair price for one quantity. source: 'best' | 'inhouse' | 'india'.
 // Profit target for a quantity: the tier, but at least smallOrderMargin under smallOrderQty pieces.
 function marginTier(s,q){const t0=tierFor(s,q);return q<s.smallOrderQty&&t0.margin<s.smallOrderMargin?{...t0,margin:s.smallOrderMargin}:t0}
 // Hoodies, crewnecks, zips and quarter-zips: their price is raised by fleeceExtra %.
 const FLEECE_TYPES=['hoodie','zip','crew'],FLEECE_CATS=['Hoodies','Zip hoodies','Crewnecks','Quarter-zips'];
 function isFleece(g){return !!g&&(FLEECE_TYPES.includes(g.type)||FLEECE_CATS.includes(g.cat))}
 function fleeceLift(s,g){return isFleece(g)?1+num(s.fleeceExtra)/100:1}
 function profitFor(s,q){return (s.profitSteps.filter(x=>q>=x.min).pop()||s.profitSteps[0]).amount}
 function rawPrice(s,costEach,q,g){
  if(s.profitMode==='dollars')return roundUp(costEach+profitFor(s,q)+(isFleece(g)?num(s.fleeceDollars):0),s.roundTo);
  const t=marginTier(s,q);return roundUp(Math.max(costEach/(1-t.margin/100),costEach+num(s.minProfit))*fleeceLift(s,g),s.roundTo)}
 // lift (internal): a precomputed "bigger orders" floor, so the price sheet doesn't redo the work per row.
 // The quantity steps of the price scale: every profit tier and bulk profit step.
 function steps(s){return [...new Set([1,...(s.profitMode==='dollars'?s.profitSteps:s.tiers).map(t=>t.min),s.smallOrderQty,s.ownerPriceMin,...s.india.markups.map(t=>t.min)])].filter(n=>n>=1).sort((a,b)=>a-b)}
 // best[m] = highest raw price for any quantity from m up to ownerPriceMin-1 (keeps small orders from going up).
 function liftTable(s,g,ids){const top=s.ownerPriceMin-1,best=new Array(top+2).fill(0);if(g)for(let m=top;m>=1;m--){const h=inhouseCost(s,g,m,ids)||indiaCost(s,g,m,ids);best[m]=Math.max(best[m+1],h?rawPrice(s,h.each,m,g):0)}return best}
 function setPrice(r,price,why){
  const was=r.price;r.price=price;r.profitEach=r2(price-r.costEach);r.marginPct=Math.round(100*r.profitEach/price);r.total=r2(price*r.qty);r.profit=r2(r.profitEach*r.qty);
  if(why){r.smoothed=true;r.smoothedFrom=was}
  if(r.bulk){r.bulk={...r.bulk,price,profitEach:r2(price-r.bulk.each-r.bulk.handling),youEach:r2(price-r.bulk.each),...(why?{formulaPrice:r.bulk.formulaPrice??was}:{})};r.tier={min:r.qty,margin:r.marginPct}}
  return r;
 }
 // Smooth scale: the price at qty is at least (price at the step below) minus maxStepDrop %, worked up step by step.
 // base(b) = the unsmoothed price at quantity b. Returns the floor for qty (0 = none).
 function scaleFloor(s,qty,base){
  const cut=num(s.maxStepDrop)/100;if(!(cut>0))return 0;
  let prev=0,floor=0;
  for(const b of steps(s)){if(b>=qty)break;const p=base(b);if(!(p>0))continue;const at=Math.min(prev||Infinity,Math.max(p,floor));prev=at;floor=roundUp(at*(1-cut),s.roundTo)}
  return prev?floor:0;
 }
 function quote(settings,garmentId,qty,ids,source='best',lift,opts={},baseAt){
  const s=settings&&settings.__normalized?settings:normalize(settings);
  const r=quoteBase(s,garmentId,qty,ids,source,lift,opts);if(!r||!(num(s.maxStepDrop)>0))return r;
  let base=baseAt;
  if(!base){const best=liftTable(s,r.garment,ids),top=s.ownerPriceMin-1;base=b=>quoteBase(s,garmentId,b,ids,source,b<=top?best[Math.min(b+1,top+1)]:undefined,opts)?.price||0}
  const f=scaleFloor(s,r.qty,base);
  return f>r.price?setPrice(r,f,'scale'):r;
 }
 function quoteBase(settings,garmentId,qty,ids,source='best',lift,opts={}){
  const s=settings&&settings.__normalized?settings:normalize(settings),g=s.garments.find(x=>x.id===garmentId);if(!g)return null;
  const q=Math.max(1,qty|0);
  // Your own cost (owner, Dec 11): for work you don't press from Ninja (Harsh, embroidery…), you type what you
  // pay per piece; the fair price is that cost + your handling fee + the profit for this order size.
  const own=Math.round(Math.min(10000,Math.max(0,num(opts.ownCost)))*100)/100;
  if(own>0){
   const handling=num(s.india.handlingEach),each=r2(own),price=rawPrice(s,r2(own+handling),q,g);
   const ownQ={source:'own',each,handling,profitEach:r2(price-own-handling),youEach:r2(price-own)};
   return {ownerPrice:true,suggested:true,needsPrice:false,own:ownQ,bulk:null,bulkHint:null,ups:s.ups,garment:g,qty:q,tier:{min:q,margin:Math.round(100*(price-each)/price)},cost:ownQ,costEach:each,price,profitEach:r2(price-each),marginPct:Math.round(100*(price-each)/price),total:r2(price*q),profit:r2((price-each)*q),inhouse:null,india:null,up2x:num(s.up2x),up3x:num(s.up3x)};
  }
  const here=inhouseCost(s,g,q,ids),away=indiaCost(s,g,q,ids);
  const auto=s.india.auto===true;
  // Ninja-only (auto off): the cost shown is making it yourself, unless "bulk supplier" is picked.
  const pick=source==='inhouse'?here:source==='india'?(auto?away:away||here):auto?[here,away].filter(Boolean).sort((a,b)=>a.each-b.each)[0]:here||away;
  const bulk=auto&&q>=s.ownerPriceMin&&source!=='inhouse'?bulkQuote(s,g,q,ids,opts):null;
  if(bulk){
   // 100+: priced from the bulk supplier's cost. The owner checks it and can type their own price.
   return {ownerPrice:true,suggested:true,needsPrice:false,bulk,bulkHint:bulk.base,ups:s.ups,garment:g,qty:q,tier:{min:q,margin:Math.round(100*(bulk.price-bulk.each)/bulk.price)},cost:bulk,costEach:bulk.each,price:bulk.price,profitEach:r2(bulk.price-bulk.each),marginPct:Math.round(100*(bulk.price-bulk.each)/bulk.price),total:r2(bulk.price*q),profit:r2((bulk.price-bulk.each)*q),inhouse:here,india:away,up2x:num(s.up2x),up3x:num(s.up3x)};
  }
  if(!pick)return null;
  // The customer's price is the same whoever makes it: it comes from the cost of making it here.
  // Who makes it only changes your cost and profit.
  const base=here||pick;
  const t=marginTier(s,q);
  // A bigger order never pays more per piece than a smaller one: when making more costs more
  // (for example a whole gang sheet instead of a shared one), the smaller order is raised to match.
  let price=rawPrice(s,base.each,q,g);
  if(lift!==undefined)price=Math.max(price,lift);
  else if(q<s.ownerPriceMin)for(let m=q+1;m<s.ownerPriceMin;m++){const h=inhouseCost(s,g,m,ids)||(away&&indiaCost(s,g,m,ids));if(h)price=Math.max(price,rawPrice(s,h.each,m,g))}
  // From ownerPriceMin pieces the owner can type their own price (for example when Harsh makes it).
  // With auto off the Ninja price is suggested, so a price is only required when there is no Ninja cost.
  const big=q>=s.ownerPriceMin;
  return {ownerPrice:big,needsPrice:big&&(auto||!here),suggested:big&&!auto&&!!here,bulk:null,bulkHint:num(g.india)>0?num(g.india):null,ups:s.ups,garment:g,qty:q,tier:t,cost:pick,costEach:pick.each,price,profitEach:r2(price-pick.each),marginPct:Math.round(100*(price-pick.each)/price),total:r2(price*q),profit:r2((price-pick.each)*q),inhouse:here,india:away,up2x:num(s.up2x),up3x:num(s.up3x)};
 }
 // Price sheet row for one garment: never more per shirt as the quantity goes up.
 function sheet(settings,garmentId,ids,qtys=QTYS){
  // Never lower a price below cost + minimum profit to keep the ladder going down:
  // instead a smaller quantity is raised to match the next bigger one.
  const s=normalize(settings),g=s.garments.find(x=>x.id===garmentId);
  // best[m] = highest raw price for any quantity from m up to ownerPriceMin-1 (computed once).
  const top=s.ownerPriceMin-1,best=liftTable(s,g,ids);
  Object.defineProperty(s,'__normalized',{value:true});
  const memo=new Map(),base=b=>{if(!memo.has(b))memo.set(b,quoteBase(s,garmentId,b,ids,'best',b<=top?best[Math.min(b+1,top+1)]:undefined)?.price||0);return memo.get(b)};
  const rows=qtys.map(q=>quote(s,garmentId,q,ids,'best',q<=top?best[Math.min(q+1,top+1)]:undefined,{},base)||{qty:q,missing:true});
  let next=0;
  for(let i=rows.length-1;i>=0;i--){const r=rows[i];if(r.missing)continue;
   if(r.price<next)setPrice(r,next);
   next=r.price}
  return rows.map(r=>{if(r.missing)return r;const q=r.qty;const mine=num(r.garment.my?.[q],0);if(mine>0){r.mine=mine;r.mineProfitEach=r2(mine-r.costEach);r.mineMarginPct=Math.round(100*(mine-r.costEach)/mine)}
   return r});
 }
 // Line items for an estimate/invoice. sizes: {S:2,M:5,XL:1,XXL:2,XXXL:1}. Prices: base, +2XL, +3XL and up.
 const SIZES=['S','M','L','XL','XXL','XXXL','XXXXL','XXXXXL'];
 const SIZE_TEXT={XXL:'2XL',XXXL:'3XL',XXXXL:'4XL',XXXXXL:'5XL'};
 // Inventory sizes come in many spellings ("Medium", "2XL", "xxl"). Map them to SIZES.
 const SIZE_ALIAS={S:'S',SM:'S',SMALL:'S',M:'M',MD:'M',MED:'M',MEDIUM:'M',L:'L',LG:'L',LARGE:'L',XL:'XL',XLARGE:'XL','X-LARGE':'XL',XXL:'XXL','2XL':'XXL','2X':'XXL',XXXL:'XXXL','3XL':'XXXL','3X':'XXXL',XXXXL:'XXXXL','4XL':'XXXXL','4X':'XXXXL',XXXXXL:'XXXXXL','5XL':'XXXXXL','5X':'XXXXXL'};
 function sizeKey(v){return SIZE_ALIAS[String(v||'').trim().toUpperCase().replace(/\s+/g,'')]||null}
 // Blanks to order for a job: what the sizes need minus what inventory already has.
 // stock: rows like {size, quantity} for the blank being used.
 function blankOrder(sizes,stock){
  const have={};for(const r of stock||[]){const k=sizeKey(r.size);if(k)have[k]=(have[k]||0)+Math.max(0,num(r.quantity)|0)}
  const rows=SIZES.map(z=>{const need=Math.max(0,sizes?.[z]|0),h=have[z]||0;return {size:z,need,have:h,order:Math.max(0,need-h),use:Math.min(need,h)}}).filter(r=>r.need>0);
  const sum=k=>rows.reduce((n,r)=>n+r[k],0);
  return {rows,need:sum('need'),have:sum('use'),order:sum('order')};
 }
 // price: the owner's own price per piece (used for 100+ orders); size add-ons still apply.
 // deal: a customer's special pricing (customerDeals entry). Size fees are separate lines, never discounted.
 function lineItems(settings,garmentId,sizes,ids,{design='',source='best',price=0,deco='dtf',shipping=0,ownCost=0,deal=null}={}){
  const s=normalize(settings),q=SIZES.reduce((n,z)=>n+Math.max(0,sizes?.[z]|0),0);if(!q)return null;
  const r=quote(s,garmentId,q,ids,source,undefined,{deco,shipping,ownCost});if(!r)return null;
  const places=placementsOf(s,ids).map(placeLabel).join(' + ')||'Blank',how=deco==='emb'?'Embroidery · ':'DTF · ';
  const g=r.garment,items=[],fees=[];let cost=0;const dp=num(price)>0?{price:r2(num(price)),special:false}:dealPrice(deal,g.id,r.price),base=dp.price;
  if(g.oneSize){items.push({name:g.name.slice(0,100),description:(how+places).slice(0,250),size:'One size',design:String(design).slice(0,250),quantity:q,unit_price:base});cost=q*r.costEach}
  else for(const z of SIZES){const n=Math.max(0,sizes?.[z]|0);if(!n)continue;
   const up=num(s.ups[z]);
   const extraBig={XXXXL:1.5,XXXXXL:3}[z]||0;
   // The bulk supplier charges about the same size fees, so bigger sizes cost you the add-on too.
   const blankUp=r.bulk||r.own?up:r.cost.source==='inhouse'?(z==='XXL'?num(g.cost2x,g.cost)-num(g.cost):['XXXL','XXXXL','XXXXXL'].includes(z)?num(g.cost3x,g.cost)-num(g.cost)+extraBig:0):0;
   items.push({name:g.name.slice(0,100),description:(how+places).slice(0,250),size:z,design:String(design).slice(0,250),quantity:n,unit_price:base});
   if(up>0)fees.push({name:(SIZE_TEXT[z]+' size fee').slice(0,100),description:'Added for bigger sizes',size:z,design:'',quantity:n,unit_price:r2(up),fee:true});
   cost+=n*(r.costEach+blankUp);
  }
  items.push(...fees);
  return {items,qty:q,quote:r,bulk:r.bulk,own:r.own||null,ownerSet:num(price)>0,special:dp.special?{how:dp.how,normal:r.price,price:base}:null,cost:r2(cost),subtotal:r2(items.reduce((n,x)=>n+x.quantity*x.unit_price,0))};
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
 // Discounts on a quote. lines: [{qty, unit}] at your normal prices (unit before any discount).
 // opts: {inPerson, inPersonPct (default 10), type: 'None'|'Percent'|'Fixed', value}.
 // In person: each unit is shown at the standard price (unit / (1 - pct)), then pct comes off,
 // so the customer pays your normal price. An extra discount comes off after that.
 function discountQuote(lines,opts={}){
  const pct=Math.min(50,Math.max(0,num(opts.inPersonPct,10))),inP=!!opts.inPerson&&pct>0;
  // Size-fee lines are never discounted: they keep their price and stay out of every discount.
  const out=(lines||[]).map(x=>({...x,unit:inP&&!isFeeLine(x)?r2(num(x.unit)/(1-pct/100)):r2(num(x.unit))}));
  const list=r2(out.reduce((n,x)=>n+num(x.qty)*x.unit,0)),normal=r2((lines||[]).reduce((n,x)=>n+num(x.qty)*num(x.unit),0));
  const feeTotal=r2(out.filter(isFeeLine).reduce((n,x)=>n+num(x.qty)*x.unit,0));
  const inPersonAmount=inP?r2(list-normal):0,after=r2(list-inPersonAmount),canOff=r2(after-feeTotal);
  const type=['Percent','Fixed'].includes(opts.type)?opts.type:'None',v=Math.max(0,num(opts.value));
  const extraAmount=type==='Percent'?r2(canOff*Math.min(100,v)/100):type==='Fixed'?r2(Math.min(v,canOff)):0;
  const total=r2(after-extraAmount),discountAmount=r2(inPersonAmount+extraAmount);
  const parts=[];if(inP)parts.push('In-person discount '+pct+'%');if(extraAmount>0)parts.push(type==='Percent'?'Discount '+Math.min(100,v)+'%':'Discount $'+extraAmount.toFixed(2));
  // For an invoice (one discount field): an extra % alone stays a percent; anything with the in-person
  // discount is saved as the exact dollar amount so the invoice total matches the quote to the cent.
  const invoice=discountAmount<=0?{discount_type:'None',discount_value:0,discount_amount:0}:!inP&&type==='Percent'&&!feeTotal?{discount_type:'Percent',discount_value:Math.min(100,v),discount_amount:extraAmount}:{discount_type:'Fixed',discount_value:discountAmount,discount_amount:discountAmount};
  return {lines:out,feeTotal,listSubtotal:list,normalSubtotal:normal,inPerson:inP,inPersonPct:pct,inPersonAmount,extraType:type,extraAmount,discountAmount,total,note:parts.join(' + '),invoice};
 }
 // Garment search: words can match name, brand, style or category ("gildan hoodie", "18500", "polo").
 function findGarments(settings,text){
  const s=normalize(settings),words=String(text||'').toLowerCase().split(/\s+/).filter(Boolean);
  return s.garments.filter(g=>{const hay=[g.name,g.brand,g.style,g.cat].join(' ').toLowerCase();return words.every(w=>hay.includes(w))});
 }
 const categories=settings=>[...new Set(normalize(settings).garments.map(g=>g.cat))];
 const api=Object.freeze({DEFAULTS,dealFor,dealPrice,isFeeLine,docDiscount,cleanDeals,profitFor,isFleece,discountQuote,findGarments,categories,QTYS,SIZES,normalize,sheetLength,cheapestSheets,inhouseCost,indiaCost,bulkQuote,quote,steps,sheet,lineItems,profitReport,roundUp,sizeKey,blankOrder,placementsOf,placeLabel});
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PersenPricing=api;
})(typeof window!=='undefined'?window:globalThis);
