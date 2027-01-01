'use strict';
// Public checkout page for one invoice: checkout.html#t=<token>.
// The token stays in the URL hash, so it is never sent to the server or in a Referer.
// Reads the invoice through the public checkout_invoice() database function
// (see supabase/storefront/invoice_checkout_links_REVIEW_ONLY.sql). No card data.
(function(){
 // Where customers send money. Keep in step with Tools → Settings in the dashboard.
 const PAY_TO={venmo:'persenapparel',appleCash:'(631) 644-0633',checksPayableTo:'Persen Apparel'};
 const app=document.getElementById('app');
 const cfg=window.PERSEN_CONFIG||{};
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 function message(title,text){app.innerHTML=`<div class="co-msg"><h1>${esc(title)}</h1><p>${esc(text)}</p></div>`}
 let token='',current=null;
 const readToken=()=>(/(?:^|[#&])t=([a-f0-9]{48})(?:&|$)/.exec(location.hash)||[])[1]||'';
 async function rpc(name,body){
  if(!cfg.supabaseUrl||!cfg.supabasePublishableKey)throw Error('not-configured');
  const r=await fetch(String(cfg.supabaseUrl).replace(/\/$/,'')+'/rest/v1/rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.supabasePublishableKey,Authorization:'Bearer '+cfg.supabasePublishableKey},body:JSON.stringify(body)});
  if(r.status===404)throw Error('not-set-up');
  if(!r.ok)throw Error('failed');
  return r.json();
 }
 function draw(inv){
  current=inv;
  const p=PersenCheckout.page(inv,{needsSignature:!!inv.needs_signature,signUrl:String(cfg.storefrontUrl||'https://persenapparel.com').replace(/\/$/,'')+'/#/account',deposit:window.PersenTools?.deposit(inv,Number(inv.paid||0))||null,paid:Number(inv.paid||0),payTo:PAY_TO,mode:'live',logo:'assets/brand/soundside-mark.svg',claimed:inv.claimed_method?{method:inv.claimed_method,at:inv.claimed_at}:null});
  document.title=p.title;
  document.getElementById('co-style').textContent+=p.css;
  app.innerHTML=p.body;
 }
 async function load(){
  token=readToken();
  if(!token){message('Link not complete','This checkout link is missing part of its address. Please open the full link you were sent.');return}
  try{
   const inv=await rpc('checkout_invoice',{p_token:token});
   if(!inv){message('This link is no longer active','It may have expired or been replaced. Ask Persen Apparel for a new link.');return}
   draw(inv);
  }catch(err){message('We could not load your order',err.message==='not-set-up'?'Online checkout links are not switched on yet. Please pay using the invoice you were sent.':'Please check your connection and try again.')}
 }
 document.addEventListener('click',async e=>{
  const c=e.target.closest('[data-classic]');
  if(c&&current&&window.PersenClassic){const paid=Number(current.paid||0);if(!PersenClassic.open(current,{logo:new URL('assets/brand/soundside-mark.svg',location.href).href,paid,balance:Math.max(0,Number(current.total||0)-paid),receipt:c.dataset.classic==='receipt',signed:!!current.signed}))alert('Please allow pop-ups to open the PDF.');return}
  const b=e.target.closest('[data-claim]');if(!b)return;
  const out=document.getElementById('claim-msg');b.disabled=true;
  try{const ok=await rpc('checkout_mark_sent',{p_token:token,p_method:b.dataset.claim});if(out)out.textContent=ok?'Thanks! Persen Apparel will confirm your payment.':'Could not save that. Please reply to the message you got this link from.';if(ok)setTimeout(load,800)}
  catch(_){if(out)out.textContent='Could not save that. Please reply to the message you got this link from.'}
  finally{b.disabled=false}
 });
 window.addEventListener('hashchange',load);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',load);else load();
})();
