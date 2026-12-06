import test from 'node:test';
import assert from 'node:assert/strict';
const POS='https://naaqcspvbntzdtwuchrr.supabase.co';
const CC='https://disposabletest.supabase.co';
const origin='https://cashier.example.invalid';
const register='00000000-0000-4000-8000-000000000001';
const staff='00000000-0000-4000-8000-000000000002';
const owner='00000000-0000-4000-8000-000000000003';
const shift='00000000-0000-4000-8000-000000000004';
const requestId='00000000-0000-4000-8000-000000000005';
const invoiceId='00000000-0000-4000-8000-000000000006';
const env={SUPABASE_URL:POS,POS_ESTIMATES_ENABLED:'YES',POS_ESTIMATE_ALLOWED_ORIGIN:origin,COMMAND_CENTER_ESTIMATE_PROJECT_URL:CC,COMMAND_CENTER_ESTIMATE_SERVICE_ROLE_KEY:'mock-cc-service',SUPABASE_ANON_KEY:'mock-publishable',SUPABASE_SERVICE_ROLE_KEY:'mock-pos-service'};
let handler;
globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn}};
const calls=[],docs=new Map(),jobs=new Map(),approvals=new Map();
let authorize=true,denyPrint=false,authCount=0,failPrint=false,forgeProof=false;
globalThis.fetch=async (url,opts)=>{
 const u=new URL(url),path=u.pathname,method=opts.method||'GET',body=opts.body?JSON.parse(opts.body):null;
 calls.push({url,path,method,body,headers:opts.headers});
 if(u.origin===POS&&path==='/rest/v1/rpc/pos_estimate_approve'){
  authCount++;
  assert.equal(opts.headers.Authorization,'Bearer mock.user.jwt');
  assert.equal(body.p_shift,shift);assert.equal(body.p_secret,'a'.repeat(64));assert.equal(body.p_register,register);
  assert.match(body.p_details_sha256,/^[a-f0-9]{64}$/);
  if(!authorize||body.p_owner_badge!=='mock-owner-badge'||body.p_owner_pin!=='mock-pin')return Response.json({approved:false});
  const previous=approvals.get(body.p_request);
  if(previous&&previous!==body.p_details_sha256)return Response.json({approved:false});
  approvals.set(body.p_request,body.p_details_sha256);
  return Response.json({approved:true,request_id:body.p_request,details_sha256:forgeProof?'f'.repeat(64):body.p_details_sha256,staff_id:staff,owner_id:owner,register_id:register,role:'cashier',document_kind:body.p_document_kind||'Estimate'});
 }
 if(u.origin===POS&&path==='/rest/v1/rpc/pos_estimate_mark_confirmed'){
  assert.equal(opts.headers.Authorization,'Bearer mock-pos-service');assert.equal(body.p_staff,staff);assert.equal(body.p_register,register);assert.equal(body.p_details_sha256,approvals.get(body.p_request));assert.match(body.p_number,/^(EST|INV)-POS-[A-F0-9]{48}$/);return Response.json(true);
 }
 if(u.origin===POS&&path==='/rest/v1/rpc/pos_estimate_authorize'){
  authCount++;
  assert.equal(opts.headers.Authorization,'Bearer mock.user.jwt');
  assert.deepEqual(body,{p_shift:shift,p_secret:'a'.repeat(64),p_register:register});
  return authorize&&!(denyPrint&&authCount===2)?Response.json({staff_id:staff,owner_id:owner,register_id:register,role:'cashier'}):Response.json({}, {status:403});
 }
 if(u.origin===CC&&path==='/rest/v1/business_invoices'){
  assert.equal(opts.headers.Authorization,'Bearer mock-cc-service');
  if(method==='POST'){
   assert.ok(['Estimate','Invoice'].includes(body.document_type));assert.equal(body.status,'Draft');
   assert.equal(opts.headers.Prefer,'resolution=ignore-duplicates,return=representation');
   if(!docs.has(body.invoice_number))docs.set(body.invoice_number,{...body,id:invoiceId,created_at:'2026-12-04T17:00:00Z'});
   return Response.json([]);
  }
  return Response.json([docs.get(u.searchParams.get('invoice_number').slice(3))].filter(Boolean));
 }
 if(u.origin===POS&&path==='/rest/v1/pos_estimate_print_jobs'){
  assert.equal(opts.headers.Authorization,'Bearer mock-pos-service');
  if(failPrint)return Response.json({}, {status:503});
  if(method==='POST'){
   assert.equal(body.owner_id,owner);assert.equal(body.register_id,register);
   if(!jobs.has(body.estimate_number))jobs.set(body.estimate_number,{...body,state:'queued'});
   return Response.json([]);
  }
  const job=jobs.get(u.searchParams.get('estimate_number').slice(3));return Response.json(job?[{state:job.state}]:[]);
 }
 throw Error('Unexpected external request '+url);
};
await import('../../supabase/functions/pos-showroom-estimate/index.ts');
const sample={request_id:requestId,shift_id:shift,shift_secret:'a'.repeat(64),register_id:register,print:true,owner_badge:'mock-owner-badge',owner_pin:'mock-pin',estimate:{customer_name:'Test Customer',customer_email:'test@example.invalid',customer_phone:'555-010-1234',shipping_cents:895,total_cents:1,document_type:'Invoice',status:'Paid',items:[{name:'Test hoodie',qty:2,unit_cents:4500,line_cents:1,size:'L'}]}};
const send=(body=sample,{from=origin,token='Bearer mock.user.jwt'}={})=>handler(new Request('https://mock.example.invalid',{method:'POST',headers:{origin:from,authorization:token,'content-type':'application/json'},body:JSON.stringify(body)}));
test('estimate edge is default-denied, server-authorized, idempotent and print-only',async()=>{
 assert.equal((await send(sample,{from:'https://guest.example.invalid'})).status,403);
 env.POS_ESTIMATES_ENABLED='NO';assert.equal((await send()).status,503);env.POS_ESTIMATES_ENABLED='YES';
 env.COMMAND_CENTER_ESTIMATE_PROJECT_URL='https://icxeuhkqxxhdkfdappio.supabase.co';assert.equal((await send()).status,503);env.COMMAND_CENTER_ESTIMATE_PROJECT_URL=CC;
 assert.equal((await send(sample,{token:''})).status,401);
 assert.equal((await send({...sample,shift_secret:'bad'})).status,400);
 assert.equal((await send({...sample,estimate:{...sample.estimate,shipping_cents:-1}})).status,400);
 assert.equal((await send({...sample,owner_badge:undefined})).status,403);
 assert.equal((await send({...sample,owner_pin:undefined})).status,403);
 assert.equal(calls.length,0);
 assert.equal((await send({...sample,owner_pin:'bad-pin'})).status,403);
 assert.equal((await send({...sample,owner_badge:'wrong-owner-badge'})).status,403);
 assert.equal(docs.size,0);assert.equal(jobs.size,0);
 forgeProof=true;assert.equal((await send()).status,403);forgeProof=false;assert.equal(docs.size,0);
 authorize=false;assert.equal((await send()).status,403);assert.equal(docs.size,0);assert.equal(jobs.size,0);authorize=true;authCount=0;
 const first=await send();assert.equal(first.status,200);const result=await first.json();
 assert.match(result.invoice_number,/^EST-POS-[A-F0-9]{48}$/);assert.equal(result.total_cents,9895);assert.equal(result.print_queued,true);
 assert.equal(docs.size,1);assert.equal(jobs.size,1);const stored=docs.get(result.invoice_number);assert.equal(stored.total,98.95);assert.equal(stored.status,'Draft');assert.equal(stored.line_items[0].quantity,2);assert.equal(stored.line_items[0].unit_price,45);assert.equal(jobs.get(result.invoice_number).payload.total_cents,9895);
 const second=await send();assert.equal(second.status,200);assert.deepEqual(await second.json(),result);assert.equal(docs.size,1);assert.equal(jobs.size,1);
 // Every change to owner-approved details must change the digest and be denied.
 const changes=[{shipping_cents:100},{customer_name:'Changed'},{customer_phone:'555-010-7777'},{customer_email:'changed@example.invalid'},{items:[{...sample.estimate.items[0],name:'Changed'}]},{items:[{...sample.estimate.items[0],qty:3}]},{items:[{...sample.estimate.items[0],unit_cents:5000}]},{items:[{...sample.estimate.items[0],size:'XL'}]},{items:[{...sample.estimate.items[0],design:'Changed design'}]}];
 for(const change of changes)assert.equal((await send({...sample,estimate:{...sample.estimate,...change}})).status,403);
 assert.equal((await send({...sample,print:false})).status,403);
 assert.equal((await send({...sample,email:true})).status,403);
 assert.equal((await send({...sample,owner_pin:undefined})).status,403);
 assert.equal((await send({...sample,request_id:'00000000-0000-4000-8000-000000000010',owner_pin:undefined})).status,403);
 assert.equal(docs.size,1);assert.equal(jobs.size,1);
 authCount=0;denyPrint=true;const blocked=await send({...sample,request_id:'00000000-0000-4000-8000-000000000007'});assert.equal(blocked.status,200);assert.equal((await blocked.json()).print_queued,false);assert.equal(docs.size,2);assert.equal(jobs.size,1);denyPrint=false;
 failPrint=true;const failed=await send({...sample,request_id:'00000000-0000-4000-8000-000000000008'});assert.equal(failed.status,200);assert.equal((await failed.json()).print_queued,false);assert.equal(docs.size,3);assert.equal(jobs.size,1);failPrint=false;
 const noPrint=await send({...sample,request_id:'00000000-0000-4000-8000-000000000009',print:false});assert.equal(noPrint.status,200);assert.equal((await noPrint.json()).print_queued,false);assert.equal(docs.size,4);assert.equal(jobs.size,1);
 const draft={...sample,request_id:'00000000-0000-4000-8000-000000000011',document_kind:'Invoice',print:false};
 assert.equal((await send(draft)).status,403);
 env.POS_DRAFT_INVOICES_ENABLED='YES';
 assert.equal((await send({...draft,print:true})).status,403);
 assert.equal((await send({...draft,email:true})).status,403);
 assert.equal((await send({...draft,owner_pin:undefined})).status,403);
 assert.equal((await send({...draft,request_id:requestId})).status,403);
 const inv=await send(draft);assert.equal(inv.status,200);const invData=await inv.json();assert.match(invData.invoice_number,/^INV-POS-[A-F0-9]{48}$/);assert.equal(invData.document_type,'Invoice');assert.equal(invData.tracking_url,null);assert.equal(docs.get(invData.invoice_number).status,'Draft');assert.equal(docs.get(invData.invoice_number).total,98.95);
 assert.equal((await send({...draft,document_kind:'Estimate'})).status,403);
 const duplicate=await send(draft);assert.equal(duplicate.status,200);assert.deepEqual(await duplicate.json(),invData);assert.equal(docs.size,5);assert.equal(jobs.size,1);
 assert.ok([...docs.values(),...jobs.values()].every(x=>!JSON.stringify(x).includes('mock-pin')&&!JSON.stringify(x).includes('mock-owner-badge')));
 assert.ok(calls.every(c=>['/rest/v1/rpc/pos_estimate_approve','/rest/v1/rpc/pos_estimate_authorize','/rest/v1/rpc/pos_estimate_mark_confirmed','/rest/v1/business_invoices','/rest/v1/pos_estimate_print_jobs'].includes(c.path)));
});

