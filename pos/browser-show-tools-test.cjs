/* Show tools (hold sale, pay QR, today's goal, cash count, no-internet guard) in a real browser. LOCAL MOCK DATA ONLY: the fake Supabase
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
  const answer=value=>cashier.once('dialog',d=>d.accept(value));
  await step('Employee Home shows today at this register, held sales and cash count',async()=>{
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
   await visible(cashier,'#show-tools');
   await txt(cashier,'#show-goal-card','No goal set for today');
   answer('500');await cashier.locator('#show-set-goal').click();
   await txt(cashier,'#show-goal-card','of $500.00 goal');
   if(shots)await cashier.screenshot({path:shots+'/st-1-home.png'});
  });
  await step('End-of-show cash count shows the counted total and over / short',async()=>{
   await cashier.locator('#show-cash-count').click();
   await visible(cashier,'#show-cash-dialog');
   await cashier.locator('#show-cash-dialog input[aria-label="$20 count"]').fill('3');
   await txt(cashier,'#show-cash-dialog .show-cash-result','Counted: $60.00');
   if(shots)await cashier.screenshot({path:shots+'/st-2-cash.png'});
   await cashier.locator('#show-cash-dialog .show-dialog-close').click();
  });
  await step('Hold a sale, then resume it',async()=>{
   await cashier.locator('#employee-home-sales').click();
   await visible(cashier,'#quick-amounts button');
   await cashier.locator('#quick-amounts button',{hasText:'+$20'}).click();
   await cashier.waitForFunction(()=>document.querySelectorAll('#cart .cart-row').length===1);
   assert.equal(await cashier.locator('#show-hold-sale').isDisabled(),false);
   answer('Jen');await cashier.locator('#show-hold-sale').click();
   await cashier.waitForFunction(()=>document.querySelectorAll('#cart .cart-row').length===0);
   await visible(cashier,'#show-held-open');
   await txt(cashier,'#show-held-open','Held sales (1)');
   await cashier.locator('#show-held-open').click();
   await visible(cashier,'#show-held-dialog');
   await txt(cashier,'#show-held-dialog','Jen · 1 item · $20.00');
   if(shots)await cashier.screenshot({path:shots+'/st-3-held.png'});
   await cashier.locator('#show-held-dialog button',{hasText:'Resume'}).click();
   await cashier.waitForFunction(()=>document.querySelectorAll('#cart .cart-row').length===1);
   assert.equal(await cashier.locator('#total').textContent(),'$20.00');
   assert.equal(await cashier.locator('#show-held-open').isHidden(),true);
  });
  await step('No internet: banner shows and Hand to Customer waits',async()=>{
   assert.equal(await cashier.locator('#start').isDisabled(),false);
   await ctx.setOffline(true);
   await visible(cashier,'#show-offline-banner');
   await cashier.waitForFunction(()=>document.getElementById('start').disabled===true);
   if(shots)await cashier.screenshot({path:shots+'/st-4-offline.png'});
   await ctx.setOffline(false);
   await cashier.waitForFunction(()=>document.getElementById('show-offline-banner').hidden===true);
   await cashier.waitForFunction(()=>document.getElementById('start').disabled===false);
  });
  await step('Venmo scan-to-pay QR is drawn on the page with the amount',async()=>{
   const out=await cashier.evaluate(()=>{window.PersenPOSShowTools.renderPayQr('venmo_info',4500);const b=document.getElementById('show-pay-qr');return {hidden:b.hidden,svg:!!b.querySelector('svg path'),text:b.textContent}});
   assert.equal(out.hidden,false);assert.equal(out.svg,true);assert.match(out.text,/Venmo · \$45\.00/);
   const apple=await cashier.evaluate(()=>{window.PersenPOSShowTools.renderPayQr('apple_cash_info',4500);return document.getElementById('show-pay-qr').textContent});
   assert.match(apple,/Apple Pay · \$45\.00/);
  });
  assert.deepEqual(errors,[]);
 }finally{await browser.close();server.close()}
})().catch(e=>{console.error(e);process.exit(1)});
