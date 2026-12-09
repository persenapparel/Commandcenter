'use strict';
// End-of-day event report. Pure math over pos_sales rows the back office
// already reads; it never writes to the database. Item lines come from each
// sale's snapshot.items (name, color, size, qty, unit_cents).
(function(root){
 const PAY_LABEL={cash:'Cash',venmo:'Venmo',apple_cash:'Apple Cash'};
 const money=c=>'$'+(Number(c||0)/100).toFixed(2);
 const int=n=>Number.isFinite(Number(n))?Math.round(Number(n)):0;
 function itemsOf(sale){
  const items=sale?.snapshot?.items;
  return Array.isArray(items)?items:[];
 }
 function hourLabel(h){const s=h%12||12;return s+(h<12?' AM':' PM')}
 function build(sales,{now=new Date()}={}){
  const rows=(sales||[]).filter(s=>s&&s.created_at);
  const r={sales:rows.length,gross:0,subtotal:0,discount:0,tax:0,pieces:0,average:0,
   payments:[],products:[],sizes:[],hours:[],first:null,last:null};
  const pay=new Map(),prod=new Map(),size=new Map(),hour=new Map();
  for(const s of rows){
   const total=int(s.total_cents);
   r.gross+=total;r.subtotal+=int(s.subtotal_cents);r.discount+=int(s.discount_cents);r.tax+=int(s.tax_cents);
   const method=String(s.payment_method||'cash');
   const p=pay.get(method)||{method,label:PAY_LABEL[method]||method,count:0,cents:0};p.count++;p.cents+=total;pay.set(method,p);
   const t=new Date(s.created_at);
   if(Number.isFinite(t.getTime())){
    if(!r.first||t<r.first)r.first=t;
    if(!r.last||t>r.last)r.last=t;
    const h=t.getHours(),b=hour.get(h)||{hour:h,label:hourLabel(h),count:0,cents:0};b.count++;b.cents+=total;hour.set(h,b);
   }
   for(const i of itemsOf(s)){
    const qty=Math.max(0,int(i.qty)),line=qty*int(i.unit_cents);
    if(!qty)continue;
    r.pieces+=qty;
    const name=String(i.name||'Item').trim()||'Item',color=String(i.color||'').trim();
    const key=name+'|'+color;
    const pr=prod.get(key)||{name,color,qty:0,cents:0};pr.qty+=qty;pr.cents+=line;prod.set(key,pr);
    const sz=String(i.size||'').trim();
    if(sz){const z=size.get(sz)||{size:sz,qty:0};z.qty+=qty;size.set(sz,z)}
   }
  }
  r.average=r.sales?Math.round(r.gross/r.sales):0;
  r.payments=[...pay.values()].sort((a,b)=>b.cents-a.cents);
  r.products=[...prod.values()].sort((a,b)=>b.qty-a.qty||b.cents-a.cents);
  const order=['XS','S','M','L','XL','2XL','3XL','4XL','One Size'];
  r.sizes=[...size.values()].sort((a,b)=>(order.indexOf(a.size)+1||99)-(order.indexOf(b.size)+1||99));
  r.hours=[...hour.values()].sort((a,b)=>a.hour-b.hour);
  r.busiest=r.hours.slice().sort((a,b)=>b.count-a.count||b.cents-a.cents)[0]||null;
  return r;
 }
 function summaryText(r,{title='Event'}={}){
  const lines=[title+' — '+r.sales+' sale'+(r.sales===1?'':'s')+', '+money(r.gross)];
  if(!r.sales)return lines[0]+'\nNo sales recorded.';
  lines.push(r.pieces+' pieces · average sale '+money(r.average)+(r.discount?' · discounts '+money(r.discount):'')+(r.tax?' · tax '+money(r.tax):''));
  lines.push('Payments: '+r.payments.map(p=>p.label+' '+money(p.cents)+' ('+p.count+')').join(', '));
  if(r.products.length)lines.push('Top sellers: '+r.products.slice(0,3).map(p=>p.name+(p.color?' '+p.color:'')+' ×'+p.qty).join(', '));
  if(r.sizes.length)lines.push('Sizes sold: '+r.sizes.map(z=>z.size+' '+z.qty).join(', '));
  if(r.busiest)lines.push('Busiest hour: '+r.busiest.label+' ('+r.busiest.count+' sale'+(r.busiest.count===1?'':'s')+')');
  return lines.join('\n');
 }
 function csvCell(v){let s=String(v??'');if(/^[\s]*[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"'}
 function csv(r,{title='Event'}={}){
  const out=[['Report',title],['Sales',r.sales],['Gross',(r.gross/100).toFixed(2)],['Pieces',r.pieces],['Average sale',(r.average/100).toFixed(2)],['Discounts',(r.discount/100).toFixed(2)],['Tax',(r.tax/100).toFixed(2)],[],['Payment','Sales','Amount']];
  for(const p of r.payments)out.push([p.label,p.count,(p.cents/100).toFixed(2)]);
  out.push([],['Product','Color','Pieces','Amount']);
  for(const p of r.products)out.push([p.name,p.color,p.qty,(p.cents/100).toFixed(2)]);
  out.push([],['Size','Pieces']);
  for(const z of r.sizes)out.push([z.size,z.qty]);
  out.push([],['Hour','Sales','Amount']);
  for(const h of r.hours)out.push([h.label,h.count,(h.cents/100).toFixed(2)]);
  return out.map(row=>row.map(csvCell).join(',')).join('\r\n');
 }
 const api=Object.freeze({build,summaryText,csv,money});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenEventReport=api;
})(typeof window!=='undefined'?window:null);
