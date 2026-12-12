'use strict';
// Quick Quote price math, owner settings rules, and the server copy of the settings rules.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const M=require('../pos-settings-model.js'),Q=require('../quick-quote.js'),P=require('../pricing.js');

test('server keeps an identical copy of the settings rules',()=>{
 assert.equal(fs.readFileSync('pos/pos-settings-model.js','utf8'),fs.readFileSync('supabase/functions/_shared/pos-settings-model.js','utf8'));
 assert.match(fs.readFileSync('pos/build-pages.mjs','utf8'),/pos-settings-model\.js/);
});

test('the POS uses the same pricing engine file as Command Center',()=>{
 const cc='/tmp/claude-0/s/743036348026/scratchpad/cc/pricing.js';
 if(fs.existsSync(cc))assert.equal(fs.readFileSync('pos/pricing.js','utf8'),fs.readFileSync(cc,'utf8'));
 for(const k of ['normalize','quote','sheet','lineItems','placementsOf','placeLabel','SIZES'])assert.ok(P[k],k);
});

test('settings defaults and clean-up',()=>{
 assert.deepEqual(M.normalizeSettings(null),{version:1,quickAmounts:[5,10,15,20,25,45],discounts:[5,10,15],autoLockMinutes:2,quickQuote:{enabled:true,quantities:[1,6,12,24,48,100]},features:{estimates:true,invoices:true,preorders:true}});
 const s=M.normalizeSettings({quickAmounts:['$12.50','5','5','-3','abc',20000],discounts:['10%',150,0,25],autoLockMinutes:99,quickQuote:{enabled:false,quantities:[]},features:{invoices:false,preorders:'no'}});
 assert.deepEqual(s.quickAmounts,[5,12.5]);
 assert.deepEqual(s.discounts,[10,25]);
 assert.equal(s.autoLockMinutes,2);
 assert.deepEqual(s.quickQuote,{enabled:false,quantities:[1,6,12,24,48,100]});
 assert.deepEqual(s.features,{estimates:true,invoices:false,preorders:true});
 assert.deepEqual(M.normalizeSettings({quickAmounts:[]}).quickAmounts,[],'no quick amounts is allowed');
 assert.equal(M.normalizeSettings({quickAmounts:[1,2,3,4,5,6,7,8,9,10]}).quickAmounts.length,8);
 assert.equal(M.normalizeSettings({autoLockMinutes:15}).autoLockMinutes,15);
});

test('settings and price-list checks refuse bad input',()=>{
 assert.throws(()=>M.validateSettings('x'),/object/);
 assert.throws(()=>M.validateSettings({quickAmounts:'x'.repeat(9000)}),/too large/);
 assert.throws(()=>M.validatePricing([]),/object/);
 assert.throws(()=>M.validatePricing({garments:[{cost:3}]}),/name/);
 assert.throws(()=>M.validatePricing({garments:[{name:'Tee',cost:-1}]}),/between/);
 assert.throws(()=>M.validatePricing({tiers:'x'}),/tiers/);
 assert.throws(()=>M.validatePricing({garments:Array.from({length:81},(_,i)=>({name:'G'+i}))}),/garments/);
 assert.deepEqual(M.validatePricing({garments:[{name:'Tee',cost:4.5}]}),{garments:[{name:'Tee',cost:4.5}]});
 for(const ok of ['1234','63712000'])assert.ok(M.PIN.test(ok));
 for(const bad of ['123','123456789','12a4',' 1234'])assert.equal(M.PIN.test(bad),false);
});

test('Quick Quote: tee, full front + full back, 12 shirts',()=>{
 const r=Q.compute({pricing:null,garmentId:'tee',spots:{front:'front-full',back:'back'},qty:12});
 assert.equal(r.error,undefined);
 // Dollar profit (Dec 11): cost + $5.50 a shirt at 12 pieces. Every price comes from the Ninja cost, 100 too.
 assert.equal(r.each,18.5);assert.equal(r.total,222);
 assert.equal(r.costEach,12.99);assert.equal(r.marginPct,30);
 assert.deepEqual(r.ladder.map(x=>[x.qty,x.price]),[[1,22.5],[6,21],[12,18.5],[24,17],[48,16],[100,15.5]]);
 const lines=Q.cartLines(r);
 assert.equal(lines.length,1);assert.equal(lines[0].qty,12);assert.equal(lines[0].unit_cents,1850);
});

