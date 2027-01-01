'use strict';
// Customer messages (Jan 1 2027, preview branch). Under Website in the Command Center.
// 1. Review requests: email asking for a Google review when an order is marked picked up. SWITCHED OFF.
// 2. Order-ready texts: automatic text when a website order is ready, only if the customer ticked the texts box. SWITCHED OFF.
// 3. Drop alert signups: the list from the website's drop alerts form (needs the website's 20270101_drop_alerts.sql).
// Each message needs its switch here (site_content customer_messages_v1) AND the cc-customer-message function
// deployed with CUSTOMER_MESSAGES_ENABLED=true. Neither is done. While off, after() sends nothing and calls nothing.
window.PersenCustomerMessages=(()=>{
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const KEY='customer_messages_v1';
 let state={loaded:false,setting:{},reviewLink:'',signups:null,signupsNote:'',saving:false},wired=false,cache=null;
 async function readSetting(){try{const r=await PA.db.from('site_content').select('key,value').in('key',[KEY,'v54_google_reviews']);const rows=r.data||[];let setting={};try{setting=JSON.parse(rows.find(x=>x.key===KEY)?.value||'{}')||{}}catch{}return {setting,reviewLink:String(rows.find(x=>x.key==='v54_google_reviews')?.value||'')}}catch{return {setting:{},reviewLink:''}}}
 async function load(){const s=await readSetting();let signups=null,signupsNote='';try{const r=await PA.db.from('drop_alert_signups').select('email,first_name,source,created_at,unsubscribed_at').order('created_at',{ascending:false}).limit(500);if(r.error)signupsNote='Signups switch on when the drop alerts database script runs on the website.';else signups=r.data||[]}catch{signupsNote='Signups switch on when the drop alerts database script runs on the website.'}
  cache={...s,at:Date.now()};state={...state,loaded:true,...s,signups,signupsNote}}
 const on=(k)=>state.setting?.[k]?.enabled===true;
 function badge(k){return `<span class="cm-badge ${on(k)?'on':'off'}">${on(k)?'On':'Off'}</span>`}
 function view(){return `<section class="owner-section" id="cm-root"><div class="loading">Loading…</div></section>`}
 function draw(){const el=document.getElementById('cm-root');if(!el)return;const s=state;const live=(s.signups||[]).filter(x=>!x.unsubscribed_at);
  el.innerHTML=`<div class="owner-section-head"><div><span class="eyebrow">AFTER THE ORDER</span><h2>Customer messages</h2><p class="muted">Messages that go out on their own when an order moves. Both start switched off, and nothing is sent until the sender is set up too.</p></div></div>
  <div class="cm-grid">
  <article class="cm-card" id="cm-review"><div class="cm-head"><h3>Review requests</h3>${badge('review')}</div>
   <p>When you mark an order <b>Picked up</b>, the customer gets one email asking for a Google review. Each order gets it once.</p>
   <p class="cm-line"><b>Google review link:</b> ${s.reviewLink?`<a href="${esc(s.reviewLink)}" target="_blank" rel="noopener noreferrer">${esc(s.reviewLink.slice(0,60))}</a>`:'<span class="cm-warn">Not added yet. Add it in Site studio, under settings.</span>'}</p>
   <details><summary>See the email</summary><pre class="cm-preview">Hi Jamie,

Thanks for picking up your order from Soundside Print Co. If you have a minute, a quick Google review helps a small Long Island shop more than anything:

${esc(s.reviewLink||'(your Google review link)')}

Thanks again,
Luke
Soundside Print Co.</pre></details>
   <h4>What turning it on takes</h4><ol class="cm-steps"><li>Add your Google review link in Site studio.</li><li>Run the customer messages database script (keeps each order to one email).</li><li>Turn on the message function in Supabase. It uses the same email sender as your order alerts.</li><li>Flip the switch below.</li></ol>
   <button type="button" class="btn ${on('review')?'ghost':'primary'} sm" data-cm="toggle" data-k="review">${on('review')?'Turn off review requests':'Turn on review requests'}</button></article>
  <article class="cm-card" id="cm-text"><div class="cm-head"><h3>Order-ready texts</h3>${badge('ready_text')}</div>
   <p><b>What works today, free:</b> in Orders, the 📣 Send update button opens a text from your own phone with the message filled in.</p>
   <p>Automatic texts would send "Soundside Print Co.: your order is ready for pickup" by themselves. They only go to website orders where the customer ticked the box to get texts, and every text says how to stop them.</p>
   <h4>What turning it on takes</h4><ol class="cm-steps"><li>Pick a texting service and open an account. Twilio's price list today: about $1.15 a month for the number and about 1.3 cents a text with carrier fees.</li><li>Register your business for texting. US carriers require it of every texting service, with a one-time fee and a small monthly fee.</li><li>Run the customer messages database script and turn on the message function with the texting service's details.</li><li>Flip the switch below.</li></ol>
   <button type="button" class="btn ${on('ready_text')?'ghost':'primary'} sm" data-cm="toggle" data-k="ready_text">${on('ready_text')?'Turn off order-ready texts':'Turn on order-ready texts'}</button></article>
  <article class="cm-card" id="cm-drops"><div class="cm-head"><h3>Drop alert signups</h3><span class="cm-badge">${s.signups?live.length+' '+(live.length===1?'person':'people'):'Not set up'}</span></div>
   <p>People who signed up on the website to hear about new drops.</p>
   ${s.signups?(live.length?`<ul class="cm-list">${live.slice(0,50).map(x=>`<li><b>${esc(x.email)}</b>${x.first_name?' · '+esc(x.first_name):''}<span class="muted"> · ${esc(String(x.created_at||'').slice(0,10))}</span></li>`).join('')}</ul>${live.length>50?`<p class="muted">And ${live.length-50} more.</p>`:''}<button type="button" class="btn ghost sm" data-cm="copy">Copy all emails</button>`:'<p class="muted">No signups yet.</p>'):`<p class="cm-warn">${esc(s.signupsNote)}</p>`}</article>
  </div><p class="muted cm-status" id="cm-status" role="status"></p>`}
 async function save(k,val){const st=document.getElementById('cm-status');if(state.saving)return;state.saving=true;try{const next={...state.setting,[k]:{...(state.setting[k]||{}),enabled:val}};await PA.checked(PA.db.from('site_content').upsert([{key:KEY,value:JSON.stringify(next),updated_at:new Date().toISOString()}],{onConflict:'key'}));state.setting=next;cache=null;draw();const s2=document.getElementById('cm-status');if(s2)s2.textContent=val?'Switched on. It sends only once the message function is set up too.':'Switched off.'}catch(e){if(st)st.textContent='Not saved: '+(e.message||'error')}finally{state.saving=false}}
 function wire(){if(wired)return;wired=true;document.addEventListener('click',async e=>{const b=e.target.closest('[data-cm]');if(!b||!document.getElementById('cm-root'))return;
  if(b.dataset.cm==='toggle'){const k=b.dataset.k;const val=!on(k);if(val&&!confirm(k==='review'?'Turn on review request emails? Customers get one when you mark an order picked up, once the message function is set up.':'Turn on order-ready texts? Customers who ticked the texts box get one when their order is ready, once the texting service is set up.'))return;await save(k,val)}
  if(b.dataset.cm==='copy'){const list=(state.signups||[]).filter(x=>!x.unsubscribed_at).map(x=>x.email).join(', ');try{await navigator.clipboard.writeText(list);b.textContent='Copied'}catch{const st=document.getElementById('cm-status');if(st)st.textContent=list}}})}
 async function mount(){wire();draw();await load();draw()}
 // Called by Orders and the workflow board after a stage change. Does nothing unless that message is switched on.
 async function after(o){try{if(!o||!o.kind||!o.id||!window.PA?.db)return;if(!cache||Date.now()-cache.at>60000)cache={...(await readSetting()),at:Date.now()};const s=cache.setting||{};const stage=String(o.stage||'');
  const jobs=[];if(stage==='picked_up'&&s.review?.enabled===true&&o.email)jobs.push({action:'review',kind:o.kind,id:o.id,email:o.email,name:o.name||''});
  if(stage==='ready'&&s.ready_text?.enabled===true&&o.kind==='website')jobs.push({action:'ready_text',kind:o.kind,id:o.id,label:o.label||''});
  const out=[];for(const j of jobs){try{const {data,error}=await PA.db.functions.invoke('cc-customer-message',{body:j});out.push(error?{action:j.action,error:error.message||'error'}:{action:j.action,...data})}catch(err){out.push({action:j.action,error:String(err?.message||err)})}}return out}catch{return []}}
 return {view,mount,after,_state:()=>state};
})();
