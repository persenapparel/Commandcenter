'use strict';
/* Preview pictures of the customer checkout screen (pos-guest) with a fake checkout. No live APIs,
   no database, nothing deploys. Usage: node pos/guest-shot-tour.cjs OUT_DIR (needs Playwright). */
const fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const OUT=process.argv[2];
const ROOT=path.resolve(__dirname,'..');
const CASHIER='https://pos.persenapparel.com',GUEST='https://guest-shots.commandcenter-4yg.pages.dev',API='https://naaqcspvbntzdtwuchrr.supabase.co';
const CHECKOUT='00000000-0000-4000-8000-000000000001',CAPABILITY='a'.repeat(64);
const file=name=>fs.readFileSync(path.join(ROOT,'pos-guest',name),'utf8');
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml'};
const page=`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0">
<iframe id="customer" sandbox="allow-scripts allow-forms allow-same-origin" title="customer" src="${GUEST}/pos-guest/" style="display:block;border:0;width:100vw;height:100vh"></iframe>
<script>window.addEventListener('message',e=>{if(e.origin!=='${GUEST}'||e.data?.type!=='persen:checkout-ready:v1')return;
e.source.postMessage({type:'persen:checkout-bootstrap:v1',checkoutId:'${CHECKOUT}',capability:'${CAPABILITY}'},'${GUEST}')});</script></body></html>`;
async function tour(browser,prefix,viewport){
 const ctx=await browser.newContext({viewport,hasTouch:true,isMobile:true,deviceScaleFactor:2});
 await ctx.route('**/*',async route=>{
  const r=route.request(),u=new URL(r.url());
  if(u.origin===CASHIER)return route.fulfill({status:200,contentType:'text/html',body:page});
  if(u.origin===GUEST&&u.pathname.startsWith('/pos-guest/')){
   const name=u.pathname.slice('/pos-guest/'.length)||'index.html';
   if(!/^[a-z-]+\.(html|js|css|svg)$/.test(name)||!fs.existsSync(path.join(ROOT,'pos-guest',name)))return route.fulfill({status:404,body:''});
   return route.fulfill({status:200,contentType:types[path.extname(name)],headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src "+API+"; frame-ancestors "+CASHIER+"; base-uri 'none'; form-action 'none'; object-src 'none'"},body:file(name)});
  }
  if(u.origin===API){
   const cors={'Access-Control-Allow-Origin':GUEST,'Vary':'Origin','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'};
   if(r.method()==='OPTIONS')return route.fulfill({status:204,headers:cors,body:''});
   if(u.pathname.endsWith('/view'))return route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify({checkoutId:CHECKOUT,total:'$58.00',items:[{name:'Soundside Logo Tee · Navy · L',quantity:1,lineTotal:'$25.00'},{name:'Made on Long Island Hoodie · Sand · M',quantity:1,lineTotal:'$33.00'}]})});
   if(u.pathname.endsWith('/submit'))return route.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify({accepted:true})});
  }
  return route.abort();
 });
 const p=await ctx.newPage();
 await p.goto(CASHIER+'/shots',{waitUntil:'domcontentloaded'});
 const g=p.frameLocator('#customer');
 const shot=async n=>{await p.waitForTimeout(500);await p.screenshot({path:path.join(OUT,prefix+n+'.png')})};
 await g.getByRole('heading',{name:'Here is your total.'}).waitFor({timeout:15000});await shot('1-total');
 await g.locator('.guest-next').tap();await g.getByRole('heading',{name:"What's your phone number?"}).waitFor();await shot('2-phone');
 await g.locator('.guest-skip').tap();await g.getByRole('heading',{name:"What's your email address?"}).waitFor();
 await g.locator('.guest-skip').tap();await g.getByRole('heading',{name:'How would you like to pay?'}).waitFor();
 await g.locator('input[value="cash"]').check();await shot('3-payment');
 await g.locator('.guest-next').tap();await g.getByRole('heading',{name:'Review and finish.'}).waitFor();await shot('4-review');
 await g.locator('.guest-next').tap();await g.getByRole('heading',{name:'Thank you!'}).waitFor();await shot('5-thank-you');
 await ctx.close();
}
(async()=>{const b=await chromium.launch();try{fs.mkdirSync(OUT,{recursive:true});
 await tour(b,'guest-ipad-',{width:1194,height:834});await tour(b,'guest-phone-',{width:390,height:844});
 console.log('Customer checkout pictures saved');}catch(e){console.error(e);process.exitCode=1}finally{await b.close()}})();
