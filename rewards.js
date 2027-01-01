'use strict';
// Rewards & affiliates (Dec 31 2026, preview branch). Needs website database/20261231_rewards.sql (not applied yet).
// No money moves here. Gift cards are issued after you are paid by cash or Venmo. Referral credit and affiliate
// commission are recorded by you once an order is paid in full, and you pay affiliates yourself, then press Mark paid.
window.PersenRewards=(()=>{
 const CC=()=>window.PersenCC;
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const usd=n=>'$'+Number(n||0).toFixed(2);
 const r2=n=>Math.round(Number(n||0)*100)/100;
 const day=d=>d?new Date(d).toLocaleDateString('en-US',{month:'short',day:'numeric'}):'';
 const ABC='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
 const newCode=()=>{const a=new Uint32Array(8);crypto.getRandomValues(a);const p=[...a].map(n=>ABC[n%32]).join('');return `SS-${p.slice(0,4)}-${p.slice(4)}`};
 let state={loaded:false,off:false,error:'',cards:[],affs:[],comms:[],credits:[],tagged:[],refCredit:'',terms:''},wired=false;
 const notReady=e=>/gift_cards|affiliate|referral|schema cache|does not exist/i.test(String(e?.message||e));
 async function q(p){const r=await p;if(r.error)throw r.error;return r.data}
 async function load(){try{const db=PA.db;const [cards,affs,comms,credits,site,tagged]=await Promise.all([
   q(db.from('gift_cards').select('id,code,amount,balance,note,active,created_at').order('created_at',{ascending:false})),
   q(db.from('affiliates').select('id,name,phone,how_sell,payout_method,status,code,rate_pct,credit_rate_pct,created_at').order('created_at',{ascending:false})),
   q(db.from('affiliate_commissions').select('id,affiliate_id,quote_id,garment_subtotal,rate_pct,amount,status,paid_at,created_at').order('created_at',{ascending:false})),
   q(db.from('referral_credits').select('id,referrer_id,quote_id,amount,status,created_at').order('created_at',{ascending:false})),
   q(db.from('site_content').select('key,value').in('key',['referral_credit','affiliate_terms'])),
   q(db.from('quote_requests').select('id,contact_name,status,design_summary,created_at').order('created_at',{ascending:false}).limit(200))]);
   const sv=k=>(site||[]).find(r=>r.key===k)?.value??'';
   state={...state,loaded:true,off:false,error:'',cards,affs,comms,credits,refCredit:sv('referral_credit'),terms:sv('affiliate_terms'),
    tagged:(tagged||[]).filter(r=>r.design_summary?.referral_code||r.design_summary?.affiliate_code||r.design_summary?.gift_card)}}
  catch(e){state={...state,loaded:true,off:notReady(e),error:notReady(e)?'':String(e.message||e)}}}
 function view(){return `<section class="owner-section rw" id="rw-root"><div class="owner-row"><div><h2>Rewards &amp; affiliates</h2><p>Gift cards, friend referrals and your affiliate sellers. Nothing here charges or pays anyone. You pay by hand, then record it.</p></div></div><div id="rw-body"><p>Loading…</p></div></section>`}
 function body(){if(!state.loaded)return '<p>Loading…</p>';
  if(state.off)return '<div class="rw-off"><b>Switches on after setup.</b> These tables come from the website file database/20261231_rewards.sql, which has not been run yet. Nothing to do here until you say yes to it.</div>';
  if(state.error)return `<div class="rw-off">Could not load: ${esc(state.error)}</div>`;
  const owedBy=id=>r2(state.comms.filter(c=>c.affiliate_id===id&&c.status!=='Paid').reduce((n,c)=>n+Number(c.amount),0));
  const affName=id=>state.affs.find(a=>a.id===id)?.name||'Affiliate';
  const totalOwed=r2(state.comms.filter(c=>c.status!=='Paid').reduce((n,c)=>n+Number(c.amount),0));
  const pending=state.affs.filter(a=>a.status==='Pending');
  return `<div class="rw-tiles"><div><span>Gift card balance out</span><b>${usd(state.cards.filter(c=>c.active).reduce((n,c)=>n+Number(c.balance),0))}</b></div><div><span>Owed to affiliates</span><b>${usd(totalOwed)}</b></div><div><span>Applications waiting</span><b>${pending.length}</b></div><div><span>Friend credit owed</span><b>${usd(state.credits.filter(c=>c.status==='Owed').reduce((n,c)=>n+Number(c.amount),0))}</b></div></div>
  <div class="rw-grid">
  <article class="rw-card"><h3>Gift cards</h3><p class="rw-hint">Issue one after the buyer pays you cash or Venmo. They type the code at checkout, and it shows on their order. Take it off when you invoice, then press Use.</p>
   <form id="rw-gift" class="rw-form"><label>Amount<input name="amount" type="number" min="1" max="5000" step="1" required></label><label>How they paid<input name="note" maxlength="300" placeholder="Venmo from Jane, Dec 31"></label><button class="primary" type="submit">Issue gift card</button></form>
   ${state.cards.length?`<table class="rw-table"><thead><tr><th>Code</th><th>Amount</th><th>Left</th><th>Note</th><th></th></tr></thead><tbody>${state.cards.map(c=>`<tr class="${c.active?'':'rw-dim'}"><td><code>${esc(c.code)}</code></td><td>${usd(c.amount)}</td><td>${usd(c.balance)}</td><td>${esc(c.note)}</td><td>${c.active&&c.balance>0?`<button data-rw="use" data-id="${esc(c.id)}">Use</button> <button data-rw="void" data-id="${esc(c.id)}">Turn off</button>`:'Used'}</td></tr>`).join('')}</tbody></table>`:'<p class="rw-hint">No gift cards yet.</p>'}</article>
  <article class="rw-card"><h3>Orders with a code</h3><p class="rw-hint">Record credit only once the invoice is paid in full. Affiliates earn on the garment price only, without size fees.</p>
   ${state.tagged.length?state.tagged.map(r=>{const d=r.design_summary||{},ac=d.affiliate_code,rc=d.referral_code,a=ac&&state.affs.find(x=>x.code===ac),done=state.comms.some(c=>c.quote_id===r.id)||state.credits.some(c=>c.quote_id===r.id);
    return `<div class="rw-row"><div><b>${esc(r.contact_name||'Customer')}</b> · ${esc(day(r.created_at))} · ${esc(r.status||'')}<br><small>${d.gift_card?`Gift card ${esc(d.gift_card.code)} up to ${usd(d.gift_card.credit)}. `:''}${rc?`Friend code ${esc(rc)}. `:''}${ac?`Affiliate code ${esc(ac)}${a?` (${esc(a.name)}, ${a.payout_method==='Store credit'?Number(a.credit_rate_pct):Number(a.rate_pct)}%)`:' (not an approved affiliate)'}. `:''}</small></div><div>${done?'<span class="rw-ok">Recorded</span>':rc?`<button data-rw="ref" data-id="${esc(r.id)}" data-code="${esc(rc)}">Give friend credit</button>`:a&&a.status==='Approved'?`<input class="rw-sub" data-for="${esc(r.id)}" type="number" min="0" step="0.01" placeholder="Garment $" aria-label="Garment subtotal"> <button data-rw="comm" data-id="${esc(r.id)}" data-aff="${esc(a.id)}">Record commission</button>`:''}</div></div>`}).join(''):'<p class="rw-hint">No orders with a code yet.</p>'}
   <form id="rw-refset" class="rw-form"><label>Friend credit per referral<input name="amount" type="number" min="0" max="1000" step="1" value="${esc(state.refCredit)}" placeholder="Not set"></label><button type="submit">Save</button></form></article>
  <article class="rw-card"><h3>Affiliates</h3><p class="rw-hint">Starting rates are placeholders: 5% of the garment price, or 8% as store credit. You can change them per person.</p>
   ${state.affs.length?state.affs.map(a=>`<div class="rw-row"><div><b>${esc(a.name)}</b> · ${esc(a.status)}${a.code?` · code <code>${esc(a.code)}</code>`:''}<br><small>${esc(a.phone)} · wants ${esc(a.payout_method)} · ${esc(a.how_sell)}</small>${a.status==='Approved'?`<br><small>Owed ${usd(owedBy(a.id))}</small>`:''}</div><div>${a.status!=='Approved'?`<input class="rw-code" data-for="${esc(a.id)}" maxlength="16" value="${esc(a.code||String(a.name).replace(/[^A-Za-z0-9]/g,'').toUpperCase().slice(0,10))}" aria-label="Code"> <button class="primary" data-rw="approve" data-id="${esc(a.id)}">Approve</button>`:`<button data-rw="pause" data-id="${esc(a.id)}">Pause</button>`}${a.status==='Pending'?` <button data-rw="decline" data-id="${esc(a.id)}">Decline</button>`:''}</div></div>`).join(''):'<p class="rw-hint">No applications yet.</p>'}
   ${state.comms.some(c=>c.status!=='Paid')?`<h4>Owed</h4><table class="rw-table"><tbody>${state.comms.filter(c=>c.status!=='Paid').map(c=>`<tr><td>${esc(affName(c.affiliate_id))}</td><td>${usd(c.garment_subtotal)} × ${Number(c.rate_pct)}%</td><td><b>${usd(c.amount)}</b></td><td><button data-rw="paid" data-id="${esc(c.id)}">Mark paid</button></td></tr>`).join('')}</tbody></table>`:''}
   <form id="rw-terms" class="rw-form"><label>Program terms (shown on the website)<textarea name="terms" rows="4" maxlength="8000" placeholder="Write your affiliate terms here.">${esc(state.terms)}</textarea></label><button type="submit">Save terms</button></form></article></div>`}
 function draw(){const el=document.getElementById('rw-body');if(el)el.innerHTML=body()}
 async function saveSite(key,value){const {error}=await PA.db.from('site_content').upsert([{key,value,updated_at:new Date().toISOString()}],{onConflict:'key'});if(error)throw error}
 async function act(fn,msg){try{await fn();if(msg)CC().toast(msg);await load();draw()}catch(e){CC().toast('Could not save: '+(e.message||e))}}
 function wire(){if(wired)return;wired=true;
  document.addEventListener('submit',e=>{const f=e.target;if(!f.closest?.('#rw-root'))return;e.preventDefault();const d=new FormData(f);
   if(f.id==='rw-gift'){const amt=r2(d.get('amount'));if(!(amt>0&&amt<=5000))return CC().toast('Enter an amount from $1 to $5,000.');const code=newCode();if(!confirm(`Issue gift card ${code} for ${usd(amt)}? Only do this after you have been paid.`))return;act(()=>q(PA.db.from('gift_cards').insert({code,amount:amt,balance:amt,note:String(d.get('note')||'').slice(0,300)})),`Gift card ${code} issued. Give the buyer this code.`)}
   else if(f.id==='rw-refset'){const v=String(d.get('amount')||'').trim();if(!confirm(v?`Tell customers a paid friend order earns them ${usd(v)} credit?`:'Stop showing a credit amount on the website?'))return;act(()=>saveSite('referral_credit',v),'Friend credit saved.')}
   else if(f.id==='rw-terms'){if(!confirm('Show these terms on the website?'))return;act(()=>saveSite('affiliate_terms',String(d.get('terms')||'').slice(0,8000)),'Terms saved.')}});
  document.addEventListener('click',e=>{const b=e.target.closest?.('[data-rw]');if(!b||!b.closest('#rw-root'))return;const id=b.dataset.id,k=b.dataset.rw;
   if(k==='use'){const c=state.cards.find(x=>x.id===id);const v=r2(prompt(`How much of ${c.code} did you use? ${usd(c.balance)} left.`,c.balance));if(!(v>0))return;if(v>c.balance)return CC().toast('That is more than is left.');act(()=>q(PA.db.from('gift_cards').update({balance:r2(c.balance-v)}).eq('id',id)),`${usd(v)} used.`)}
   else if(k==='void'){if(!confirm('Turn this gift card off? The code will stop working.'))return;act(()=>q(PA.db.from('gift_cards').update({active:false}).eq('id',id)),'Gift card turned off.')}
   else if(k==='approve'){const code=String(document.querySelector(`.rw-code[data-for="${id}"]`)?.value||'').trim().toUpperCase();if(!/^[A-Z0-9]{3,16}$/.test(code))return CC().toast('Codes are 3 to 16 letters or numbers.');if(!confirm(`Approve with code ${code}?`))return;act(()=>q(PA.db.rpc('affiliate_decide',{p_id:id,p_status:'Approved',p_code:code})),'Approved.')}
   else if(k==='pause'||k==='decline'){if(!confirm(k==='pause'?'Pause this affiliate? Their code stops tagging orders.':'Decline this application?'))return;act(()=>q(PA.db.rpc('affiliate_decide',{p_id:id,p_status:k==='pause'?'Paused':'Declined'})),k==='pause'?'Paused.':'Declined.')}
   else if(k==='paid'){const c=state.comms.find(x=>x.id===id);if(!confirm(`Mark ${usd(c.amount)} as paid? Only after you have paid them.`))return;act(()=>q(PA.db.from('affiliate_commissions').update({status:'Paid',paid_at:new Date().toISOString()}).eq('id',id)),'Marked paid.')}
   else if(k==='ref'){const amt=r2(state.refCredit);if(!(amt>0))return CC().toast('Set the friend credit amount first.');if(!confirm(`Record ${usd(amt)} credit for the friend who referred this order? Only after it is paid in full.`))return;act(async()=>{const owner=await q(PA.db.rpc('referral_owner',{p_code:b.dataset.code}));if(!owner)throw Error('No customer has that code.');await q(PA.db.from('referral_credits').insert({referrer_id:owner,quote_id:id,amount:amt}))},'Friend credit recorded.')}
   else if(k==='comm'){const a=state.affs.find(x=>x.id===b.dataset.aff);const sub=r2(document.querySelector(`.rw-sub[data-for="${id}"]`)?.value);if(!(sub>0))return CC().toast('Enter the garment subtotal from the paid invoice, without size fees.');const rate=a.payout_method==='Store credit'?Number(a.credit_rate_pct):Number(a.rate_pct),amt=r2(sub*rate/100);if(!confirm(`${a.name} earns ${usd(amt)} (${rate}% of ${usd(sub)}). Record it? Only after the invoice is paid in full.`))return;act(()=>q(PA.db.from('affiliate_commissions').insert({affiliate_id:a.id,quote_id:id,garment_subtotal:sub,rate_pct:rate,amount:amt})),'Commission recorded.')}})}
 async function mount(){wire();if(!state.loaded)draw();await load();draw()}
 return {view,mount,newCode};
})();
