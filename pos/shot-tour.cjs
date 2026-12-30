/* Screenshot tour of every POS screen with fake data (not part of CI). */
'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{chromium}=require('playwright');
const OUT=process.argv[2];const root=path.resolve('pos-dist'),types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));fs.readFile(file,(e,b)=>e?res.writeHead(404).end():res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(b))});
const vis=(p,s)=>p.waitForFunction(s=>{const e=document.querySelector(s);return e&&!e.hidden&&e.getClientRects().length>0},s,{timeout:11000});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const local='http://127.0.0.1:'+server.address().port+'/',url='https://persen-pos-staging.pages.dev/';
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:1194,height:834}});
 await ctx.addInitScript({path:'pos/test-fake-supabase.js'});await ctx.addInitScript({content:"window.confirm=()=>true;"});
 await ctx.route('**/*',async r=>{if(r.request().url().startsWith(url)){const response=await ctx.request.get(local+r.request().url().slice(url.length));return r.fulfill({response})}return r.fulfill({status:200,contentType:'application/javascript',body:''})});
 const shot=async(p,n,full)=>{await p.waitForTimeout(400);await p.screenshot({path:OUT+'/'+n+'.png',fullPage:!!full})};
 const p=await ctx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
 await p.goto(url);await vis(p,'#device-dashboard');await shot(p,'01-dashboard');
 await p.goto(url+'admin.html');await vis(p,'#workspace');await shot(p,'02-admin',true);
 await p.goto(url+'inventory.html');await p.waitForTimeout(1500);await shot(p,'03-inventory');
 await p.goto(url+'settings.html');await p.waitForTimeout(1500);await shot(p,'04-settings');
 await p.goto(url+'register.html');await vis(p,'#register-launch');await shot(p,'05-register-launch');
 await p.waitForFunction(()=>!document.getElementById('open-register').disabled,null,{timeout:11000}).catch(()=>{});
 if(!await p.locator('#open-register').isDisabled())await p.locator('#open-register').click();else{await p.locator('#setup-event-launch').click();await p.locator('#save-event-selection').click()}
 await vis(p,'#swivel-badge');await shot(p,'06-shift-signin');
 await p.locator('#swivel-badge').fill('TEST-BADGE-ONLY-0001');await p.locator('#swivel-pin').fill('654321');await p.locator('#swivel-shift-submit').click();
 await vis(p,'#employee-home');await shot(p,'07-employee-home');
 await p.locator('#employee-home-sales').click();await p.waitForTimeout(800);await shot(p,'08-sales');
 const tile=p.locator('.quick-product:not([disabled])').first();if(await tile.count()){await tile.click();await p.waitForTimeout(500);await shot(p,'09-size-picker');const opt=p.locator('dialog[open] button:not([disabled])').filter({hasNotText:/cancel|close|✕/i}).first();if(await opt.count()){await opt.click().catch(()=>{});await p.waitForTimeout(500)}}
 await p.keyboard.press('Escape').catch(()=>{});await shot(p,'10-cart');
 await p.setViewportSize({width:390,height:844});await shot(p,'11-phone-sales');
 await p.setViewportSize({width:1194,height:834});const paper=p.locator('#receipt');if(await paper.count()){await p.evaluate(()=>{const r=document.getElementById('receipt');r.hidden=false;r.scrollIntoView()});await p.waitForTimeout(300);await paper.screenshot({path:OUT+'/13-receipt-header.png'}).catch(()=>{})}
 await p.goto(url+'display.html');await p.waitForTimeout(1500);await p.setViewportSize({width:1194,height:834});await shot(p,'12-display');
 console.log('errors:',JSON.stringify(errs));await b.close();server.close()})().catch(e=>{console.error(e);process.exit(1)});
