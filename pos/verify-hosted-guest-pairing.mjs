/* Read-only hosted preview gate. No staff login, bearer, order, payment or stock writes.
   Run from repo root at the intended release commit:
   node pos/verify-hosted-guest-pairing.mjs CASHIER_PREVIEW GUEST_PREVIEW/pos-guest/ CASHIER_COMMIT
   --self-test exercises the gate with synthetic responses, not real deployments. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const api='https://naaqcspvbntzdtwuchrr.supabase.co/functions/v1/pos-guest-checkout/guest-checkout/view';
const assets=['index.html','guest.js','guest.css','soundside-guest.css','holiday.js','holiday.css','preorder-summary.js'];
function preview(value,project,path){
 const u=new URL(value);
 const host=new RegExp('^[a-f0-9]{8}\\.'+project+'\\.pages\\.dev$');
 assert(u.protocol==='https:'&&host.test(u.hostname)&&u.port===''&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname===path,'Expected an immutable isolated preview URL');
 return u;
}
function cspPolicy(header,cashier){
 const entries=new Map();
 for(const part of (header||'').split(';')){
  const [key,...values]=part.trim().split(/\s+/);
  if(!key)continue;
  assert(!entries.has(key),'Duplicate CSP directive');
  entries.set(key,values);
 }
 for(const [key,values] of Object.entries({'default-src':["'none'"],'script-src':["'self'"],'style-src':["'self'"],'img-src':["'self'"],'connect-src':['https://naaqcspvbntzdtwuchrr.supabase.co'],'base-uri':["'none'"],'form-action':["'none'"],'object-src':["'none'"]}))
  assert.deepEqual(entries.get(key),values,'Unexpected CSP '+key);
 const allowed=entries.get('frame-ancestors')||[];
 const permitted=new Set([cashier,'https://pos.persenapparel.com','https://persen-pos-staging.pages.dev','https://*.persen-pos-staging.pages.dev']);
 assert(allowed.length>0&&allowed.every(x=>permitted.has(x))&&(allowed.includes(cashier)||allowed.includes('https://*.persen-pos-staging.pages.dev')),'Guest framing policy does not match cashier preview');
}
export async function verifyHostedPair({cashier,guest,commit,fetcher=fetch,load=path=>readFile(path,'utf8')}){
 const c=preview(cashier,'persen-pos-staging','/'),g=preview(guest,'commandcenter-4yg','/pos-guest/');
 assert(/^[0-9a-f]{40}$/.test(commit),'Expected full cashier source revision');
 const request=async(url,extra={})=>{
  const r=await fetcher(url,{credentials:'omit',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(15000),...extra});
  assert(!r.redirected,'Unexpected redirect');
  return r;
 };
 const manifestResponse=await request(new URL('/deployment.json',c).href);
 assert.equal(manifestResponse.status,200,'Cashier manifest unavailable');
 const m=await manifestResponse.json();
 assert.equal(m.environment,'staging');assert.equal(m.commit,commit,'Cashier revision mismatch');
 assert.equal(m.guestEntryUrl,g.href,'Cashier is pinned to another guest deployment');
 assert.equal(m.guestOrigin,g.origin,'Guest manifest origin mismatch');
 const config=await request(new URL('/handoff-config.js',c).href);
 assert.equal(config.status,200,'Cashier handoff configuration unavailable');
 assert.equal((await config.text()).trim(),'window.PersenPOSHandoffConfig=Object.freeze('+JSON.stringify({guestEntryUrl:g.href})+');','Cashier handoff configuration mismatch');
 for(const name of assets){
  const url=name==='index.html'?g.href:new URL(name,g).href;
  const response=await request(url);
  assert.equal(response.status,200,'Guest asset unavailable: '+name);
  assert.equal(await response.text(),await load('pos-guest/'+name),'Guest asset differs from checked-out source: '+name);
  if(name==='index.html'){
   cspPolicy(response.headers.get('content-security-policy'),c.origin);
   assert(!response.headers.get('x-frame-options'),'Guest frame blocked by X-Frame-Options');
   assert(/\bno-store\b/i.test(response.headers.get('cache-control')||''),'Guest document must not be cached');
   assert.equal(response.headers.get('referrer-policy'),'no-referrer');
   assert.equal(response.headers.get('x-content-type-options'),'nosniff');
  }
 }
 const preflight=origin=>request(api,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'authorization,content-type'}});
 const good=await preflight(g.origin);
 assert.equal(good.status,204,'Guest API preflight did not succeed');
 assert.equal(good.headers.get('access-control-allow-origin'),g.origin,'Guest API CORS mismatch');
 assert((good.headers.get('access-control-allow-methods')||'').split(',').map(x=>x.trim()).includes('POST'),'Guest API must permit POST');
 const permittedHeaders=(good.headers.get('access-control-allow-headers')||'').toLowerCase().split(',').map(x=>x.trim());
 assert(permittedHeaders.includes('authorization')&&permittedHeaders.includes('content-type'),'Guest preflight headers missing');
 assert.notEqual(good.headers.get('access-control-allow-credentials'),'true','Guest API must not accept cookies');
 for(const origin of [c.origin,'https://untrusted.example.test']){
  const bad=await preflight(origin);
  assert(!bad.ok&&!bad.headers.get('access-control-allow-origin'),'Unapproved origin was accepted');
 }
 return {cashier:c.href,guest:g.href,commit,assets:assets.length,preflight:'passed',scope:'Read-only deployment and CORS gate; no authenticated checkout, payment or physical iPad verification'};
}
async function selfTest(){
 const cashier='https://1234abcd.persen-pos-staging.pages.dev/',guest='https://5678abcd.commandcenter-4yg.pages.dev/pos-guest/',commit='a'.repeat(40);
 const policy="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src https://naaqcspvbntzdtwuchrr.supabase.co; frame-ancestors https://*.persen-pos-staging.pages.dev; base-uri 'none'; form-action 'none'; object-src 'none'";
 function fixture(fault){
  return async(url,opts)=>{
   if(url.endsWith('/deployment.json'))return Response.json({environment:'staging',commit,guestEntryUrl:fault==='pin'?'https://deadbeef.commandcenter-4yg.pages.dev/pos-guest/':guest,guestOrigin:new URL(guest).origin});
   if(url.endsWith('/handoff-config.js'))return new Response('window.PersenPOSHandoffConfig=Object.freeze('+JSON.stringify({guestEntryUrl:guest})+');');
   if(url===api){
    const allowed=opts.headers.Origin===new URL(guest).origin||fault==='cors';
    return new Response(null,{status:allowed?204:404,headers:allowed?{'Access-Control-Allow-Origin':opts.headers.Origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type'}:{}});
   }
   const name=url===guest?'index.html':url.split('/').at(-1);
   return new Response(fault==='asset'&&name==='guest.js'?'stale':'synthetic:'+name,{headers:{'Content-Security-Policy':fault==='csp'?policy.replace("script-src 'self'","script-src *"):policy,'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',...(fault==='frame'?{'X-Frame-Options':'DENY'}:{})}});
  };
 }
 const base={cashier,guest,commit,load:async path=>'synthetic:'+path.split('/').at(-1)};
 await verifyHostedPair({...base,fetcher:fixture()});
 for(const fault of ['pin','asset','csp','frame','cors'])await assert.rejects(verifyHostedPair({...base,fetcher:fixture(fault)}));
 await assert.rejects(verifyHostedPair({...base,guest:'https://persen-pos-guest-staging.pages.dev/',fetcher:fixture()}));
 console.log('PASS: 7 synthetic cases; no hosted requests made');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.argv[2]==='--self-test')await selfTest();
  else{
   assert.equal(process.argv.length,5,'Usage: node pos/verify-hosted-guest-pairing.mjs CASHIER_PREVIEW/ GUEST_PREVIEW/pos-guest/ FULL_COMMIT');
   console.log(JSON.stringify(await verifyHostedPair({cashier:process.argv[2],guest:process.argv[3],commit:process.argv[4]}),null,2));
  }
 }catch(error){console.error('Guest pairing gate failed: '+error.message);process.exitCode=1;}
}
