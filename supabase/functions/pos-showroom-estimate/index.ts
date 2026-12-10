// Authenticates with the POS user JWT and the actual in-memory badge/PIN shift.
// Live estimates cross projects through a signed, estimate-only endpoint.
// The cashier never receives a service credential or the signing key.
import { normalizeEstimate, commandCenterEstimate } from "../_shared/showroom-estimate-model.mjs";
import { estimateEmail } from "../_shared/showroom-estimate-email.mjs";
import { destinationHeaders, destinationKey } from "../_shared/pos-estimate-destination.mjs";
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SECRET=/^[0-9a-f]{64}$/i;
const POS="https://naaqcspvbntzdtwuchrr.supabase.co";
const LIVE_CC="https://icxeuhkqxxhdkfdappio.supabase.co";
const LIVE_REGISTER="https://pos.persenapparel.com";
const env=(name:string)=>Deno.env.get(name)||"";
const apiHeaders=(key:string,token:string=key)=>({"apikey":key,"Authorization":"Bearer "+token,"Content-Type":"application/json"});
const canonical=(v:unknown):string=>JSON.stringify(v,(_k,x)=>x&&typeof x==="object"&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
async function request(url:string,opts:RequestInit){
 const res=await fetch(url,{...opts,signal:AbortSignal.timeout(15000),redirect:"error"});
 if(!res.ok)throw new Error("Remote request rejected");
 return await res.json();
}
async function approvalDigest(snapshot:unknown){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonical(snapshot)));
 return Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("");
}
async function estimateNumber(staff:string,register:string,id:string,kind:string){
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode("persen-pos-estimate-v1:"+staff+":"+register+":"+id));
 return (kind==="Invoice"?"INV-POS-":"EST-POS-")+Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,"0")).join("").slice(0,48).toUpperCase();
}
Deno.serve(async req=>{
 const origin=req.headers.get("origin")||"";
 const live=origin===LIVE_REGISTER;
 const allowedOrigin=live?LIVE_REGISTER:env("POS_ESTIMATE_ALLOWED_ORIGIN");
 const headers:Record<string,string>={"Content-Type":"application/json","Cache-Control":"no-store","Vary":"Origin"};
 if(allowedOrigin&&origin===allowedOrigin){headers["Access-Control-Allow-Origin"]=origin;headers["Access-Control-Allow-Headers"]="authorization, apikey, content-type, x-client-info";headers["Access-Control-Allow-Methods"]="POST, OPTIONS";}
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(!allowedOrigin||origin!==allowedOrigin)return reply(403,{error:"Origin denied"});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{error:"Method denied"});
 if((!live&&env("POS_ESTIMATES_ENABLED")!=="YES")||env("SUPABASE_URL")!==POS)return reply(503,{error:"Estimates are disabled"});
 const cc=env("COMMAND_CENTER_ESTIMATE_PROJECT_URL"),ccKey=env("COMMAND_CENTER_ESTIMATE_SERVICE_ROLE_KEY");
 const posKey=env("SUPABASE_ANON_KEY"),posService=env("SUPABASE_SERVICE_ROLE_KEY");
 if(!posKey||!posService||(!live&&(!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(cc)||cc===POS||!ccKey||cc===LIVE_CC)))
  return reply(503,{error:"Estimate bridge not approved"});
 const auth=req.headers.get("authorization")||"";
 if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth))return reply(401,{error:"Authentication required"});
 let body;
 try{const raw=await req.text();if(raw.length>65000)return reply(413,{error:"Request too large"});body=JSON.parse(raw)}catch{return reply(400,{error:"Invalid request"})}
 if(!body||!UUID.test(body.shift_id||"")||!UUID.test(body.register_id||"")||!SECRET.test(body.shift_secret||""))return reply(400,{error:"Invalid request"});
 const proof={p_shift:body.shift_id,p_secret:body.shift_secret,p_register:body.register_id};
 const staffRPC=(name:string,args:unknown)=>request(POS+"/rest/v1/rpc/"+name,{method:"POST",headers:apiHeaders(posKey,auth.slice(7)),body:JSON.stringify(args)});
 const liveDestination=async (payload:unknown)=>{
  const body=JSON.stringify(payload);
  const key=await destinationKey(POS,posService);
  return request(LIVE_CC+"/functions/v1/pos-estimate-destination",{method:"POST",headers:await destinationHeaders(key,body),body});
 };
 if(body.action==="status"||body.action==="acknowledge"){
  try{
   if(body.action==="status"){
    const status=await staffRPC("pos_estimate_recovery_status",proof);
    if(!status||typeof status!=="object"||Array.isArray(status))throw Error("Invalid recovery status");
    const enabled=status.state==="clear" && await staffRPC("pos_estimate_register_enabled",proof).catch(()=>false)===true;
    const estimate=enabled&&(!live||(await liveDestination({action:"status"}).catch(()=>null))?.ready===true);
    return reply(200,{...status,register_features:{estimate,invoice:estimate&&(live||env("POS_DRAFT_INVOICES_ENABLED")==="YES")}});
   }
   if(!UUID.test(body.request_id||"")||!/^(EST|INV)-POS-[A-F0-9]{48}$/.test(body.invoice_number||""))return reply(400,{error:"Invalid recovery request"});
   if(await staffRPC("pos_estimate_acknowledge",{...proof,p_request:body.request_id,p_number:body.invoice_number})!==true)return reply(409,{error:"Estimate recovery not confirmed"});
   return reply(200,{acknowledged:true});
  }catch{return reply(503,{error:"Estimate recovery unavailable"});}
 }
 if((body.action!==undefined&&body.action!=="save")||!UUID.test(body.request_id||"")||typeof body.print!=="boolean"||(body.email!==undefined&&typeof body.email!=="boolean"))return reply(400,{error:"Invalid request"});
 const emailRequested=body.email===true;
 const kind=body.document_kind===undefined?'Estimate':body.document_kind;
 if(kind!=='Estimate'&&kind!=='Invoice')return reply(400,{error:'Invalid document type'});
 // Register invoices are saved to Command Center as drafts only. The owner approves them there with
 // the approval PIN before a customer sees them, so the register may not print or email them.
 if(kind==='Invoice'&&((!live&&env('POS_DRAFT_INVOICES_ENABLED')!=='YES')||body.print||emailRequested))return reply(403,{error:'Unsigned invoices cannot be sent or printed for customers'});
 let normalized,record;
 try{normalized=normalizeEstimate(body.estimate);record={...commandCenterEstimate(normalized),document_type:kind}}catch{return reply(400,{error:"Invalid estimate details"})}
 if(typeof body.owner_badge!=="string"||body.owner_badge.trim().length<8||body.owner_badge.length>256||
    typeof body.owner_pin!=="string"||body.owner_pin.length<6||body.owner_pin.length>128)
  return reply(403,{error:"Owner badge and PIN required for this estimate"});
 // The trusted server, not the employee browser, hashes the exact normalized
 // estimate, request, shift, register and print choice before verifying both factors.
 const details=await approvalDigest({version:1,...(kind==='Invoice'?{document_kind:kind}:{}),request_id:body.request_id,shift_id:body.shift_id,register_id:body.register_id,estimate:normalized,print:body.print,email:emailRequested});
 let staff;
 try{staff=await request(POS+"/rest/v1/rpc/pos_estimate_approve",{method:"POST",headers:apiHeaders(posKey,auth.slice(7)),body:JSON.stringify({p_shift:body.shift_id,p_secret:body.shift_secret,p_register:body.register_id,p_request:body.request_id,p_details_sha256:details,p_owner_badge:body.owner_badge,p_owner_pin:body.owner_pin,...(kind==='Invoice'?{p_document_kind:kind}:{})})});
 if(staff?.approved!==true||(kind==='Invoice'&&staff.document_kind!==kind)||staff.request_id!==body.request_id||staff.details_sha256!==details||!UUID.test(staff.staff_id||"")||!UUID.test(staff.owner_id||"")||staff.register_id!==body.register_id||!["owner","cashier"].includes(staff.role))throw Error("denied");
 }catch{return reply(403,{error:"Employee or owner estimate approval denied"})}
 finally{delete body.owner_badge;delete body.owner_pin;}
 const number=await estimateNumber(staff.staff_id,staff.register_id,body.request_id,kind);
 // Deterministic server-generated unique invoice_number makes retry safe even
 // when the original response is lost. Never update a pre-existing record.
 const base=cc+"/rest/v1/business_invoices", h=apiHeaders(ccKey);
 let saved;
 try{
  if(live) {
   saved=await liveDestination({action:"save",invoice_number:number,document_kind:kind,estimate:normalized});
  } else {
   await request(base+"?on_conflict=invoice_number",{method:"POST",headers:{...h,Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify({...record,invoice_number:number})});
   const rows=await request(base+"?invoice_number=eq."+encodeURIComponent(number)+"&select=id,invoice_number,document_type,status,customer_name,customer_email,customer_organization,line_items,subtotal,shipping,tax_amount,discount_type,discount_value,discount_amount,total,public_notes,created_at",{headers:h});
   if(!Array.isArray(rows)||rows.length!==1)throw Error("No record");
   saved=rows[0];
  }
  const same=Object.entries(record).every(([k,v])=>canonical(saved[k])===canonical(v));
  if(!same||!UUID.test(saved.id||"")||saved.invoice_number!==number)return reply(409,{error:"Estimate request conflicts with existing document"});
 }catch{return reply(503,{error:"Estimate save not confirmed; retry same request"})}
 // Persist confirmation before returning success; otherwise keep the durable
 // unresolved approval and require reconciliation. Never acknowledge here.
 try{
  const confirmed=await request(POS+"/rest/v1/rpc/pos_estimate_mark_confirmed",{method:"POST",headers:apiHeaders(posService),body:JSON.stringify({p_staff:staff.staff_id,p_register:staff.register_id,p_request:body.request_id,p_details_sha256:details,p_number:number})});
  if(confirmed!==true)throw Error("Confirmation not persisted");
 }catch{return reply(503,{error:"Estimate recovery not confirmed; retry the original request"});}
 let printQueued=false;
 if(body.print){
  try{
   // Recheck permission before any secondary effect. A queued estimate can
   // never reach a sale or drawer queue. Only verified persisted data is used.
   const again=await request(POS+"/rest/v1/rpc/pos_estimate_authorize",{method:"POST",headers:apiHeaders(posKey,auth.slice(7)),body:JSON.stringify({p_shift:body.shift_id,p_secret:body.shift_secret,p_register:body.register_id})});
   if(again.staff_id!==staff.staff_id||again.owner_id!==staff.owner_id||again.register_id!==staff.register_id)throw Error("denied");
   await request(POS+"/rest/v1/pos_estimate_print_jobs?on_conflict=estimate_number",{method:"POST",headers:{...apiHeaders(posService),Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify({estimate_number:number,owner_id:staff.owner_id,register_id:staff.register_id,payload:{...normalized,document_type:"Estimate",invoice_number:number,created_at:saved.created_at}})});
   const rows=await request(POS+"/rest/v1/pos_estimate_print_jobs?estimate_number=eq."+encodeURIComponent(number)+"&owner_id=eq."+staff.owner_id+"&register_id=eq."+staff.register_id+"&select=state",{headers:apiHeaders(posService)});
   printQueued=Array.isArray(rows)&&rows.length===1&&["queued","claimed","submitted"].includes(rows[0].state);
  }catch{/* saved estimate remains valid; do not fabricate a print confirmation */}
 }
 let emailSubmitted=false;
 if(emailRequested&&env("POS_ESTIMATE_EMAIL_ENABLED")==="YES"&&env("RESEND_API_KEY")&&env("POS_ESTIMATE_EMAIL_FROM")){
  try{
   const again=await staffRPC("pos_estimate_authorize",proof);
   if(again.staff_id!==staff.staff_id||again.owner_id!==staff.owner_id||again.register_id!==staff.register_id)throw Error("denied");
   const jobs=POS+"/rest/v1/pos_estimate_email_jobs";
   const key="?estimate_number=eq."+encodeURIComponent(number)+"&owner_id=eq."+staff.owner_id+"&register_id=eq."+staff.register_id;
   const payload=estimateEmail(normalized,number,env("POS_ESTIMATE_EMAIL_FROM"));
   const claimed=await request(jobs+"?on_conflict=estimate_number",{method:"POST",headers:{...apiHeaders(posService),Prefer:"resolution=ignore-duplicates,return=representation"},body:JSON.stringify({estimate_number:number,owner_id:staff.owner_id,register_id:staff.register_id})});
   // Only the invocation that inserted the claim may send. No automatic resend
   // after an ambiguous provider response or an interrupted delivery.
   if(Array.isArray(claimed)&&claimed.length===1&&claimed[0].estimate_number===number&&claimed[0].state==="claimed"){
    const sent=await request("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+env("RESEND_API_KEY"),"Content-Type":"application/json","Idempotency-Key":"persen-estimate-"+number},body:JSON.stringify(payload)});
    if(typeof sent.id!=="string"||!sent.id)throw Error("Provider response unconfirmed");
    await request(jobs+key+"&state=eq.claimed",{method:"PATCH",headers:{...apiHeaders(posService),Prefer:"return=representation"},body:JSON.stringify({state:"submitted",provider_id:sent.id,finished_at:new Date().toISOString()})});
   }
   const rows=await request(jobs+key+"&select=state",{headers:apiHeaders(posService)});
   emailSubmitted=Array.isArray(rows)&&rows.length===1&&rows[0].state==="submitted";
  }catch{/* The estimate is saved. Do not claim email delivery or retry blindly. */}
 }
 return reply(200,{document_type:kind,invoice_number:number,total_cents:normalized.total_cents,print_queued:printQueued,email_submitted:emailSubmitted,tracking_url:kind==="Estimate"?"https://persenapparel.com/track-estimate":null});
});
