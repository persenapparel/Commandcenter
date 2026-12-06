export function normalizeEstimate(input) {
 const bad=(label)=>{throw new Error('Invalid '+label)};
 const clean=(value,max,label,required=false)=>{
  if(typeof value!=='string'||/[\x00-\x1f\x7f-\x9f]/.test(value)||value.trim().length>max||(required&&!value.trim()))bad(label);
  return value.trim();
 };
 const integer=(v,min,max,label)=>{if(!Number.isSafeInteger(v)||v<min||v>max)bad(label);return v};
 if(!input||!Array.isArray(input.items)||input.items.length<1||input.items.length>40)bad('line items');
 const customer_name=clean(input.customer_name,150,'customer name',true);
 const customer_email=clean(input.customer_email,250,'email',true);
 if(!/^[^\s@,<>"();:\\]+@[^\s@,<>"();:\\]+\.[^\s@,<>"();:\\]+$/.test(customer_email))bad('email');
 const customer_phone=clean(input.customer_phone,40,'phone',true);
 if(!/^[+0-9(). -]+$/.test(customer_phone)||customer_phone.replace(/\D/g,'').length<7)bad('phone');
 const items=input.items.map(item=>{
  if(!item||typeof item!=='object')bad('item');
  const name=clean(item.name,160,'product name',true);
  const description=clean(item.description??'',300,'description');
  const size=clean(item.size??'',80,'size');
  const design=clean(item.design??'',300,'design notes');
  const qty=integer(item.qty,1,999,'quantity');
  const unit_cents=integer(item.unit_cents,0,10000000,'unit price');
  const line_cents=integer(qty*unit_cents,0,100000000,'line total');
  return {name,description,size,design,qty,unit_cents,line_cents};
 });
 const subtotal_cents=integer(items.reduce((n,i)=>n+i.line_cents,0),0,100000000,'subtotal');
 const shipping_cents=integer(input.shipping_cents??0,0,100000000,'shipping');
 const total_cents=integer(subtotal_cents+shipping_cents,0,100000000,'total');
 return {customer_name,customer_email,customer_phone,items,subtotal_cents,shipping_cents,total_cents};
}

export function parseMoney(value) {
 if(typeof value!=='string'||! /^\d{1,7}(?:\.\d{1,2})?$/.test(value.trim()))throw new Error('Use a nonnegative amount with up to two decimal places');
 const [whole,fraction='']=value.trim().split('.');
 const amount=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(amount)||amount>100000000)throw new Error('Amount exceeds estimate limit');
 return amount;
}

export function commandCenterEstimate(estimate) {
 const e=normalizeEstimate(estimate);
 return {document_type:'Estimate',status:'Draft',customer_name:e.customer_name,customer_email:e.customer_email,customer_organization:'',
  line_items:e.items.map(i=>({name:i.name,description:i.description,size:i.size,design:i.design,quantity:i.qty,unit_price:i.unit_cents/100})),
  subtotal:e.subtotal_cents/100,shipping:e.shipping_cents/100,tax_amount:0,discount_type:'None',discount_value:0,discount_amount:0,total:e.total_cents/100,
  public_notes:'Customer phone: '+e.customer_phone};
}
