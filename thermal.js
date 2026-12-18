'use strict';
// Receipt-printer (Epson TM-T20IV, 80 mm or 58 mm) layouts for the Command Center,
// plus the print station: an iPad sends a print job and the laptop next to the
// Epson prints it. Layouts are plain escaped HTML printed through the browser.
(function(root){
 const esc=x=>String(x??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
 const usd=n=>'$'+Number(n||0).toFixed(2);
 const SIZE_ORDER=['YXS','YS','YM','YL','YXL','XS','S','M','L','XL','2XL','3XL','4XL','5XL'];
 function doc(title,body,paper=80){
  const w=Number(paper)===58?58:80,inner=w===58?48:72;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>@page{size:${w}mm auto;margin:0}*{box-sizing:border-box}body{margin:0;width:${w}mm;font:12px/1.35 "Helvetica Neue",Arial,sans-serif;color:#000}main{width:${inner}mm;margin:0 auto;padding:3mm 0 6mm}h1{font-size:${w===58?20:26}px;margin:2px 0;text-align:center;letter-spacing:.02em}h2{font-size:14px;margin:8px 0 3px;border-bottom:1px solid #000;padding-bottom:2px}.c{text-align:center}.big{font-size:${w===58?26:34}px;font-weight:900;text-align:center;margin:4px 0}.brand{text-align:center;font-weight:900;letter-spacing:.12em;font-size:13px}.muted{font-size:11px}.row{display:flex;justify-content:space-between;gap:6px}.row b{white-space:nowrap}.line{border-top:1px dashed #000;margin:6px 0}.stamp{border:2px solid #000;text-align:center;font-weight:900;font-size:18px;padding:4px;margin:6px 0}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #000;padding:2px 3px;text-align:center}th:first-child,td:first-child{text-align:left}ul{margin:3px 0;padding-left:14px}li{margin:1px 0}.box{border:1px solid #000;padding:3px 5px;margin:4px 0}</style></head><body><main>${body}</main></body></html>`;
 }
 const header=sub=>`<div class="brand">PERSEN APPAREL</div><div class="c muted">${esc(sub||'Custom made on Long Island · @persenapparel')}</div><div class="line"></div>`;
 // Pickup / order ticket: tape to the bag.
 function orderTicket(inv,{paid=0,deposit=null,paper=80}={}){
  const lines=Array.isArray(inv.line_items)?inv.line_items:[];
  const bal=Math.max(0,Number(inv.total||0)-Number(paid||0));
  const body=header('ORDER TICKET')+`<div class="big">${esc(inv.invoice_number||'')}</div><h1>${esc(inv.customer_name||'')}</h1>${inv.customer_organization?`<div class="c">${esc(inv.customer_organization)}</div>`:''}<div class="line"></div><ul>${lines.map(l=>`<li><b>${esc(l.quantity)} ×</b> ${esc(l.name||l.description||'Item')}${l.size?' · <b>'+esc(l.size)+'</b>':''}${l.name&&l.description?' · '+esc(l.description):''}</li>`).join('')}</ul><div class="line"></div><div class="row"><span>Total</span><b>${usd(inv.total)}</b></div><div class="row"><span>Paid</span><b>${usd(paid)}</b></div>${deposit?`<div class="row"><span>Deposit ${esc(deposit.pct)}%</span><b>${deposit.met?'PAID':usd(deposit.due)+' due'}</b></div>`:''}${bal<=0?'<div class="stamp">PAID IN FULL</div>':`<div class="stamp">BALANCE DUE ${usd(bal)}</div>`}<div class="c muted">${esc(new Date().toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))}</div>`;
  return doc('Ticket '+(inv.invoice_number||''),body,paper);
 }
 // Production ticket: size breakdown for the press.
 function productionTicket(inv,{paper=80,deposit=null}={}){
  const lines=Array.isArray(inv.line_items)?inv.line_items:[];
  const groups=new Map();
  for(const l of lines){const key=(l.name||'Item')+'|'+(l.description||'')+'|'+(l.design||'');if(!groups.has(key))groups.set(key,{name:l.name||'Item',color:l.description||'',design:l.design||'',sizes:{},total:0});const g=groups.get(key),z=l.size||'—';g.sizes[z]=(g.sizes[z]||0)+Number(l.quantity||0);g.total+=Number(l.quantity||0)}
  const blocks=[...groups.values()].map(g=>{const sizes=Object.keys(g.sizes).sort((a,b)=>{const x=SIZE_ORDER.indexOf(a),y=SIZE_ORDER.indexOf(b);return (x<0?99:x)-(y<0?99:y)});return `<h2>${esc(g.name)}${g.color?' · '+esc(g.color):''}</h2>${g.design?`<div class="box">Design: ${esc(g.design)}</div>`:''}<table><tr>${sizes.map(z=>`<th>${esc(z)}</th>`).join('')}<th>Total</th></tr><tr>${sizes.map(z=>`<td><b>${g.sizes[z]}</b></td>`).join('')}<td><b>${g.total}</b></td></tr></table>`}).join('');
  const body=header('PRODUCTION TICKET')+`<div class="big">${esc(inv.invoice_number||'')}</div><div class="c"><b>${esc(inv.customer_name||'')}</b>${inv.customer_organization?' · '+esc(inv.customer_organization):''}</div>${inv.due_date?`<div class="stamp">DUE ${esc(inv.due_date)}</div>`:''}${deposit&&!deposit.met?'<div class="stamp">WAIT: DEPOSIT NOT PAID</div>':''}${blocks||'<p>No line items.</p>'}${inv.public_notes?`<div class="line"></div><div class="muted">${esc(inv.public_notes)}</div>`:''}<div class="line"></div><div class="row"><span>☐ Blanks</span><span>☐ Printed</span><span>☐ QC</span><span>☐ Bagged</span></div>`;
  return doc('Production '+(inv.invoice_number||''),body,paper);
 }
 // ---------- one print for an order: job ticket, packing slip, receipt (Dec 17) ----------
 // Each part is its own page, so the Epson cuts between them (driver setting "cut per page").
 const sizeRank=z=>{const i=SIZE_ORDER.indexOf(String(z||'').toUpperCase().replace('XXL','2XL').replace('XXXL','3XL'));return i<0?99:i};
 const isFee=l=>/\b(fees?|surcharge|upcharge|setup|set-up|shipping|delivery|rush|discount|tax|deposit|digitizing)\b/i.test(String(l?.name||''));
 // Any order from the Orders page (invoice, website, manual, Christmas, register order) as invoice-like lines.
 function orderDoc(o){
  const r=o?.raw||{};
  if(o?.kind==='invoice')return {invoice_number:r.invoice_number||o.number||'',customer_name:r.customer_name||o.name||'',customer_organization:r.customer_organization||'',due_date:r.due_date||'',public_notes:'',line_items:Array.isArray(r.line_items)?r.line_items:[],priced:true,discount:Number(r.discount_amount)||0,shipping:Number(r.shipping)||0,tax:Number(r.tax_amount)||0,total:Number(r.total)||0};
  const lines=(o?.lines||[]).filter(l=>!l.fee).map(l=>({name:String(l.name||'Item').replace(/\s+Size\s+\S+$/,''),size:l.size||'',quantity:Number(l.qty)||0,description:'',design:''}));
  if(o?.kind==='christmas'&&Array.isArray(r.items))return {invoice_number:o.number||'',customer_name:o.name||'',due_date:'',line_items:r.items.map(l=>({name:l.name,description:l.color||'',size:l.size||'',quantity:Number(l.qty)||0,unit_price:Number(l.unit_price)/100})),priced:true,discount:Number(r.discount_cents||0)/100,shipping:Number(r.shipping_cents||0)/100,tax:0,total:Number(r.total||0)/100};
  return {invoice_number:o?.number||'',customer_name:o?.name||'',due_date:r.due_date||'',line_items:lines.length?lines:[{name:o?.what||'Order',quantity:Number(o?.pieces)||1}],priced:false,total:Number(o?.total)||0};
 }
 function ticketBody(inv,{deposit=null}={}){
  const lines=(Array.isArray(inv.line_items)?inv.line_items:[]).filter(l=>!isFee(l));
  const groups=new Map();
  for(const l of lines){const key=(l.name||'Item')+'|'+(l.description||'')+'|'+(l.design||'');if(!groups.has(key))groups.set(key,{name:l.name||'Item',color:l.description||'',design:l.design||'',sizes:{},total:0});const g=groups.get(key),z=l.size||'—';g.sizes[z]=(g.sizes[z]||0)+Number(l.quantity||0);g.total+=Number(l.quantity||0)}
  const blocks=[...groups.values()].map(g=>{const sizes=Object.keys(g.sizes).sort((a,b)=>sizeRank(a)-sizeRank(b));return `<h2>${esc(g.name)}${g.color&&g.color.length<60?' · '+esc(g.color):''}</h2>${g.design?`<div class="box">Design: ${esc(g.design)}</div>`:''}<table><tr>${sizes.map(z=>`<th>${esc(z)}</th>`).join('')}<th>Total</th></tr><tr>${sizes.map(z=>`<td><b>${g.sizes[z]}</b></td>`).join('')}<td><b>${g.total}</b></td></tr></table>`}).join('');
  return header('JOB TICKET')+`<div class="big">${esc(inv.invoice_number||'')}</div><div class="c"><b>${esc(inv.customer_name||'')}</b>${inv.customer_organization?' · '+esc(inv.customer_organization):''}</div>${inv.due_date?`<div class="stamp">DUE ${esc(inv.due_date)}</div>`:''}${deposit&&!deposit.met?'<div class="stamp">WAIT: DEPOSIT NOT PAID</div>':''}${blocks||'<p>No items.</p>'}<div class="line"></div><div class="row"><span>☐ Blanks</span><span>☐ Printed</span><span>☐ QC</span><span>☐ Bagged</span></div>`;
 }
 function slipBody(o,inv){
  const r=o?.raw||{},lines=(Array.isArray(inv.line_items)?inv.line_items:[]).filter(l=>!isFee(l));
  const pcs=lines.reduce((n,l)=>n+(Number(l.quantity)||0),0);
  const ship=o?.ship==='Ship'||/ship/i.test(String(r.fulfillment||''));
  const note=o?.kind==='christmas'&&r.gift_message?'Gift message: '+r.gift_message:o?.kind==='website'&&r.customer_notes?'Customer notes: '+r.customer_notes:'';
  return header('PACKING SLIP')+`<div class="big">${esc(inv.invoice_number||'')}</div><h1>${esc(inv.customer_name||'')}</h1><div class="c">${ship?'Ship to: '+esc(r.address||'address on the order'):'Pickup'}</div><div class="line"></div><ul style="list-style:none;padding-left:0">${lines.map(l=>`<li>☐ <b>${esc(l.quantity)} ×</b> ${esc(l.name||'Item')}${l.size?' · <b>'+esc(l.size)+'</b>':''}${l.description&&String(l.description).length<60?' · '+esc(l.description):''}</li>`).join('')}</ul><div class="line"></div><div class="row"><span>Pieces</span><b>${pcs}</b></div>${note?`<div class="box">${esc(note)}</div>`:''}<div class="line"></div><div class="c">Thank you for your order!</div>`;
 }
 function receiptBody(inv,{paid=0}={}){
  const lines=Array.isArray(inv.line_items)?inv.line_items:[];
  const total=Number(inv.total)||0,bal=Math.max(0,Math.round((total-Number(paid||0))*100)/100);
  const item=l=>{const amt=inv.priced&&Number.isFinite(Number(l.unit_price))?Number(l.quantity||0)*Number(l.unit_price):null;return `<div class="row"><span>${esc(l.quantity)} × ${esc(l.name||'Item')}${l.size?' ('+esc(l.size)+')':''}</span>${amt==null?'':`<b>${usd(amt)}</b>`}</div>`};
  return header('RECEIPT')+`<div class="c"><b>${esc(inv.invoice_number||'')}</b></div><div class="c">${esc(inv.customer_name||'')}</div><div class="line"></div>${lines.map(item).join('')}<div class="line"></div>${inv.discount>0?`<div class="row"><span>Discount</span><b>-${usd(inv.discount)}</b></div>`:''}${inv.shipping>0?`<div class="row"><span>Shipping</span><b>${usd(inv.shipping)}</b></div>`:''}${inv.tax>0?`<div class="row"><span>Tax</span><b>${usd(inv.tax)}</b></div>`:''}<div class="row" style="font-size:15px"><span><b>Total</b></span><b>${usd(total)}</b></div><div class="row"><span>Paid</span><b>${usd(paid)}</b></div>${total>0&&bal<=0?'<div class="stamp">PAID IN FULL</div>':total>0?`<div class="stamp">BALANCE DUE ${usd(bal)}</div>`:''}<div class="c muted">${esc(new Date().toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}))}</div><div class="c">Thank you for choosing Persen Apparel!</div>`;
 }
 // parts: any of 'ticket','slip','receipt', printed in that order, one page (one cut) each.
 function orderBundle(o,{paper=80,paid=null,deposit=null,parts=['ticket','slip','receipt']}={}){
  const inv=orderDoc(o),p=paid==null?(o?.kind==='invoice'?(o.raw?.document_type==='Estimate'?0:Math.max(0,(Number(inv.total)||0)-(Number(o.owed)||0))):Number(o?.received)||0):paid;
  const want=['ticket','slip','receipt'].filter(k=>parts.includes(k));
  const html={ticket:()=>ticketBody(inv,{deposit}),slip:()=>slipBody(o,inv),receipt:()=>receiptBody(inv,{paid:p})};
  const body=want.map((k,i)=>`<section style="${i<want.length-1?'break-after:page;page-break-after:always;':''}">${html[k]()}</section>`).join('');
  return doc('Order '+(inv.invoice_number||''),body,paper);
 }
 // Morning slip: what needs you today.
 function dailySlip({date=new Date(),followups=[],payments=[],ordersDue=[],deposits=[],paper=80}={}){
  const day=date.toLocaleDateString('en-US',{weekday:'long',month:'short',day:'numeric'});
  const sum=payments.reduce((n,p)=>n+Number(p.amount||0),0);
  const list=(title,items,fmt,empty)=>`<h2>${esc(title)} (${items.length})</h2>${items.length?`<ul>${items.slice(0,12).map(x=>`<li>${fmt(x)}</li>`).join('')}</ul>`:`<div class="muted">${esc(empty)}</div>`}`;
  const body=header('TODAY')+`<h1>${esc(day)}</h1>`+list('Follow-ups due',followups,t=>`☐ ${esc(t.title)}${t.customer_name?' · '+esc(t.customer_name):''}`,'Nothing due.')+list('Orders due this week',ordersDue,o=>`☐ ${esc(o.title)} · ${esc(o.due_date||'')}`,'Nothing due this week.')+list('Deposits to collect',deposits,d=>`☐ ${esc(d.number)} · ${esc(d.name)} · ${usd(d.due)}`,'None waiting.')+`<h2>Money in yesterday & today</h2><div class="row"><span>${payments.length} payment${payments.length===1?'':'s'}</span><b>${usd(sum)}</b></div><div class="line"></div><div class="c muted">Have a great day, Luke.</div>`;
  return doc('Today '+day,body,paper);
 }
 // Print here: hidden same-origin frame without scripts; falls back to a window.
 function printHere(html){
  if(typeof document==='undefined')return false;
  const f=document.createElement('iframe');
  f.setAttribute('sandbox','allow-same-origin allow-modals');
  f.setAttribute('aria-hidden','true');
  f.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
  f.srcdoc=html;
  f.onload=()=>{try{f.contentWindow.focus();f.contentWindow.print()}catch(_){const w=window.open('','_blank','width=420,height=700');if(w){w.document.write(html);w.document.close();w.focus();w.print()}}setTimeout(()=>f.remove(),60000)};
  document.body.append(f);return true;
 }
 const api=Object.freeze({doc,orderTicket,productionTicket,dailySlip,printHere,esc,orderDoc,orderBundle});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenThermal=api;
})(typeof window!=='undefined'?window:null);
