'use strict';
function estimateText(e){
 const clean=(v,max=300)=>{if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f-\x9f]/.test(v))throw Error('Invalid print text');return v.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\x20-\x7e]/g,'?')};
 const int=(v,min,max)=>{if(!Number.isSafeInteger(v)||v<min||v>max)throw Error('Invalid print amount');return v};
 const money=n=>'$'+(int(n,0,100000000)/100).toFixed(2);
 const wrap=v=>{const result=[];let s=v;while(s.length>42){let p=s.lastIndexOf(' ',42);if(p<1)p=42;result.push(s.slice(0,p));s=s.slice(p).trimStart()}if(s)result.push(s);return result};
 if(!e||e.document_type!=='Estimate'||!/^EST-POS-[A-F0-9]{48}$/.test(e.invoice_number)||!Array.isArray(e.items)||e.items.length<1||e.items.length>40)throw Error('Invalid estimate payload');
 const date=new Date(e.created_at);if(!Number.isFinite(date.getTime()))throw Error('Invalid estimate date');
 const lines=['PERSEN APPAREL','Custom apparel | Long Island, NY','persenapparel.com','luke@persenapparel.com','(631) 644-0633','------------------------------------------','ESTIMATE - NOT PAID',...wrap(e.invoice_number),date.toLocaleString('en-US',{timeZone:'America/New_York',dateStyle:'medium',timeStyle:'short'})+' ET','',...wrap(clean(e.customer_name,150)),...wrap(clean(e.customer_phone,40)),...wrap(clean(e.customer_email,250)),'------------------------------------------'];
 let subtotal=0;
 for(const item of e.items){
  const qty=int(item.qty,1,999),unit=int(item.unit_cents,0,10000000),line=int(qty*unit,0,100000000);
  if(item.line_cents!==line)throw Error('Incorrect line total');subtotal+=line;
  lines.push(...wrap(clean(item.name,160)));
  for(const [label,value,max] of [['',item.description,300],['Size: ',item.size,80],['Design: ',item.design,300]])if(value)lines.push(...wrap(label+clean(value,max)));
  lines.push(...wrap(qty+' x '+money(unit)+' = '+money(line)),'');
 }
 if(subtotal!==e.subtotal_cents||int(subtotal+int(e.shipping_cents,0,100000000),0,100000000)!==e.total_cents)throw Error('Incorrect estimate total');
 lines.push('------------------------------------------','Subtotal: '+money(subtotal),'Shipping: '+money(e.shipping_cents),'TOTAL ESTIMATE: '+money(e.total_cents),'','ESTIMATE - NOT PAID','No payment has been collected.','Track your estimate with email verification:',...wrap('https://persenapparel.com/track-estimate'),'Scan QR or enter estimate number.','','');
 return lines.join('\n');
}
function createEstimateProcessor({rpc,raw,encode,logger=()=>{}}){
 if(typeof rpc!=='function'||typeof raw!=='function'||typeof encode!=='function')throw Error('Estimate worker dependencies required');
 let active=false;
 return async function processEstimate(){
  if(active)return null;active=true;
  try{
   const job=await rpc('pos_claim_estimate_print_job',{});
   if(job===null)return null;
   if(!job||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i).test(job.id))throw Error('Invalid estimate job');
   let submitted=false;
   try{await raw(encode(job.payload));submitted=true}catch{logger('Estimate print rejected or spool unconfirmed; inspect physically before retry.')}
   const ack=await rpc('pos_finish_estimate_print_job',{p_job:job.id,p_submitted:submitted});
   if(ack!==true)throw Error('Estimate print acknowledgment not confirmed; do not automatically retry');
   return {kind:'estimate',id:job.id,spooled:submitted};
  }finally{active=false}
 };
}
function escposEstimate(payload){
 const text=estimateText(payload);
 // Fixed URL only, never customer details or a verification token. Native Epson QR commands:
 const data=Buffer.from('https://persenapparel.com/track-estimate','ascii');
 const length=data.length+3;
 const qr=Buffer.concat([
  Buffer.from([0x1d,0x28,0x6b,4,0,49,65,50,0]), // Model 2
  Buffer.from([0x1d,0x28,0x6b,3,0,49,67,5]), // module width
  Buffer.from([0x1d,0x28,0x6b,3,0,49,69,49]), // error correction M
  Buffer.from([0x1d,0x28,0x6b,length&255,length>>8,49,80,48]),data,
  Buffer.from([0x1d,0x28,0x6b,3,0,49,81,48])
 ]);
 // No drawer pulse or sale-specific printer commands.
 return Buffer.concat([Buffer.from([0x1b,0x40]),Buffer.from(text,'ascii'),Buffer.from([0x0a,0x1b,0x61,1]),qr,Buffer.from([0x0a,0x1b,0x61,0,0x0a,0x0a,0x1d,0x56,0])]);
}
module.exports={estimateText,escposEstimate,createEstimateProcessor};