test('production estimate status uses Command Center only, with exact origin and explicit approval',async()=>{
 const snapshot={...env},oldFetch=globalThis.fetch;
 const production='https://icxeuhkqxxhdkfdappio.supabase.co';
 const liveCashier='https://pos.persenapparel.com';
 const observed=[];
 Object.assign(env,{SUPABASE_URL:production,POS_ESTIMATE_ALLOWED_ORIGIN:liveCashier,
   POS_ESTIMATES_ENABLED:'YES',COMMAND_CENTER_LIVE_ESTIMATE_APPROVED:'NO',POS_DRAFT_INVOICES_ENABLED:'NO'});
 const status={action:'status',shift_id:shift,shift_secret:'a'.repeat(64),register_id:register};
 globalThis.fetch=async(url,opts)=>{
  const u=new URL(url);observed.push(u.pathname);
  assert.equal(u.origin,production);
  assert.equal(opts.headers.Authorization,'Bearer mock.user.jwt');
  if(u.pathname==='/rest/v1/rpc/pos_estimate_recovery_status')return Response.json({state:'clear'});
  assert.equal(u.pathname,'/rest/v1/rpc/pos_estimate_register_enabled');
  return Response.json(true);
 };
 try{
  assert.equal((await send(status,{from:liveCashier})).status,503);
  assert.equal(observed.length,0);
  env.COMMAND_CENTER_LIVE_ESTIMATE_APPROVED='YES';
  assert.equal((await send(status,{from:origin})).status,403);
  env.POS_ESTIMATE_ALLOWED_ORIGIN=origin;
  assert.equal((await send(status,{from:origin})).status,403);
  assert.equal(observed.length,0);
  env.POS_ESTIMATE_ALLOWED_ORIGIN=liveCashier;
  const result=await send(status,{from:liveCashier});
  assert.equal(result.status,200);
  assert.deepEqual((await result.json()).register_features,{estimate:true,invoice:false});
  assert.equal(observed.length,2);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(env))delete env[k];Object.assign(env,snapshot);}
});
