/* Persen POS back office: daily sales summary (owner request, Dec 9).
   Uses the recorded sales and checkouts the back office already loads (admin.js).
   Read-only: it changes nothing and sends nothing. Print is an 80 mm Epson receipt. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;if(root)root.PersenDailySummary=api;})(typeof window!=='undefined'?window:globalThis,function(){
'use strict';
const METHODS=[['cash','Cash'],['venmo_info','Venmo'],['apple_cash_info','Apple Pay']];
const money=c=>'$'+(Number(c||0)/100).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
// Local calendar day as YYYY-MM-DD.
function dayKey(value){const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function summarize(sales,checkouts,day){
 const byId=new Map((checkouts||[]).map(c=>[c.id,c]));
 const rows=(sales||[]).filter(s=>dayKey(s.created_at)===day);
 const methods=new Map(METHODS.map(([k,label])=>[k,{label,count:0,cents:0}]));
 const other={label:'Other / not recorded',count:0,cents:0};
 const items=new Map();
 let total=0,tendered=0,change=0;
 for(const s of rows){
  const c=byId.get(s.checkout_id)||{};
  const cents=Number(s.total_cents)||0;total+=cents;
  const m=methods.get(c.payment_preference)||other;m.count++;m.cents+=cents;
  if(c.payment_preference==='cash'){tendered+=Number(s.tendered_cents)||0;change+=Number(s.change_cents)||0}
  for(const i of Array.isArray(c.items)?c.items:[]){
   const name=[String(i.name||'Item'),[i.color,i.size].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
   items.set(name,(items.get(name)||0)+(Number(i.qty)||0));
  }
 }
 const lines=[...methods.values()];if(other.count)lines.push(other);
 return {day,count:rows.length,total,methods:lines,cashIn:tendered-change,tendered,change,
  items:[...items.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([name,qty])=>({name,qty}))};
}
function receiptHtml(s,printedAt=new Date()){
 const row=(a,b,cls='')=>`<div class="row ${cls}"><span>${esc(a)}</span><span>${esc(b)}</span></div>`;
 const label=new Date(s.day+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'});
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Daily sales ${esc(s.day)}</title><style>
@page{size:80mm auto;margin:0}*{box-sizing:border-box}html,body{margin:0;background:#fff;color:#000}
body{width:80mm;padding:4mm 4mm 8mm;font:12px/1.35 "Helvetica Neue",Arial,sans-serif}
.brand{text-align:center;font-weight:900;font-size:17px;letter-spacing:.08em}h1{text-align:center;font-size:14px;margin:2mm 0 0}
.sub{text-align:center}hr{border:0;border-top:1px dashed #000;margin:3mm 0}.row{display:flex;justify-content:space-between;gap:3mm}
.big{font-size:16px;font-weight:900}h2{font-size:12px;margin:0 0 1mm}.foot{text-align:center;font-size:10px;margin-top:4mm}
.no-print{text-align:center;margin-top:5mm}.no-print button{font:700 14px Arial;padding:10px 18px;border:0;border-radius:8px;background:#14284B;color:#fff}
@media print{.no-print{display:none}}</style></head><body>
<div class="brand">SOUNDSIDE PRINT CO.</div><h1>DAILY SALES</h1><div class="sub">${esc(label)}</div><hr>
${row('Sales',String(s.count))}${row('TOTAL',money(s.total),'big')}<hr><h2>By payment</h2>
${s.methods.map(m=>row(m.label+' ('+m.count+')',money(m.cents))).join('')}<hr><h2>Cash drawer</h2>
${row('Cash received',money(s.tendered))}${row('Change given',money(s.change))}${row('Cash kept',money(s.cashIn),'big')}
${s.items.length?`<hr><h2>Items sold</h2>${s.items.map(i=>row(i.name,'× '+i.qty)).join('')}`:''}
<hr><div class="foot">Printed ${esc(printedAt.toLocaleString('en-US'))}<br>Venmo and Apple Pay are confirmed by the owner, not processed by the POS.</div>
<div class="no-print"><button type="button" onclick="window.print()">Print</button></div></body></html>`;
}
let state={sales:[],checkouts:[]};
function render(){
 const host=document.getElementById('daily-summary-body'),picker=document.getElementById('daily-summary-date');
 if(!host||!picker)return;
 if(!picker.value)picker.value=dayKey(new Date());
 const s=summarize(state.sales,state.checkouts,picker.value);
 const tile=(label,value,sub)=>{const d=document.createElement('div');d.className='daily-tile';const b=document.createElement('strong');b.textContent=value;const l=document.createElement('span');l.textContent=label;d.append(b,l);if(sub){const m=document.createElement('small');m.textContent=sub;d.append(m)}return d};
 const grid=document.createElement('div');grid.className='daily-grid';
 grid.append(tile('Total sales',money(s.total),s.count+' sale'+(s.count===1?'':'s')));
 for(const m of s.methods)grid.append(tile(m.label,money(m.cents),m.count+' sale'+(m.count===1?'':'s')));
 grid.append(tile('Cash kept in drawer',money(s.cashIn),'Received '+money(s.tendered)+' · change '+money(s.change)));
 const list=document.createElement('p');list.className='daily-items';
 list.textContent=s.items.length?'Items sold: '+s.items.map(i=>i.qty+' × '+i.name).join(', '):'No sales recorded on this day.';
 host.replaceChildren(grid,list);
 const print=document.getElementById('daily-summary-print');if(print)print.disabled=!s.count;
}
function update(data){state={sales:data?.sales||[],checkouts:data?.checkouts||[]};render()}
function print(){
 const picker=document.getElementById('daily-summary-date');
 const w=window.open('','_blank','width=420,height=760');if(!w)throw Error('Allow pop-ups to print the daily summary.');
 w.document.open();w.document.write(receiptHtml(summarize(state.sales,state.checkouts,picker.value)));w.document.close();
 w.focus();setTimeout(()=>{try{w.print()}catch(_){}},300);
}
if(typeof document!=='undefined'){
 document.addEventListener('DOMContentLoaded',()=>{
  document.getElementById('daily-summary-date')?.addEventListener('change',render);
  document.getElementById('daily-summary-print')?.addEventListener('click',()=>{try{print()}catch(e){alert(e.message)}});
 });
}
return Object.freeze({summarize,receiptHtml,update,dayKey});
});
