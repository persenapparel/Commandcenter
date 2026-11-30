import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
const code=await readFile(new URL('../supabase/functions/holiday-store/index.ts',import.meta.url),'utf8');
const requestId='00000000-0000-4000-8000-000000000001',itemId='00000000-0000-4000-8000-000000000002',userId='00000000-0000-4000-8000-000000000003',orderId='00000000-0000-4000-8000-000000000004';
const body=()=>({request:requestId,guestCapability:'a'.repeat(64),challenge:'fixture-1',details:{email:' Guest@Example.invalid ',name:'Guest Fixture',phone:'555-0100',fulfillment:'pickup',method:'cash',expected_subtotal:4500,expected_discount:0},lines:[{id:itemId,qty:1}]});
function fixture(){
 const env={SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture-service-key-'.repeat(3),HOLIDAY_ORDERS_APPROVED:'true',HOLIDAY_TAX_HANDLING_CONFIRMED:'true',HOLIDAY_GUEST_CHECKOUT_APPROVED:'true',HOLIDAY_GUEST_ID_SECRET:'s'.repeat(64),HOLIDAY_GUEST_TURNSTILE_SECRET:'fixture-turnstile-secret',HOLIDAY_GUEST_TURNSTILE_SITE_KEY:'fixture-site',HOLIDAY_GUEST_MAX_UNITS:'6',HOLIDAY_SHIPPING_APPROVED:'true',HOLIDAY_MERCHANT_PAYMENT_APPROVED:'true'};
 let handler,phase='open',challengeAllowed=true,challengeHost='persenapparel.com',challengeAction='holiday_guest_order',rateAllowed=true,dbCalls=[],orders=new Map(),usedChallenges=new Set(),reservations=0;
 const fetch=async(url,opts={})=>{
   const u=new URL(url),p=u.pathname,b=opts.body?JSON.parse(opts.body):{};
   if(u.hostname==='challenges.cloudflare.com'){
     assert.equal(b.secret,env.HOLIDAY_GUEST_TURNSTILE_SECRET);
     const success=challengeAllowed&&!usedChallenges.has(b.response);usedChallenges.add(b.response);
     return Response.json({success,hostname:challengeHost,action:challengeAction});
   }
   if(p==='/auth/v1/user')return opts.headers.Authorization==='Bearer fixture-account'?Response.json({id:userId,email:'account@example.invalid',email_confirmed_at:'2026-11-01',is_anonymous:false}):Response.json({}, {status:401});
   if(u.hostname!=='fixture.invalid')throw Error('Unexpected real network destination');
   const name=p.split('/holiday_').pop();dbCalls.push({name,b});
   if(name==='release_status')return Response.json({phase,release_at:'2026-12-01T05:00:00Z'});
   if(name==='rate')return Response.json(rateAllowed);
   if(name==='account')return Response.json([]);
   if(name==='order'){
     const old=orders.get(b.p_request);
     if(old&&JSON.stringify(old)!==JSON.stringify(b))return Response.json({code:'P0001',message:'This checkout reference belongs to a different request'},{status:400});
     if(!old){orders.set(b.p_request,b);reservations++;}
     return Response.json({id:orderId,subtotal:4500,discount:0,shipping:0,total:4500,fulfillment:'pickup',method:'cash'});
   }
   throw Error('Unexpected database request '+name);
 };
 runInNewContext(code,{Deno:{env:{get:k=>env[k]},serve:fn=>{handler=fn}},EdgeRuntime:{waitUntil:()=>{}},fetch,crypto:webcrypto,TextEncoder,Blob,URL,Response,AbortSignal,atob,Intl});
 const call=(route,b,headers={})=>handler(new Request('https://fixture.invalid/holiday-store/'+route,{method:b===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...headers},...(b===undefined?{}:{body:JSON.stringify(b)})}));
 return {env,call,dbCalls,orders,reservations:()=>reservations,phase:v=>{phase=v},challenge:v=>{challengeAllowed=v},host:v=>{challengeHost=v},action:v=>{challengeAction=v},rate:v=>{rateAllowed=v}};
}
test('release, ordering, tax and guest flags fail closed',async()=>{
 const f=fixture();f.phase('countdown');assert.equal((await f.call('guest-order',body())).status,423);
 f.phase('open');f.env.HOLIDAY_ORDERS_APPROVED='false';assert.equal((await f.call('guest-order',body())).status,423);
 f.env.HOLIDAY_ORDERS_APPROVED='true';f.env.HOLIDAY_TAX_HANDLING_CONFIRMED='false';assert.equal((await f.call('guest-order',body())).status,423);
 f.env.HOLIDAY_TAX_HANDLING_CONFIRMED='true';f.env.HOLIDAY_GUEST_CHECKOUT_APPROVED='false';assert.equal((await f.call('guest-order',body())).status,423);
 const options=await (await f.call('options')).json();assert.equal(options.guest,false);assert.equal(options.guestSiteKey,null);assert.equal(f.reservations(),0);
});
test('guest uses independent identity and existing order RPC; retries do not double reserve',async()=>{
 const f=fixture();let b=body();assert.equal((await f.call('guest-order',b)).status,201);
 const first=f.orders.get(requestId);assert.equal(first.p_details.email,'guest@example.invalid');assert.match(first.p_customer,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);assert.notEqual(first.p_customer,userId);
 assert.equal((await f.call('guest-order',b)).status,400);
 b.challenge='fixture-2';assert.equal((await f.call('guest-order',b)).status,201);assert.equal(f.reservations(),1);
 b.challenge='fixture-3';b.guestCapability='b'.repeat(64);assert.equal((await f.call('guest-order',b)).status,409);assert.equal(f.reservations(),1);
});
test('challenge, hostname, action, rate and quantity validation reject orders',async()=>{
 for(const change of [f=>f.challenge(false),f=>f.host('wrong.invalid'),f=>f.action('wrong')]){const f=fixture();change(f);assert.equal((await f.call('guest-order',body())).status,400);assert.equal(f.reservations(),0);}
 const f=fixture();f.rate(false);assert.equal((await f.call('guest-order',body())).status,429);
 const b=body();b.lines[0].qty=7;assert.equal((await f.call('guest-order',b)).status,400);assert.equal(f.reservations(),0);
});
test('guest discounts, shipping approval and account access stay protected',async()=>{
 const f=fixture();let b=body();b.details.discount_code='FIXTURE';assert.equal((await f.call('guest-order',b)).status,400);
 b=body();b.details.fulfillment='shipping';b.details.method='venmo';f.env.HOLIDAY_SHIPPING_APPROVED='false';assert.equal((await f.call('guest-order',b)).status,409);
 assert.equal((await f.call('account')).status,401);assert.equal((await f.call('dashboard')).status,401);
 assert.equal((await f.call('guest-order',body(),{Authorization:'Bearer fixture-account'})).status,400);
 assert.equal((await f.call('order',body())).status,401);
 assert.equal((await f.call('order',body(),{Authorization:'Bearer fixture-account'})).status,201);
 assert.equal(f.orders.get(requestId).p_customer,userId);assert.equal(f.orders.get(requestId).p_details.email,'account@example.invalid');
});

test('simple mode needs no third-party keys; retains approval and shared rate limit',async()=>{
 const f=fixture();delete f.env.HOLIDAY_GUEST_TURNSTILE_SECRET;delete f.env.HOLIDAY_GUEST_TURNSTILE_SITE_KEY;delete f.env.HOLIDAY_GUEST_ID_SECRET;delete f.env.HOLIDAY_GUEST_MAX_UNITS;
 const o=await (await f.call('options')).json();assert.equal(o.guest,true);assert.equal(o.guestSiteKey,null);assert.equal(o.guestMaxUnits,6);
 const b=body();delete b.challenge;assert.equal((await f.call('guest-order',b)).status,201);assert.equal((await f.call('guest-order',b)).status,201);assert.equal(f.reservations(),1);
 const rates=f.dbCalls.filter(x=>x.name==='rate');assert.equal(rates.length,6);assert.equal(rates[0].b.p_bucket,rates[3].b.p_bucket);
 f.rate(false);b.request='00000000-0000-4000-8000-000000000009';assert.equal((await f.call('guest-order',b)).status,429);assert.equal(f.reservations(),1);
 f.env.HOLIDAY_GUEST_CHECKOUT_APPROVED='false';assert.equal((await f.call('guest-order',b)).status,423);
});
