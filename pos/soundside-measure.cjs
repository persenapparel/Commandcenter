/* Temporary check for the Soundside look: lists elements wider than a 390px phone on each POS page. */
'use strict';
const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve('pos-dist'),types={'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
const server=http.createServer((req,res)=>{const u=new URL(req.url,'http://localhost');const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));fs.readFile(file,(e,b)=>e?res.writeHead(404).end():res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream'}).end(b))});
(async()=>{await new Promise(r=>server.listen(0,'127.0.0.1',r));const local='http://127.0.0.1:'+server.address().port+'/',url='https://persen-pos-staging.pages.dev/';
 const b=await chromium.launch();const ctx=await b.newContext({viewport:{width:390,height:844}});
 await ctx.addInitScript({path:'pos/test-fake-supabase.js'});
 await ctx.route('**/*',async r=>{if(r.request().url().startsWith(url)){const response=await ctx.request.get(local+r.request().url().slice(url.length));return r.fulfill({response})}return r.fulfill({status:200,contentType:'application/javascript',body:''})});
 for(const page of ['settings.html','admin.html','index.html','register.html','inventory.html']){
  const p=await ctx.newPage();await p.goto(url+page);await p.waitForTimeout(2500);
  const r=await p.evaluate(()=>({over:document.documentElement.scrollWidth-document.documentElement.clientWidth,wide:[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>392}).slice(0,12).map(e=>[e.tagName,e.id,String(e.className).slice(0,40),Math.round(e.getBoundingClientRect().right),getComputedStyle(e).fontFamily.slice(0,30),(e.textContent||'').trim().slice(0,30)])}));
  console.log(page,JSON.stringify(r));await p.close();
 }
 await b.close();server.close()})().catch(e=>{console.error(e);process.exit(1)});
