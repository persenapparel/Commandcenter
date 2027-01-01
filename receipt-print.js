/* Persen Command Center: print any order, quote, invoice or customer as an 80 mm receipt
   (Epson TM-T20IV with 80 mm paper, printed from the laptop browser). Builds a small page
   from data already on screen; it sends nothing anywhere. Private internal notes are never
   printed, because a receipt can be handed to the customer. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.PersenReceiptPrint=api;})(typeof window!=='undefined'?window:globalThis,function(){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const money=n=>{const x=Number(n);return Number.isFinite(x)?'$'+x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):''};
const when=v=>{if(!v)return '';const t=new Date(v);return Number.isNaN(t.getTime())?String(v):t.toLocaleString('en-US',{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})};
const day=v=>{if(!v)return '';const t=new Date(String(v).length===10?v+'T12:00:00':v);return Number.isNaN(t.getTime())?String(v):t.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})};
const shortId=id=>String(id||'').slice(0,8).toUpperCase();
// Each kind: title, number, rows of [label,value], optional items, total and notes.
const KINDS={
 order:o=>({title:'ORDER',number:shortId(o.id),rows:[['Date',when(o.created_at)],['Customer',o.customer_name],['Phone',o.customer_phone],['Email',o.customer_email],['Status',o.status],['Payment',o.payment_status],['Pickup / ship',o.fulfillment],['Source',o.order_source],['Tracking',o.tracking_reference]],
  items:[{name:o.limited_item_title||o.title||'Order item',detail:[o.collection_name,o.item_size&&('Size '+o.item_size)].filter(Boolean).join(' · '),qty:o.item_quantity,amount:o.item_subtotal}],
  total:o.item_subtotal,notes:[['Customer notes',o.customer_notes]]}),
 christmas:o=>{const c=v=>Number.isFinite(Number(v))?Number(v)/100:null;const items=(Array.isArray(o.items)?o.items:[]).map(l=>({name:l.name,detail:[l.color,l.size&&('Size '+l.size)].filter(Boolean).join(' · '),qty:l.qty,amount:c(Number(l.qty)*Number(l.unit_price))}));
  const extra=[];if(Number(o.discount_cents)>0)extra.push(['Discount','-'+money(c(o.discount_cents))]);if(Number(o.shipping_cents)>0)extra.push(['Shipping',money(c(o.shipping_cents))]);
  return {title:'CHRISTMAS ORDER',number:shortId(o.id),rows:[['Date',when(o.created_at)],['Customer',o.contact_name],['Phone',o.phone],['Email',o.email],['Status',o.status],['Payment',(o.method==='venmo'?'Venmo':o.method)+(Number(o.paid)>=Number(o.total)&&Number(o.total)>0?' · paid':' · not paid yet')],['Pickup / ship',o.fulfillment],['Address',o.address]],
  items,totals:extra,total:c(o.total),notes:[['Gift message',o.gift_message]]}},
 'manual-order':o=>({title:'ORDER',number:shortId(o.id),rows:[['Customer',o.customer_name],['Status',o.status],['Due',day(o.due_date)]],
  items:[{name:o.title||'Order',qty:o.quantity}]}),
 quote:q=>({title:'QUOTE REQUEST',number:shortId(q.id),rows:[['Date',when(q.created_at)],['Name',q.name],['Email',q.email],['Type',q.category],['Quantity',q.quantity],['Status',q.status]],
  notes:[['Details',q.details],['Design',q.design_summary]]}),
 'guest-quote':q=>({title:'QUOTE REQUEST',number:shortId(q.id),rows:[['Date',when(q.created_at)],['Name',q.name],['Email',q.email],['Type',q.category],['Quantity',q.quantity],['Status',q.status]],
  notes:[['Details',q.details]]}),
 invoice:i=>{const items=(Array.isArray(i.line_items)?i.line_items:[]).map(x=>({name:x.name,detail:[x.size&&('Size '+x.size),x.description,x.design].filter(Boolean).join(' · '),qty:x.quantity,amount:Number(x.quantity)*Number(x.unit_price)}));
  const extra=[];if(Number(i.discount_amount)>0)extra.push(['Discount','-'+money(i.discount_amount)]);if(Number(i.shipping)>0)extra.push(['Shipping',money(i.shipping)]);if(Number(i.tax_amount)>0)extra.push(['Tax',money(i.tax_amount)]);
  return {title:String(i.document_type||'Invoice').toUpperCase(),number:i.invoice_number,rows:[['Date',when(i.created_at)],['Customer',i.customer_name],['Email',i.customer_email],['Status',i.status]],items,totals:extra,total:i.total}},
 customer:(c,links)=>{const L=links||{};const recent=(list,fn)=>(Array.isArray(list)?list:[]).slice(0,5).map(fn);
  return {title:'CUSTOMER',number:'',rows:[['Name',c.full_name],['Business / team',c.organization],['Phone',c.phone],['Email',c.email],['Instagram',c.instagram],['Tags',Array.isArray(c.tags)?c.tags.join(', '):c.tags],['Customer since',day(c.created_at)]],
   lists:[['Invoices & estimates',recent(L.invoices,x=>[x.invoice_number,x.status,money(x.total)].filter(Boolean).join(' · '))],
    ['Orders',recent([...(L.webOrders||[]),...(L.manualOrders||[])],x=>[x.title,x.status].filter(Boolean).join(' · '))],
    ['Quotes',recent(L.quotes,x=>[x.category,x.status,day(x.created_at)].filter(Boolean).join(' · '))],
    ['Open follow-ups',recent((L.tasks||[]).filter(t=>t.status!=='Done'),x=>[x.title,day(x.due_date)].filter(Boolean).join(' · '))]],
   notes:[['Notes',c.notes]]}}
};
function build(kind,record,links,printedAt=new Date()){
 const make=KINDS[kind];if(!make||!record)throw Error('Nothing to print');
 const r=make(record,links);
 const rows=(r.rows||[]).filter(([,v])=>v!==undefined&&v!==null&&String(v).trim()!=='');
 const items=(r.items||[]).filter(x=>x&&x.name);
 const notes=(r.notes||[]).filter(([,v])=>v&&String(v).trim());
 const lists=(r.lists||[]).filter(([,l])=>l&&l.length);
 const line=(a,b,cls='')=>`<div class="row ${cls}"><span>${esc(a)}</span><span>${esc(b)}</span></div>`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(r.title)} ${esc(r.number)} | Soundside Print Co.</title><style>
@page{size:80mm auto;margin:0}
*{box-sizing:border-box}
html,body{margin:0;background:#fff;color:#000}
body{width:80mm;padding:4mm 4mm 8mm;font:12px/1.35 "Helvetica Neue",Arial,sans-serif}
.brand{text-align:center;font-weight:900;font-size:17px;letter-spacing:.08em}
.sub{text-align:center;font-size:10px;margin-top:1mm}
h1{text-align:center;font-size:14px;margin:3mm 0 0;letter-spacing:.06em}
.num{text-align:center;font-size:12px;font-weight:700}
hr{border:0;border-top:1px dashed #000;margin:3mm 0}
.row{display:flex;justify-content:space-between;gap:3mm}
.row span:first-child{font-weight:700;flex:none}
.row span:last-child{text-align:right;overflow-wrap:anywhere}
.item{margin:1.5mm 0}
.item .detail{font-size:10.5px}
.total{font-size:16px;font-weight:900;margin-top:1.5mm}
h2{font-size:12px;margin:2mm 0 1mm}
ul{margin:0;padding-left:4mm}
.note{white-space:pre-wrap;overflow-wrap:anywhere}
.foot{text-align:center;font-size:10px;margin-top:4mm}
.no-print{text-align:center;margin-top:5mm}
.no-print button{font:700 14px Arial;padding:10px 18px;border:0;border-radius:8px;background:#112342;color:#fff;cursor:pointer}
@media print{.no-print{display:none}}
</style></head><body>
<div class="brand">SOUNDSIDE PRINT CO.</div><div class="sub">Long Island, New York · persenapparel.com</div>
<h1>${esc(r.title)}</h1>${r.number?`<div class="num">#${esc(r.number)}</div>`:''}
<hr>${rows.map(([a,b])=>line(a,b)).join('')}
${items.length?`<hr>${items.map(x=>`<div class="item">${line((x.qty?x.qty+' × ':'')+x.name,Number.isFinite(Number(x.amount))&&x.amount!==undefined&&x.amount!==null&&x.amount!==''?money(x.amount):'')}${x.detail?`<div class="detail">${esc(x.detail)}</div>`:''}</div>`).join('')}`:''}
${(r.totals&&r.totals.length)||r.total!==undefined&&r.total!==null&&r.total!==''?`<hr>${(r.totals||[]).map(([a,b])=>line(a,b)).join('')}${r.total!==undefined&&r.total!==null&&r.total!==''?line('TOTAL',money(r.total),'total'):''}`:''}
${lists.map(([h,l])=>`<hr><h2>${esc(h)}</h2><ul>${l.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`).join('')}
${notes.map(([h,v])=>`<hr><h2>${esc(h)}</h2><div class="note">${esc(v)}</div>`).join('')}
<hr><div class="foot">Printed ${esc(when(printedAt))}<br>Thank you for choosing Persen Apparel</div>
<div class="no-print"><button type="button" onclick="window.print()">Print receipt</button></div>
</body></html>`;
}
function open(kind,record,links){
 const html=build(kind,record,links);
 const w=window.open('','_blank','width=420,height=760');
 if(!w)throw Error('Allow pop-ups for this site to print receipts.');
 w.document.open();w.document.write(html);w.document.close();
 w.focus();setTimeout(()=>{try{w.print()}catch(_){}} ,300);
 return w;
}
return Object.freeze({build,open,kinds:Object.freeze(Object.keys(KINDS))});
});