test('Quick Quote: price per shirt never goes up with more shirts',()=>{
 for(const g of ['tee','hoodie']){let prev=Infinity;
  for(const n of [1,2,5,6,7,11,12,13,23,24,47,48,99,100,250]){const r=Q.compute({pricing:null,garmentId:g,spots:{front:'front-full'},qty:n});assert.ok(r.each<=prev,g+' '+n+' '+r.each+'>'+prev);prev=r.each}
 }
});

test('Quick Quote: sizes become separate cart lines by price; totals agree',()=>{
 const r=Q.compute({pricing:null,garmentId:'hoodie',spots:{front:'front-full'},sizes:{S:2,M:3,XXL:2,XXXL:1}});
 assert.equal(r.qty,8);assert.equal(r.sized,true);
 const lines=Q.cartLines(r);
 assert.equal(lines.length,3);
 const cents=lines.reduce((n,x)=>n+x.qty*x.unit_cents,0);
 assert.equal(cents,Math.round(r.total*100));
 assert.ok(lines.every(x=>x.name.length<=120&&x.qty>=1&&x.qty<=999&&Number.isInteger(x.unit_cents)&&x.unit_cents>0));
 const est=Q.estimateItems(r);
 assert.equal(est.reduce((n,x)=>n+x.qty*x.unit_cents,0),cents);
});

test('Quick Quote: custom sizes, too-big prints, and safe printouts',()=>{
 const ok=Q.compute({pricing:null,garmentId:'tee',spots:{front:'custom'},custom:{front:{w:10,h:12}},qty:24});
 assert.equal(ok.error,undefined);assert.match(ok.places,/10"×12"/);
 const big=Q.compute({pricing:null,garmentId:'tee',spots:{front:'custom'},custom:{front:{w:30,h:30}},qty:24});
 assert.match(big.error,/does not fit/);
 assert.deepEqual(Q.cartLines(big),[]);
 const html=Q.quoteHtml(ok,'<script>alert(1)</script>');
 assert.doesNotMatch(html,/<script>/);assert.match(html,/&lt;script&gt;/);
 assert.match(html,/This is a quote, not a bill/);
 // 100+ pieces (default): priced from the Ninja cost like everything else; the owner can type their own price.
 const sug=Q.compute({pricing:null,garmentId:'tee',spots:{front:'front-full'},qty:2500});
 assert.equal(sug.needsPrice,undefined);assert.equal(sug.each,10.5);assert.equal(sug.bulk,null);assert.equal(sug.suggested,10.5);
 const crew=Q.compute({pricing:null,garmentId:'crew',spots:{front:'front-full'},qty:2500});
 assert.equal(crew.needsPrice,undefined);assert.equal(crew.each,25.5);
 // With Harsh suggestions turned on: suggested from Harsh's price; with no Harsh price, the owner types one.
 const H={india:{auto:true}};
 const hs=Q.compute({pricing:H,garmentId:'tee',spots:{front:'front-full'},qty:2500});
 assert.equal(hs.each,11);assert.equal(hs.bulk.markupPct,12);
 const ask=Q.compute({pricing:H,garmentId:'crew',spots:{front:'front-full'},qty:2500});
 assert.equal(ask.needsPrice,true);assert.deepEqual(Q.cartLines(ask),[]);
 const big2=Q.compute({pricing:null,garmentId:'tee',spots:{front:'front-full'},qty:2500,ownerPrice:9});
 assert.equal(big2.each,9);
 assert.ok(Q.cartLines(big2).every(x=>x.qty<=999),'lines are split to stay within the 999 limit');
 assert.equal(Q.cartLines(big2).reduce((n,x)=>n+x.qty,0),2500);
});

test('Quick Quote uses the owner price list when there is one',()=>{
 const mine=P.normalize(null);mine.garments=mine.garments.map(g=>g.id==='tee'?{...g,cost:g.cost+2}:g);
 const a=Q.compute({pricing:null,garmentId:'tee',spots:{front:'front-full'},qty:24});
 const b=Q.compute({pricing:mine,garmentId:'tee',spots:{front:'front-full'},qty:24});
 assert.ok(b.costEach>a.costEach);assert.ok(b.each>=a.each);
});

