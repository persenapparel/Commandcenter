// This endpoint lives in the event register's project. Customer identities are verified by the storefront project.
const opens = Date.parse('2026-12-01T05:00:00Z');
const prod = 'https://icxeuhkqxxhdkfdappio.supabase.co';
const prodKey = 'sb_publishable_c1AgR8hkmf4eTVq8uPVy3Q_6DeuExsS';
const db = Deno.env.get('SUPABASE_URL');
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const headers = {'apikey':service,'Authorization':'Bearer '+service,'Content-Type':'application/json'};
const mediaBucket='holiday-campaign';
const getEnv=(key)=>Deno.env.get(key)||'';
const error=(code,message)=>Object.assign(new Error(message),{code});
async function rpc(name,args={}) {
  const res=await fetch(db+'/rest/v1/rpc/holiday_'+name,{method:'POST',headers,body:JSON.stringify(args)});
  if(!res.ok){const e=await res.json().catch(()=>({}));throw error(e.code==='P0001'?409:503,e.code==='P0001'?e.message:'Store service temporarily unavailable.');}
  const text=await res.text();return text?JSON.parse(text):null;
}
async function identity(request,owner=false,optional=false) {
  const token=request.headers.get('authorization');
  if(!token&&optional)return null;
  if(!token?.startsWith('Bearer '))throw error(401,'Please sign in.');
  const h={apikey:prodKey,Authorization:token};
  const response=await fetch(prod+'/auth/v1/user',{headers:h});
  if(!response.ok)throw error(401,'Please sign in again.');
  const user=await response.json();
  if(!user.id||!user.email||!user.email_confirmed_at||user.is_anonymous)throw error(403,'Verify your account email first.');
  if(owner){
    const r=await fetch(prod+'/rest/v1/admin_users?select=user_id&user_id=eq.'+encodeURIComponent(user.id),{headers:h});
    if(!r.ok || !(await r.json()).some(row=>row.user_id===user.id))throw error(403,'Owner access required.');
  }
  return user;
}
const reply=(body,status=200,extra={})=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff',...extra}});
async function readBody(req){
  if(!req.headers.get('content-type')?.includes('application/json'))throw error(415,'Send JSON.');
  const reader=req.body?.getReader();let size=0,parts=[];
  if(!reader)throw error(400,'Empty request.');
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>16000){await reader.cancel();throw error(413,'Request too large.');}parts.push(value);}
  try{return JSON.parse(await new Blob(parts).text());}catch{throw error(400,'Invalid request.');}
}
async function digest(value){const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');}
// Guest capabilities are not customer accounts. Never use an email address or caller-provided UUID as an identity.
const guestIdentitySecret=()=>getEnv('HOLIDAY_GUEST_ID_SECRET')||service||'';
const guestMaxUnits=()=>{const n=Number(getEnv('HOLIDAY_GUEST_MAX_UNITS')||'6');return Number.isInteger(n)&&n>=1&&n<=6?n:0;};
const guestEnabled=()=>getEnv('HOLIDAY_GUEST_CHECKOUT_APPROVED')==='true'&&guestIdentitySecret().length>=32&&guestMaxUnits()>0;
const challengeConfigured=()=>!!getEnv('HOLIDAY_GUEST_TURNSTILE_SECRET')&&!!getEnv('HOLIDAY_GUEST_TURNSTILE_SITE_KEY');
async function guestCustomer(capability){
  if(typeof capability!=='string'||!/^[0-9a-f]{64}$/.test(capability))throw error(400,'Guest session unavailable. Return to checkout.');
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(guestIdentitySecret()),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('holiday-guest-v1|'+capability)));
  // Version 8 is a separate synthetic identity namespace; the storefront Auth users use v4 UUIDs.
  bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes.slice(0,16),x=>x.toString(16).padStart(2,'0')).join('');
  return hex.slice(0,8)+'-'+hex.slice(8,12)+'-'+hex.slice(12,16)+'-'+hex.slice(16,20)+'-'+hex.slice(20);
}
async function guestChallenge(token){
  if(typeof token!=='string'||!token||token.length>2048)throw error(400,'Complete the guest security check.');
  const r=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret:getEnv('HOLIDAY_GUEST_TURNSTILE_SECRET'),response:token}),signal:AbortSignal.timeout(8000)});
  if(!r.ok)throw error(503,'Guest security check temporarily unavailable.');
  const v=await r.json();
  if(v.success!==true||v.action!=='holiday_guest_order'||!['persenapparel.com','www.persenapparel.com'].includes(v.hostname))throw error(400,'Complete a new guest security check.');
}
function storageUrl(path){return db+'/storage/v1'+path;}
function signedUrl(value){if(typeof value!=='string')throw error(503,'Media unavailable.');return new URL(value.startsWith('/storage/v1/')?value:'/storage/v1'+value,db).href;}
function validPath(path,kind){return typeof path==='string'&&new RegExp('^'+kind+'-[0-9a-f-]{36}\\.'+(kind==='video'?'mp4':'(webp|jpg|png)')+'$').test(path);}
async function signRead(path){
  const r=await fetch(storageUrl('/object/sign/'+mediaBucket+'/'+path),{method:'POST',headers,body:JSON.stringify({expiresIn:3600})});
  if(!r.ok)throw error(503,'Media unavailable.');return signedUrl((await r.json()).signedURL);
}
async function sendMail(){
  const key=getEnv('RESEND_TRANSACTIONAL_API_KEY'),from=getEnv('RESEND_RECEIPTS_FROM');
  if(!key||!from)return;
  const jobs=await rpc('mail_claim');
  for(const job of jobs){
    const reference=job.id.slice(0,8).toUpperCase();const studio=job.kind==='studio';
    const amount=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(job.total/100);
    const formatMoney=cents=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
    const items=(job.items||[]).map(item=>item.name+' · '+item.color+' · '+item.size+' × '+item.qty+' — '+formatMoney(item.unit_price*item.qty)).join('\n');
    const payment=job.refunded>0?'Recorded payment: '+formatMoney(job.paid||0)+'. Recorded refunds: '+formatMoney(job.refunded)+'.':job.paid===job.total?'Payment recorded in full.':job.status==='cancelled'||job.status==='expired'?'No payment requested.':job.method==='venmo'?'Payment is pending verification. Keep your order reference and contact Persen Apparel with questions.':'Payment pending at pickup.';
    const destination=job.fulfillment==='shipping'?'Shipping address: '+job.address:job.fulfillment==='delivery'?'Historical delivery address: '+job.address:'Fulfillment: Free local pickup';
    const updates={paid:'Payment recorded',estimate:'Estimated fulfillment updated',ready:job.fulfillment==='shipping'?'Ready for shipment':'Ready for pickup',ship:'Your order has shipped',cancel:'Your order was cancelled',fulfill:'Your order was collected'};
    const title=studio?'New Christmas order':updates[job.event]||'Your Persen Apparel order';
    const detail=job.event==='estimate'?(job.estimated_date?'Estimated date (not guaranteed): '+job.estimated_date:'The estimated date is being reviewed.'):job.event==='ship'?'Carrier: '+job.carrier+'\nTracking number: '+job.tracking_number:job.event==='cancel'?'Your order has been cancelled. Contact us with any questions.':job.event==='ready'?(job.fulfillment==='shipping'?'Your items are ready for dispatch. Tracking will follow once shipped.':'Your order is ready for pickup. Contact us to coordinate collection.'):'Keep this email and your order reference for status questions.';
    const plain=(studio?'A new Christmas order is ready to review in Command Center.':title+'.')+'\n\n'+items+'\n\nMerchandise subtotal: '+formatMoney(job.subtotal??job.total)+'\nDiscount: '+formatMoney(job.discount??0)+'\nShipping: '+formatMoney(job.shipping??0)+'\nTotal before applicable tax: '+amount+'\n'+destination+'\n'+payment+'\n'+detail+'\nhttps://persenapparel.com/';
    const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'holiday-'+job.kind+'-'+job.id},body:JSON.stringify({from,to:[studio?'service@persenapparel.com':job.email],reply_to:'service@persenapparel.com',subject:title+' '+reference,text:plain+'\n\nOrder reference '+job.id+'\nPersen Apparel · Long Island, NY'})});
    if(r.ok)await rpc('mail_sent',{p_order:job.id,p_kind:job.kind});
  }
}
async function execute(req) {
  const path=new URL(req.url).pathname.split('/holiday-store').pop().replace(/^\/+|\/+$/g,'');
  const get=req.method==='GET',post=req.method==='POST';
  if ((get && path === 'health') || ['catalog','order','guest-order','film','quote','options'].includes(path) || path.startsWith('media/')) {
    const status = await rpc('release_status');
    if (!status || !['countdown','open'].includes(status.phase) || Date.parse(status.release_at)!==opens) throw error(503,'Store service temporarily unavailable.');
    if (get && path === 'health') return reply({phase:status.phase, releaseAt:status.release_at, emailConfigured:!!(getEnv('RESEND_TRANSACTIONAL_API_KEY')&&getEnv('RESEND_RECEIPTS_FROM'))});
    if (status.phase !== 'open') return reply({error:'The collection is not yet available.'},423);
  }
  // Owner enables ordering after inventory and fulfillment are confirmed.
  // Tax approval records the account holder's decision, independently of the reveal.
  const ordering = getEnv('HOLIDAY_ORDERS_APPROVED') === 'true' &&
    getEnv('HOLIDAY_TAX_HANDLING_CONFIRMED') === 'true';
  if (post && ['order', 'guest-order', 'quote'].includes(path) && !ordering) {
    return reply({error:'Ordering is paused while we confirm availability.'}, 423);
  }
  if(get&&path==='options')return reply({ordering,guest:ordering&&guestEnabled(),guestSiteKey:ordering&&guestEnabled()&&challengeConfigured()?getEnv('HOLIDAY_GUEST_TURNSTILE_SITE_KEY'):null,guestMaxUnits:ordering&&guestEnabled()?guestMaxUnits():null,shipping:getEnv('HOLIDAY_SHIPPING_APPROVED')==='true'&&getEnv('HOLIDAY_MERCHANT_PAYMENT_APPROVED')==='true',venmo:getEnv('HOLIDAY_MERCHANT_PAYMENT_APPROVED')==='true'});
  if(get&&path==='catalog')return reply(await rpc('catalog'));
  if(get&&path.startsWith('media/')){
    const key=path.slice(6);if(!/^[a-z0-9-]{1,70}$/.test(key))return reply({error:'Image unavailable.'},404);
    const data=await rpc('photo',{p_key:key});if(!data)return reply({error:'Image unavailable.'},404);
    return new Response(Uint8Array.from(atob(data),c=>c.charCodeAt(0)),{headers:{'content-type':'image/webp','cache-control':'private, no-store, max-age=0','x-content-type-options':'nosniff'}});
  }
  if(get&&path==='film'){
    const paths=await rpc('film');if(!paths)return reply(null);
    return reply({video:await signRead(paths.video),poster:await signRead(paths.poster)});
  }
  if(post&&path==='quote'){const user=await identity(req),b=await readBody(req);if(!Array.isArray(b.lines)||typeof b.code!=='string'||b.code.length>32||!['shipping','pickup'].includes(b.fulfillment))throw error(400,'Check your discount code and bag.');const bucket=await digest(service+'|quote|'+user.id);if(!await rpc('rate',{p_bucket:bucket}))throw error(429,'Too many attempts. Try again in 15 minutes.');return reply(await rpc('quote',{p_customer:user.id,p_code:b.code,p_lines:b.lines,p_fulfillment:b.fulfillment}));}
  if(post&&path==='guest-order'){
    if(!guestEnabled())throw error(423,'Guest checkout is currently unavailable.');
    if(req.headers.has('authorization'))throw error(400,'Use the separate account checkout.');
    const b=await readBody(req);
    if(!b||typeof b.details!=='object'||!b.details||!Array.isArray(b.lines)||typeof b.request!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(b.request))throw error(400,'Check your bag and contact details.');
    const email=typeof b.details.email==='string'?b.details.email.trim().toLowerCase():'';
    if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw error(400,'Enter a valid contact email.');
    // Per-account discounts must not be bypassable by creating fresh guest identities.
    if(b.details.discount_code||Number(b.details.expected_discount||0)!==0)throw error(400,'Sign in to use a discount code.');
    const max=guestMaxUnits();
    if(!b.lines.length||b.lines.length>24||b.lines.some(l=>!Number.isSafeInteger(l?.qty)||l.qty<1)||b.lines.reduce((n,l)=>n+l.qty,0)>max)throw error(400,'Guest quantity limit exceeded. Sign in or contact us for larger orders.');
    if(b.details.fulfillment==='shipping'&&(getEnv('HOLIDAY_SHIPPING_APPROVED')!=='true'||getEnv('HOLIDAY_MERCHANT_PAYMENT_APPROVED')!=='true'))throw error(409,'Shipping is not yet available. Please choose local pickup.');
    if(b.details.method==='venmo'&&getEnv('HOLIDAY_MERCHANT_PAYMENT_APPROVED')!=='true')throw error(409,'This payment method is not yet available.');
    const customer=await guestCustomer(b.guestCapability);
    if(challengeConfigured())await guestChallenge(b.challenge);
    // Shared budget also applies to direct requests, so rotating emails or sessions cannot evade it.
    // Existing database limiter uses an atomic fixed 15-minute window.
    for(const part of ['guest-global-v1','guest-email|'+email,'guest-customer|'+customer,...(challengeConfigured()?['guest-challenge|'+b.challenge]:[])]){
      if(!await rpc('rate',{p_bucket:await digest(service+'|'+part)}))throw error(429,'Too many attempts. Try again in 15 minutes.');
    }
    const details={...b.details,email,discount_code:'',expected_discount:0};
    const placed=await rpc('order',{p_request:b.request,p_customer:customer,p_details:details,p_lines:b.lines});
    EdgeRuntime.waitUntil(sendMail().catch(()=>{}));
    return reply(placed,201);
  }
  if(post&&path==='order'){
    const user=await identity(req), b=await readBody(req);
    if(!b.details||!Array.isArray(b.lines)||!b.request)throw error(400,'Check your bag and contact details.');
    if(b.details.fulfillment==='shipping'&&getEnv('HOLIDAY_SHIPPING_APPROVED')!=='true')throw error(409,'Shipping is not yet available. Please choose local pickup.');
    if(b.details.method==='venmo'&&getEnv('HOLIDAY_MERCHANT_PAYMENT_APPROVED')!=='true')throw error(409,'This payment method is not yet available.');
    b.details.email=user.email;
    const ip=(req.headers.get('x-forwarded-for')||'direct').split(',').at(-1).trim();
    const bucket=await digest(service+ip+'|'+String(b.details.email??'').trim().toLowerCase());
    if(!await rpc('rate',{p_bucket:bucket}))throw error(429,'Too many attempts. Try again in 15 minutes.');
    const placed=await rpc('order',{p_request:b.request,p_customer:user.id,p_details:b.details,p_lines:b.lines});
    EdgeRuntime.waitUntil(sendMail().catch(()=>{}));
    return reply(placed,201);
  }
  if(post&&path==='dispatch'){
    const token=req.headers.get('x-holiday-job')||'';
    if(token.length<32||!await rpc('job_allowed',{p_token:token}))throw error(403,'Worker access required.');
    await sendMail();return reply({ok:true});
  }
  if(get&&path==='account'){const u=await identity(req);return reply(await rpc('account',{p_customer:u.id}));}
  if(!['manage','dashboard','upload','discounts'].includes(path))throw error(404,'Page unavailable.');
  const owner=await identity(req,true);
  if(get&&path==='discounts')return reply(await rpc('discounts'));
  if(get&&path==='dashboard'){const dashboard=await rpc('dashboard');return reply({...dashboard,discounts:await rpc('discounts')});}
  if(!post)throw error(405,'Method unavailable.');
  const b=await readBody(req);
  if(path==='upload'){
    const kind=b.kind,types={video:{'video/mp4':'mp4'},poster:{'image/webp':'webp','image/jpeg':'jpg','image/png':'png'}};
    const ext=types[kind]?.[b.type];if(!ext||!(b.size>0&&b.size<=(kind==='video'?50:5)*1024*1024))throw error(400,'Choose an MP4 up to 50 MB and a poster up to 5 MB.');
    const key=kind+'-'+crypto.randomUUID()+'.'+ext;
    const res=await fetch(storageUrl('/object/upload/sign/'+mediaBucket+'/'+key),{method:'POST',headers,body:'{}'});
    if(!res.ok)throw error(503,'Private upload unavailable.');
    const data=await res.json();return reply({key,url:signedUrl(data.url)});
  }
  if(path==='manage'){
    if(b.change?.action==='film'&&(b.change.video||b.change.poster)){
      for(const kind of ['video','poster']){
        const key=b.change[kind];if(!validPath(key,kind))throw error(400,'Upload both the film and its poster.');
        const check=await fetch(storageUrl('/object/info/'+mediaBucket+'/'+key),{method:'GET',headers});if(!check.ok)throw error(400,'Finish uploading both files first.');
      }
    }
    await rpc('manage',{p_actor:owner.id,p_request:b.request,p_change:b.change});EdgeRuntime.waitUntil(sendMail().catch(()=>{}));return reply({ok:true});
  }
  throw error(405,'Method unavailable.');
}
Deno.serve(async req=>{
  const origin=req.headers.get('origin')||'';
  const cors={'Vary':'Origin','Access-Control-Allow-Headers':'authorization,content-type,apikey','Access-Control-Allow-Methods':'GET,POST,OPTIONS'};
  if(/^https:\/\/(?:[a-z0-9-]+\.)*persenapparel\.com$/.test(origin))cors['Access-Control-Allow-Origin']=origin;
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  let response;try{response=await execute(req);}catch(e){response=reply({error:e.code?e.message:'The store is temporarily unavailable.'},e.code||503);}
  for(const [name,value] of Object.entries(cors))response.headers.set(name,value);
  return response;
});
