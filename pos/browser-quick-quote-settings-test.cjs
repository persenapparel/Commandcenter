/* Quick Quote + owner Settings page, in a real browser. LOCAL MOCK DATA ONLY: the fake Supabase
   transport stands in for the database and the pos-settings function; nothing live is called. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve('pos-dist'),types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(root+path.sep)){res.writeHead(403).end();return}fs.readFile(file,(e,buf)=>e?res.writeHead(404).end():res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(buf))});
const shots=process.env.QQ_SHOTS||'';
const step=async(name,fn)=>{try{await fn();console.log('PASS',name)}catch(e){console.error('FAIL',name,e.stack||e);process.exitCode=1;throw e}};
const txt=async(p,s,t,timeout=11000)=>p.waitForFunction(({s,t})=>String(document.querySelector(s)?.textContent||'').includes(t),{s,t},{timeout});
const visible=async(p,s,timeout=11000)=>p.waitForFunction(s=>{const e=document.querySelector(s);return e&&!e.hidden&&e.getClientRects().length>0},s,{timeout});
// Fake pos-settings edge function. Test PIN 2468 only; the real PIN is checked on the server.
const FAKE_FUNCTIONS=`(function(){const make=window.supabase.createClient;window.supabase={createClient:(...a)=>{const db=make(...a);
 db.functions={invoke:async(name,{body}={})=>{const t=window.__POS_TEST_DB,s=t.get();s.calls=(s.calls||[]).concat([{name,action:body&&body.action}]);
  if(name!=='pos-settings'){t.set(s);return {data:null,error:{message:'not found'}}}
  if(body.action==='pricing'){t.set(s);return {data:{ok:true,settings:s.pricing||null,updated_at:null},error:null}}
  if(body.action==='save'){if(body.pin!=='2468'){t.set(s);return {data:null,error:{message:'Edge Function returned a non-2xx status code',context:{json:async()=>({ok:false,error:'Wrong PIN.'})}}}}
   if(body.pricing)s.pricing=body.pricing;
   if(body.register){const row=s.tables.site_content.find(r=>r.key==='pos_settings_v1');const value=JSON.stringify(body.register);if(row)row.value=value;else s.tables.site_content.push({key:'pos_settings_v1',value,updated_at:new Date().toISOString()})}
   t.set(s);return {data:{ok:true,register:body.register||null},error:null}}
  return {data:null,error:{message:'bad action'}}}};return db}}})();`;
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const localUrl='http://127.0.0.1:'+server.address().port+'/',url='https://persen-pos-staging.pages.dev/';
 const browser=await chromium.launch({headless:true});
 const ctx=await browser.newContext({viewport:{width:1180,height:820}});
 ctx.setDefaultTimeout(6000);
 await ctx.addInitScript({path:'pos/test-fake-supabase.js'});
 await ctx.addInitScript({content:FAKE_FUNCTIONS+"window.confirm=()=>true;"});
 await ctx.route('**/*',async r=>{
  if(r.request().url().startsWith(url)){const response=await ctx.request.get(localUrl+r.request().url().slice(url.length));return r.fulfill({response})}
  return r.fulfill({status:200,contentType:'application/javascript',body:''});
 });
 const errors=[];
 try{
  const cashier=await ctx.newPage();cashier.on('pageerror',e=>errors.push('register: '+e.message));
  await step('Owner shift sees the Quick Quote tile on Employee Home',async()=>{
   await cashier.goto(url+'register.html');
   await visible(cashier,'#register-launch');
   if(!await cashier.locator('#swivel-shift-dialog').isVisible()){
    await cashier.waitForFunction(()=>!document.getElementById('open-register').disabled,null,{timeout:11000}).catch(()=>{});
    if(!await cashier.locator('#open-register').isDisabled())await cashier.locator('#open-register').click();
    else{await cashier.locator('#setup-event-launch').click();await visible(cashier,'#event-setup-dialog');await cashier.locator('#save-event-selection').click()}
   }
   await visible(cashier,'#swivel-badge');
   await cashier.locator('#swivel-badge').fill('TEST-BADGE-ONLY-0001');
   await cashier.locator('#swivel-pin').fill('654321');await cashier.locator('#swivel-shift-submit').click();
   await visible(cashier,'#employee-home');
   assert.equal(await cashier.locator('#employee-home-quote').isDisabled(),false);
   if(shots)await cashier.screenshot({path:shots+'/qq-1-home.png'});
  });
  await step('Quick Quote prices a tee with front and back prints from the price list',async()=>{
   await cashier.locator('#employee-home-quote').click();
   await visible(cashier,'dialog.qq-dialog[open]');
   await cashier.locator('.qq-dialog [data-qq="garments"] button',{hasText:'T-shirt'}).first().click().catch(()=>{});
   const front=cashier.locator('.qq-dialog select[aria-label="Front print size"]'),back=cashier.locator('.qq-dialog select[aria-label="Back print size"]');
   const fOpts=await front.locator('option').evaluateAll(o=>o.map(x=>[x.value,x.textContent]));
   const bOpts=await back.locator('option').evaluateAll(o=>o.map(x=>[x.value,x.textContent]));
   assert.ok(fOpts.length>2&&bOpts.length>2,'print sizes listed');
   await front.selectOption(fOpts.find(o=>/full/i.test(o[1]))?.[0]||fOpts[1][0]);
   await back.selectOption(bOpts.find(o=>/full/i.test(o[1]))?.[0]||bOpts[1][0]);
   await cashier.locator('.qq-dialog [data-qq="qchips"] button',{hasText:/^12$/}).click();
   await txt(cashier,'.qq-dialog [data-qq="total-label"]','Total for 12');
   const each=await cashier.locator('.qq-dialog [data-qq="each"]').textContent(),total=await cashier.locator('.qq-dialog [data-qq="total"]').textContent();
   assert.match(each,/^\$\d+\.\d\d$/);assert.match(total,/^\$\d+\.\d\d$/);
   assert.equal(Number(total.slice(1)),Math.round(Number(each.slice(1))*12*100)/100);
   assert.match(await cashier.locator('.qq-dialog [data-qq="owner"]').textContent(),/Owner only: your cost/);
   assert.ok(await cashier.locator('.qq-dialog .qq-ladder .qq-step').count()>=4,'price ladder shown');
   // Custom size that is too big shows a clear message instead of a price.
   await front.selectOption('custom');
   await cashier.locator('.qq-dialog input[aria-label="Front width in inches"]').fill('30');
   await cashier.locator('.qq-dialog input[aria-label="Front height in inches"]').fill('30');
   await visible(cashier,'.qq-dialog [data-qq="error"]');
   assert.equal(await cashier.locator('.qq-dialog [data-qq="add"]').isDisabled(),true);
   await cashier.locator('.qq-dialog input[aria-label="Front width in inches"]').fill('10');
   await cashier.locator('.qq-dialog input[aria-label="Front height in inches"]').fill('12');
   await cashier.waitForFunction(()=>document.querySelector('.qq-dialog [data-qq="error"]').hidden);
   if(shots)await cashier.screenshot({path:shots+'/qq-2-quote.png'});
   console.log('  quote:',each,'each,',await cashier.locator('.qq-dialog [data-qq="total"]').textContent(),'total');
  });
  await step('100+ pieces: priced from the Ninja cost; owner can type their own price for a Harsh order',async()=>{
   await cashier.locator('.qq-dialog [data-qq="qchips"] button',{hasText:/^100\+?$/}).click();
   await visible(cashier,'.qq-dialog [data-qq="mine"]');
   await txt(cashier,'.qq-dialog [data-qq="mine-hint"]','Ninja cost');
   const hint=await cashier.locator('.qq-dialog [data-qq="mine-hint"]').textContent(),sug=hint.match(/Suggested (\$\d+\.\d\d) each/)[1];
   assert.equal(await cashier.locator('.qq-dialog [data-qq="each"]').textContent(),sug);
   assert.equal(await cashier.locator('.qq-dialog [data-qq="ship"]').isVisible(),false,'no Harsh shipping box when suggestions are off');
   assert.equal(await cashier.locator('.qq-dialog [data-qq="add"]').isDisabled(),false);
   if(shots)await cashier.screenshot({path:shots+'/qq-4-bulk.png'});
   await cashier.locator('.qq-dialog [data-qq="mine-price"]').fill('15');
   await txt(cashier,'.qq-dialog [data-qq="each"]','$15.00');
   await cashier.locator('.qq-dialog [data-qq="mine-price"]').fill('');
  });
  await step('Owner types what an outside job costs them; the fair price is worked out',async()=>{
   await cashier.locator('.qq-dialog [data-qq="qchips"] button',{hasText:/^24\+?$/}).click();
   await visible(cashier,'.qq-dialog [data-qq="own-cost"]');
   await cashier.locator('.qq-dialog [data-qq="own-cost"]').fill('9');
   // basic tee: 9 + 1.50 handling + 4.50 profit (24+) = $15.00
   await txt(cashier,'.qq-dialog [data-qq="each"]','$15.00');
   await txt(cashier,'.qq-dialog [data-qq="mine-hint"]','your cost $9.00 + your handling $1.50 + profit $4.50');
   if(shots)await cashier.screenshot({path:shots+'/qq-5-own-cost.png'});
   await cashier.locator('.qq-dialog [data-qq="own-cost"]').fill('');
   await cashier.locator('.qq-dialog [data-qq="qchips"] button',{hasText:/^12\+?$/}).click();
  });
  await step('Sizes split into cart lines; Add to sale goes to Sales with custom printing lines',async()=>{
   await cashier.locator('.qq-dialog [data-qq="toggle-sizes"]').click();
   const inputs=cashier.locator('.qq-dialog [data-qq="sizes"] input');
   assert.ok(await inputs.count()>=6);
   await inputs.nth(1).fill('4');await inputs.nth(2).fill('4');await inputs.nth(4).fill('2');
   await txt(cashier,'.qq-dialog [data-qq="total-label"]','Total for 10');
   const total=await cashier.locator('.qq-dialog [data-qq="total"]').textContent();
   await cashier.locator('.qq-dialog [data-qq="add"]').click();
   await cashier.waitForFunction(()=>!document.querySelector('dialog.qq-dialog')?.open);
   await cashier.waitForFunction(()=>document.getElementById('employee-home')?.hidden===true);
   const cartText=await cashier.locator('#cart').innerText();
   assert.match(cartText,/T-shirt · .*\(M, L\)/);assert.match(cartText,/T-shirt · .*\(2XL\)/);
   assert.ok((await cashier.locator('body').innerText()).includes(total),'cart total '+total);
   if(shots)await cashier.screenshot({path:shots+'/qq-3-cart.png'});
  });
  await step('Quick Quote button on the sales screen opens the same screen',async()=>{
   await visible(cashier,'#open-quick-quote');
   await cashier.locator('#open-quick-quote').click();
   await visible(cashier,'dialog.qq-dialog[open]');
   await cashier.keyboard.press('Escape');
   await cashier.waitForFunction(()=>!document.querySelector('dialog.qq-dialog')?.open);
  });
  const st=await ctx.newPage();st.on('pageerror',e=>errors.push('settings: '+e.message));
  await step('Settings page loads for the owner with current settings',async()=>{
   await st.goto(url+'settings.html');
   await txt(st,'#notice','Ready.');
   assert.equal(await st.locator('#set-amounts').inputValue(),'5, 10, 15, 20, 25, 45');
   assert.equal(await st.locator('#set-lock').inputValue(),'2');
   assert.equal(await st.locator('#savebar').isVisible(),false,'no unsaved-changes bar before any change');
   assert.equal(await st.locator('#auth').isVisible(),false,'sign-in form hidden when signed in');
   assert.ok(await st.locator('#ed-garments tbody tr').count()>=3,'garment rows');
   assert.ok((await st.locator('#pv-sheet').innerText()).length>20,'preview sheet');
   if(shots)await st.screenshot({path:shots+'/st-1-settings.png',fullPage:true});
  });
  await step('Wrong PIN saves nothing; right PIN saves register settings and prices',async()=>{
   await st.locator('#set-amounts').fill('5, 12.5, 30');
   await st.locator('#set-lock').selectOption('5');
   await st.locator('#set-f-preorders').uncheck();
   const firstCost=st.locator('#ed-garments tbody tr').first().locator('input[type=number]').first();
   await firstCost.fill('4.25');
   await visible(st,'#savebar');
   await st.locator('#save').click();
   await visible(st,'#pin-dialog[open]');
   await st.locator('#pin-input').fill('1111');await st.locator('#pin-ok').click();
   await txt(st,'#pin-error','Wrong PIN.');
   let db=await st.evaluate(()=>__POS_TEST_DB.get());
   assert.equal(db.tables.site_content.length,0);assert.equal(db.pricing,undefined);
   await st.locator('#pin-input').fill('2468');await st.locator('#pin-ok').click();
   await txt(st,'#notice','Saved.');
   await st.waitForFunction(()=>document.getElementById('savebar').hidden);
   assert.equal(await st.locator('#savebar').isVisible(),false);
   db=await st.evaluate(()=>__POS_TEST_DB.get());
   const reg=JSON.parse(db.tables.site_content.find(r=>r.key==='pos_settings_v1').value);
   assert.deepEqual(reg.quickAmounts,[5,12.5,30]);assert.equal(reg.autoLockMinutes,5);assert.equal(reg.features.preorders,false);
   assert.ok(db.pricing&&Array.isArray(db.pricing.garments));
   assert.ok(db.pricing.garments.some(g=>Number(g.cost)===4.25),'garment cost saved');
  });
  await step('Register picks up the new buttons and lock time after reload',async()=>{
   await cashier.reload();
   await cashier.waitForFunction(()=>[...document.querySelectorAll('#quick-amounts button')].map(b=>b.textContent).join('|')==='+$5|+$12.50|+$30|Other amount',null,{timeout:11000});
   const disc=await cashier.locator('.discount button').evaluateAll(n=>n.map(b=>b.textContent));
   assert.deepEqual(disc,['None','5%','10%','15%']);
  });
  await step('Register order: ship adds $8.95, needs phone + email, Christmas preorders gone',async()=>{
   await cashier.reload();
   await cashier.waitForFunction(()=>!!window.PersenPOSOrders&&!!window.PersenPOSRegister);
   assert.equal(await cashier.evaluate(()=>typeof window.PersenPOSPreorderPicker),'undefined','Christmas pre-order picker no longer loads');
   assert.doesNotMatch(await cashier.locator('body').innerText(),/Christmas Preorders/);
   await visible(cashier,'#register-launch');
   if(!await cashier.locator('#swivel-shift-dialog').isVisible()){
    await cashier.waitForFunction(()=>!document.getElementById('open-register').disabled,null,{timeout:11000}).catch(()=>{});
    if(!await cashier.locator('#open-register').isDisabled())await cashier.locator('#open-register').click();
    else{await cashier.locator('#setup-event-launch').click();await visible(cashier,'#event-setup-dialog');await cashier.locator('#save-event-selection').click()}
   }
   await visible(cashier,'#swivel-badge');
   await cashier.locator('#swivel-badge').fill('TEST-BADGE-ONLY-0001');
   await cashier.locator('#swivel-pin').fill('654321');await cashier.locator('#swivel-shift-submit').click();
   await visible(cashier,'#employee-home');
   assert.match(await cashier.locator('#employee-home-preorder').innerText(),/Order · Pickup or Ship/);
   assert.equal(await cashier.locator('#employee-home-preorder').isDisabled(),true,'Orders switch was turned off in Settings above');
   await cashier.locator('#employee-home-sales').click();
   await visible(cashier,'#cart');
   await cashier.evaluate(()=>window.PersenPOSOrders.open({}));
   await visible(cashier,'dialog.order-dialog[open]');
   await cashier.locator('.order-dialog input[value="shipping"]').check();
   await cashier.locator('.order-dialog [name="name"]').fill('Test Customer');
   await cashier.locator('.order-dialog button[type="submit"]').click();
   await txt(cashier,'.order-dialog .order-error','Enter a phone number.');
   await cashier.locator('.order-dialog [name="phone"]').fill('631-555-0100');
   await cashier.locator('.order-dialog button[type="submit"]').click();
   await txt(cashier,'.order-dialog .order-error','Enter an email address.');
   await cashier.locator('.order-dialog [name="email"]').fill('customer@example.com');
   await cashier.locator('.order-dialog [name="street"]').fill('12 Main Street');
   await cashier.locator('.order-dialog [name="city"]').fill('Islip');
   await cashier.locator('.order-dialog [name="state"]').selectOption('NY');
   await cashier.locator('.order-dialog [name="zip"]').fill('11751');
   if(shots)await cashier.screenshot({path:shots+'/order-1-details.png'});
   await cashier.locator('.order-dialog button[type="submit"]').click();
   await cashier.waitForFunction(()=>!document.querySelector('dialog.order-dialog[open]'));
   await visible(cashier,'#order-banner');
   await txt(cashier,'#order-banner','Order · Ship ($8.95 added)');
   const ship=await cashier.evaluate(()=>window.PersenPOSOrders.current());
   assert.equal(ship.fulfillment,'shipping');assert.equal(ship.phone,'631-555-0100');
   assert.match(await cashier.locator('#cart').innerText(),/Shipping/);
   // switching to pickup takes the shipping charge back off
   await cashier.evaluate(()=>window.PersenPOSOrders.open({}));
   await cashier.locator('.order-dialog input[value="pickup"]').check();
   await cashier.locator('.order-dialog button[type="submit"]').click();
   await txt(cashier,'#order-banner','Order · Pickup');
   assert.doesNotMatch(await cashier.locator('#cart').innerText(),/Shipping/);
   await cashier.locator('#order-banner button',{hasText:'Not an order'}).click();
   assert.equal(await cashier.locator('#order-banner').isHidden(),true);
   assert.equal(await cashier.evaluate(()=>window.PersenPOSOrders.current()),null);
   // After payment: the order is saved with a number that prints on the receipt.
   await cashier.evaluate(()=>window.PersenPOSOrders.open({}));
   for(const [k,v] of [['name','Pat Pickup'],['phone','(631) 555-0199'],['email','pat@example.com']])await cashier.locator('.order-dialog [name="'+k+'"]').fill(v);
   await cashier.locator('.order-dialog button[type="submit"]').click();
   const saleId=await cashier.evaluate(()=>{const db=__POS_TEST_DB.get();const id='bbbbbbbb-bbbb-4bbb-8bbb-'+String(Date.now()).slice(-12).padStart(12,'0');
    db.tables.pos_sales.push({id,checkout_id:null,owner_id:db.tables.pos_registers[0].owner_id,snapshot:{items:[{stock_id:null,name:'Tee',qty:1,unit_cents:2000}]},subtotal_cents:2000,discount_cents:0,tax_cents:0,total_cents:2000,payment_method:'cash',tendered_cents:2000,change_cents:0,created_at:new Date().toISOString()});__POS_TEST_DB.set(db);return id});
   const order=await cashier.evaluate(id=>window.PersenPOSOrders.attach(__POS_TEST_DB.get().tables.pos_sales.find(s=>s.id===id)),saleId);
   assert.equal(order.order_number,'PA-1001');assert.equal(order.fulfillment,'pickup');assert.equal(order.shipping_cents,0);
   await visible(cashier,'dialog.order-saved[open]');
   await txt(cashier,'dialog.order-saved','Order PA-1001 saved');
   if(shots)await cashier.screenshot({path:shots+'/order-2-saved.png'});
   await cashier.locator('dialog.order-saved button',{hasText:'Done'}).click();
   await cashier.evaluate(id=>window.PersenPOSOrders.renderReceipt(id),saleId);
   const rec=await cashier.locator('#receipt-order').innerText();
   assert.match(rec,/ORDER PA-1001/);assert.match(rec,/LOCAL PICKUP/);assert.match(rec,/\(631\) 555-0199/);assert.match(rec,/persenapparel\.com\/track/);
   assert.equal(await cashier.evaluate(()=>window.PersenPOSOrders.current()),null,'order details clear once saved');
   assert.equal(await cashier.evaluate(()=>__POS_TEST_DB.get().tables.pos_orders.length),1);
  });
  await step('Phone-size Settings page has no sideways scrolling',async()=>{
   const phone=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:shots?2:1});
   await phone.addInitScript({path:'pos/test-fake-supabase.js'});await phone.addInitScript({content:FAKE_FUNCTIONS});
   await phone.route('**/*',async r=>{if(r.request().url().startsWith(url)){const response=await phone.request.get(localUrl+r.request().url().slice(url.length));return r.fulfill({response})}return r.fulfill({status:200,contentType:'application/javascript',body:''})});
   const p=await phone.newPage();p.on('pageerror',e=>errors.push('phone: '+e.message));
   await p.goto(url+'settings.html');await txt(p,'#notice','Ready.');
   const over=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
   assert.ok(over<=1,'horizontal overflow '+over+'px');
   if(shots)await p.screenshot({path:shots+'/st-2-phone.png',fullPage:true});
   await phone.close();
  });
  await step('No page errors',async()=>{assert.deepEqual(errors,[])});
 }catch{process.exitCode=1}
 finally{await browser.close();server.close()}
})();