test('register only lets an owner shift put Quick Quote prices on a sale',()=>{
 const js=fs.readFileSync('pos/register.js','utf8');
 const fn=js.slice(js.indexOf('function addQuoteLines('),js.indexOf('function openQuickQuote('));
 for(const rule of ['canUseRegister',"employeeMode==='inventory'","activeStaffRole()!=='owner'",'checkout||pendingCash',"service:'Custom Printing'",'stock_id:null'])assert.ok(fn.includes(rule),'missing '+rule);
});

test('Settings page saves only with a PIN and never stores it',()=>{
 const js=fs.readFileSync('pos/settings.js','utf8'),client=fs.readFileSync('pos/pos-settings.js','utf8');
 assert.match(js,/M\.PIN\.test\(pin\)/);
 assert.doesNotMatch(js+client,/localStorage\.setItem\([^)]*pin/i);
 assert.doesNotMatch(js+client,/63712/);
 assert.match(fs.readFileSync('pos/build-pages.mjs','utf8'),/'\/settings\.html'/);
});

test('Christmas pre-orders: catalog keeps sold-out sizes, items match the invoice editor rules',()=>{
 const PP=require('../preorder-picker.js');
 const rows=[
  {id:'a1',name:'Christmas Hoodie',color:'Red',size:'M',quantity:0,price_cents:4500},
  {id:'a2',name:'Christmas Hoodie',color:'Red',size:'S',quantity:3,price_cents:4500},
  {id:'a3',name:'Christmas Hoodie',color:'Red',size:'2XL',quantity:0,price_cents:4800},
  {id:'b1',name:'Tee',color:'',size:'L',quantity:5,price_cents:2500},
  {id:'x',name:'No price',size:'M',quantity:1,price_cents:0}];
 const cat=PP.catalog(rows);
 assert.deepEqual(cat.map(p=>p.name),['Christmas Hoodie','Tee'],'sold-out products first, unpriced left out');
 assert.deepEqual(cat[0].variants.map(v=>v.size),['S','M','2XL']);
 assert.equal(cat[0].soldOut,2);assert.equal(cat[0].from_cents,4500);
 const list=PP.items(cat[0],{a1:2,a3:1,a2:0},'by Dec 20');
 assert.equal(list.length,2);
 assert.deepEqual(list.map(x=>[x.size,x.qty,x.unit_cents]),[['Red / M',2,4500],['Red / 2XL',1,4800]]);
 assert.match(list[0].name,/^Christmas pre-order · Christmas Hoodie$/);
 assert.match(list[0].description,/sold out now.*by Dec 20/);
 assert.equal(PP.total(list),13800);
 assert.ok(list.every(x=>x.name.length<=160&&x.description.length<=300&&x.size.length<=80&&x.qty>=1&&x.qty<=999));
 assert.equal(PP.items(cat[0],{a1:5000})[0].qty,999);
 assert.deepEqual(PP.items(null,{}),[]);
 const sw=fs.readFileSync('pos/swivel-mode.js','utf8');
 // Christmas pre-orders were taken off the register (Dec 12): the tile now starts a register order.
 assert.ok(!sw.includes('PersenPOSPreorderPicker'));
 assert.ok(sw.includes("orders.open({onSaved:")&&sw.includes("featureOn('preorder')"));
 assert.ok(!fs.readFileSync('pos/register.html','utf8').includes('preorder-picker.js'));
});

