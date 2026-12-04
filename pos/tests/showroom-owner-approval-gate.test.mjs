// Integration regression. Run only on a local checkout after integrating the estimate branch.
// All network calls intercepted; no live requests, credentials, or database writes.
import test from 'node:test';
import assert from 'node:assert/strict';
const POS='https://naaqcspvbntzdtwuchrr.supabase.co';
const CC='https://disposabletest.supabase.co';
const origin='https://cashier.example.invalid';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const register=id(1),staff=id(2),owner=id(3),shift=id(4);
const env={SUPABASE_URL:POS,POS_ESTIMATES_ENABLED:'YES',POS_ESTIMATE_ALLOWED_ORIGIN:origin,COMMAND_CENTER_ESTIMATE_PROJECT_URL:CC,COMMAND_CENTER_ESTIMATE_SERVICE_ROLE_KEY:'mock-cc-service',SUPABASE_ANON_KEY:'mock-publishable',SUPABASE_SERVICE_ROLE_KEY:'mock-pos-service'};
let handler;
globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handler=fn}};
const writes=[],docs=new Map();
globalThis.fetch=async (url,opts={})=>{
 const u=new URL(url),path=u.pathname,method=opts.method||'GET',body=opts.body?JSON.parse(opts.body):null;
 // A verified cashier with an active grant is NOT the owner's specific approval.
 if(u.origin===POS&&path==='/rest/v1/rpc/pos_estimate_authorize')
  return Response.json({staff_id:staff,owner_id:owner,register_id:register,role:'cashier'});
 if(u.origin===CC&&path==='/rest/v1/business_invoices'){
  if(method==='POST'){
   writes.push({path,body});docs.set(body.invoice_number,{...body,id:id(9),created_at:'2026-12-04T17:00:00Z'});
   return Response.json([]);
  }
  return Response.json([docs.get(u.searchParams.get('invoice_number').slice(3))].filter(Boolean));
 }
 if(u.origin===POS&&path==='/rest/v1/pos_estimate_print_jobs'){
  if(method==='POST')writes.push({path,body});
  return Response.json([]);
 }
 // Unknown approval verifier, if introduced, must deny. Never silently grant approval.
 if(u.origin===POS&&path.startsWith('/rest/v1/rpc/'))return Response.json({}, {status:403});
 throw Error('Unexpected mock request: '+path);
};
await import('../../supabase/functions/pos-showroom-estimate/index.ts');
const sample={shift_id:shift,shift_secret:'a'.repeat(64),register_id:register,print:true,
 estimate:{customer_name:'QA Customer',customer_email:'qa@example.invalid',customer_phone:'555-010-1234',shipping_cents:895,items:[{name:'QA custom hoodie',qty:2,unit_cents:4500,size:'L'}]}};
const send=(body)=>handler(new Request('https://mock.example.invalid',{method:'POST',headers:{origin,authorization:'Bearer mock.user.jwt','content-type':'application/json'},body:JSON.stringify(body)}));
test('granted cashier without per-estimate owner approval cannot save or queue print',async()=>{
 writes.length=0;docs.clear();
 const r=await send({...sample,request_id:id(5)});
 assert.equal(writes.length,0,'Unapproved estimate produced a persistent side effect');
 assert.ok([400,401,403,409,422].includes(r.status),'Unapproved estimate not explicitly denied');
});
test('client asserted owner approval cannot substitute for verified owner badge and PIN',async()=>{
 writes.length=0;docs.clear();
 const r=await send({...sample,request_id:id(6),owner_approved:true,owner_approval:{approved:true,role:'owner'}});
 assert.equal(writes.length,0,'Self-asserted approval produced a persistent side effect');
 assert.ok([400,401,403,409,422].includes(r.status),'Forged approval not explicitly denied');
});
