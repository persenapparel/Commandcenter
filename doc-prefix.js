'use strict';
// Invoice and estimate number letters (Dec 30, 2026).
// Default stays PA, so new numbers keep looking like PA-INV-48271 and PA-EST-73914 until the owner
// picks other letters and presses Save (for example SPC gives SPC-INV-48271 and SPC-EST-73914).
// Only NEW numbers use the letters. Invoices and estimates that already have a number keep it.
// The choice is one row in site_content (key cc_doc_prefix_v1), so every device uses the same letters.
// Nothing here touches totals, payments, tax or any saved invoice.
(function(root){
 const KEY='cc_doc_prefix_v1';
 const DEFAULT='PA';
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 // 2 to 5 capital letters or digits, starting with a letter. Anything else is refused.
 function clean(v){const s=String(v??'').trim().toUpperCase();return /^[A-Z][A-Z0-9]{1,4}$/.test(s)?s:null}
 function dict(content){if(!content)return {};if(Array.isArray(content))return Object.fromEntries(content.map(x=>[x.key,x.value]));return content}
 // The letters in use. A missing, unreadable or invalid saved value means the default.
 function letters(content){const raw=dict(content)[KEY];if(raw==null||raw==='')return DEFAULT;let v=raw;try{const j=JSON.parse(raw);v=j&&typeof j==='object'?j.letters:j}catch(_){}return clean(v)||DEFAULT}
 function prefix(type,content,override){const l=override!=null?clean(override):letters(content);const L=l||DEFAULT;return L+(String(type||'').toLowerCase()==='estimate'?'-EST-':'-INV-')}
 function example(type,l){return prefix(type,null,l||DEFAULT)+(String(type||'').toLowerCase()==='estimate'?'73914':'48271')}
 function value(l){const c=clean(l);if(!c)throw Error('Use 2 to 5 letters or numbers, starting with a letter (like SPC).');return JSON.stringify({letters:c})}
 function previewText(l){const c=clean(l);return c?`New invoices: ${example('Invoice',c)} · New estimates: ${example('Estimate',c)}`:'Use 2 to 5 letters or numbers, starting with a letter (like SPC).'}
 function card(content){const cur=letters(content),isDefault=cur===DEFAULT;
  return `<section class="owner-section tl-card dp-card" id="dp-card"><span class="eyebrow">INVOICE NUMBERS</span><h2>Number letters</h2><p>New invoices and estimates start with these letters. Numbers already given to customers never change.</p><p class="dp-now">In use now: <b>${esc(example('Invoice',cur))}</b> · <b>${esc(example('Estimate',cur))}</b>${isDefault?' (the default)':''}</p><form id="dp-form" class="tl-form" autocomplete="off"><label><span>Letters to try</span><input name="letters" value="${esc(cur)}" maxlength="5" autocapitalize="characters" spellcheck="false" aria-describedby="dp-preview"></label><p class="dp-preview" id="dp-preview" aria-live="polite">${esc(previewText(cur))}</p><div class="owner-actions"><button type="submit" class="btn primary sm">Save letters for new numbers</button>${isDefault?'':'<button type="button" class="btn ghost sm" data-dp="reset">Go back to PA</button>'}</div><p class="owner-mini">Typing here only shows a preview. Nothing changes until you press Save.</p></form></section>`}
 const api=Object.freeze({KEY,DEFAULT,clean,letters,prefix,example,value,previewText,card});
 root.PersenDocPrefix=api;
 if(typeof module!=='undefined'&&module.exports)module.exports=api;
 if(typeof document==='undefined')return;
 document.addEventListener('input',e=>{if(e.target?.closest?.('#dp-form')&&e.target.name==='letters'){const out=document.getElementById('dp-preview');if(out)out.textContent=previewText(e.target.value)}});
 async function save(l){const CC=root.PersenCC,PA=root.PA;if(!CC||!PA?.db)throw Error('Not connected. Refresh the page.');
  await PA.checked(PA.db.from('site_content').upsert([{key:KEY,value:value(l),updated_at:new Date().toISOString()}],{onConflict:'key'}));await CC.refresh();CC.toast('Saved. New invoices start with '+example('Invoice',clean(l))+'.')}
 document.addEventListener('submit',async e=>{if(e.target?.id!=='dp-form')return;e.preventDefault();const l=clean(new FormData(e.target).get('letters'));
  if(!l){root.PersenCC?.toast(previewText(''));return}
  if(!confirm(`Start new invoices with ${example('Invoice',l)} and new estimates with ${example('Estimate',l)}?\n\nInvoices and estimates you already made keep their numbers.`))return;
  const b=e.target.querySelector('button[type=submit]');if(b)b.disabled=true;try{await save(l)}catch(err){root.PersenCC?.toast('Not saved: '+err.message)}finally{if(b)b.disabled=false}});
 document.addEventListener('click',async e=>{const b=e.target?.closest?.('[data-dp="reset"]');if(!b)return;
  if(!confirm('Go back to PA-INV and PA-EST for new numbers? Numbers already given stay the same.'))return;b.disabled=true;try{await save(DEFAULT)}catch(err){root.PersenCC?.toast('Not saved: '+err.message)}finally{b.disabled=false}});
})(typeof window!=='undefined'?window:globalThis);