test('Quick Quote: size add-ons up to 5XL, one-size items, and garment search',()=>{
 const r=Q.compute({pricing:null,garmentId:'g5000',spots:{front:'front-full'},sizes:{M:2,XXL:1,XXXL:1,XXXXL:1,XXXXXL:1}});
 const by=Object.fromEntries(r.lines.map(x=>[x.size,x.unit]));
 assert.equal(by['2XL']-by.M,2.5);assert.equal(by['3XL']-by.M,4);assert.equal(by['4XL']-by.M,5.5);assert.equal(by['5XL']-by.M,7);
 assert.match(Q.upsText(r.ups),/2XL \+\$2\.50 · 3XL \+\$4\.00 · 4XL \+\$5\.50 · 5XL \+\$7\.00/);
 const hat=Q.compute({pricing:null,garmentId:'r112',spots:{front:'front'},qty:24,sizes:{XXL:3}});
 assert.equal(hat.sized,false,'hats ignore sizes');assert.equal(hat.qty,24);
 assert.ok(P.findGarments(null,'gildan hoodie').some(g=>g.id==='g18500'));
 assert.ok(P.findGarments(null,'polo').length>=4);
 const r100=Q.compute({pricing:null,garmentId:'hoodie',spots:{front:'front-full'},sizes:{M:100,XXL:10},ownerPrice:16});
 const by2=Object.fromEntries(r100.lines.map(x=>[x.size,x.unit]));
 assert.equal(by2.M,16);assert.equal(by2['2XL'],18.5);assert.equal(r100.bulkHint,12);
 // Default: an embroidery order still gets the Ninja-based price (the owner types theirs for Harsh), named Embroidery.
 const embN=Q.compute({pricing:null,garmentId:'hoodie',spots:{front:'front-full'},sizes:{M:100,XXL:10},deco:'emb'});
 assert.deepEqual(embN.lines.map(x=>[x.size,x.unit]),[['M',31],['2XL',33.5]]);
 // Owner types what an embroidered hoodie costs them ($17): fair price = 17 + 1.50 handling + $3.50 profit (100+) + $8 hoodie = $30.
 const own=Q.compute({pricing:null,garmentId:'g18500',spots:{front:'front'},sizes:{M:100,XXL:10},deco:'emb',ownCost:17});
 assert.deepEqual(own.lines.map(x=>[x.size,x.unit]),[['M',30],['2XL',32.5]]);assert.equal(own.own.youEach,13);
 // Under 100 the owner can also type a price to charge.
 assert.equal(Q.compute({pricing:null,garmentId:'g18500',spots:{front:'front'},qty:24,ownerPrice:30,ownerAny:true}).each,30);
 assert.notEqual(Q.compute({pricing:null,garmentId:'g18500',spots:{front:'front'},qty:24,ownerPrice:30}).each,30,'cashiers can\'t change prices under 100');assert.match(embN.lines[0].description,/^Embroidery/);
 // Harsh suggestions on, embroidery with real shipping ($110 for 110 = $1 each): (17 + 1 + 1.50) × 1.25 × 1.15 hoodie raise = 28.03 → 28.50.
 const emb=Q.compute({pricing:{india:{auto:true}},garmentId:'hoodie',spots:{front:'front-full'},sizes:{M:100,XXL:10},deco:'emb',shipping:110});
 assert.deepEqual(emb.lines.map(x=>[x.size,x.unit]),[['M',28.5],['2XL',31]]);
 assert.match(emb.lines[0].description,/^Embroidery/);assert.equal(emb.bulk.youEach,10.5);
 assert.equal(Q.cartLines(emb).reduce((n,x)=>n+x.qty*x.unit_cents,0),Math.round(emb.pay*100));
});

test('POS no longer offers estimates or invoices (pre-orders stay)',()=>{
 const sw=fs.readFileSync('pos/swivel-mode.js','utf8'),reg=fs.readFileSync('pos/register.js','utf8'),st=fs.readFileSync('pos/settings.html','utf8');
 assert.match(sw,/id="employee-home-estimate" type="button" disabled hidden/);
 assert.match(sw,/id="employee-home-invoice" type="button" disabled hidden/);
 assert.doesNotMatch(sw,/id="employee-home-preorder"[^>]*hidden/);
 assert.doesNotMatch(reg,/makeEstimate:/);
 assert.doesNotMatch(st,/set-f-estimates|set-f-invoices/);assert.match(st,/set-f-preorders/);
});

test('Quick Quote discounts: in-person and extra discounts; the sale total always equals the quote',()=>{
 const a=Q.compute({pricing:null,garmentId:'tee',spots:{front:'front-full'},qty:12,discount:{inPerson:true}});
 assert.equal(a.pay,a.total,'in person: customer pays the normal price');assert.ok(a.dq.listSubtotal>a.total);
 const html=Q.quoteHtml(a,'');assert.match(html,/Standard price/);assert.match(html,/In-person discount \(10%\)/);
 for(const d of [{type:'Fixed',value:20},{inPerson:true,type:'Percent',value:7},{type:'Percent',value:15}]){
  const r=Q.compute({pricing:null,garmentId:'hoodie',spots:{front:'front-full'},sizes:{S:3,M:5,XXL:2,XXXXXL:1},discount:d});
  assert.equal(Q.cartLines(r).reduce((n,x)=>n+x.qty*x.unit_cents,0),Math.round(r.pay*100),JSON.stringify(d));
 }
});
