'use strict';
// Server-only adapter for the private acknowledged-receipt SQL projection.
// No browser input, no payment, no stock change, no print/email side effects.
// The caller must obtain rows directly from the trusted source database.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
function projectAcknowledgedReceipt(row) {
 const fail=()=>{throw Error('Invalid acknowledged preorder receipt')};
 const p=row?.payload;
 if(!uuid(row?.order_id)||!p||p.schema_version!==1||p.channel!=='pos'||!uuid(p.request_id)||!uuid(p.sale_id)||
    row.order_number!=='CP-'+row.order_id.toUpperCase()||row.receipt_id!=='CPR-'+p.sale_id.toUpperCase()||
    !['cash','venmo'].includes(p.method)||!['pickup','shipping'].includes(p.fulfillment)||
    !Number.isSafeInteger(p.total_cents)||p.total_cents<=0||p.paid_cents!==p.total_cents||
    !Array.isArray(p.items)||!p.items.length||p.items.length>80||!Array.isArray(p.pos_items))fail();
 const created=new Date(row.created_at);
 if(!row.created_at||!Number.isFinite(created.getTime()))fail();
 const byVariant=new Map();
 for(const item of p.items){
  if(!uuid(item?.variant_id)||!Number.isInteger(item.qty)||item.qty<1||item.qty>99||byVariant.has(item.variant_id))fail();
  byVariant.set(item.variant_id,item.qty);
 }
 const items=[];let shippingLines=0;
 for(const line of p.pos_items){
  if(!line||line.stock_id!==null)fail();
  if(line.name==='Preorder shipping'){
   if('preorder_variant_id' in line||line.qty!==1||line.unit_cents!==895)fail();
   shippingLines++;continue;
  }
  const family=line.name==='Christmas Hoodie (preorder)'?'hoodie':line.name==='Christmas Crewneck (preorder)'?'crewneck':null;
  const color=typeof line.color==='string'?line.color.toLowerCase():'';
  const size=typeof line.size==='string'?line.size.toUpperCase():'';
  if(!family||!['red','green'].includes(color)||!['S','M','L','XL','XXL','XXXL'].includes(size)||
     !byVariant.has(line.preorder_variant_id)||line.qty!==byVariant.get(line.preorder_variant_id)||line.unit_cents!==4500)fail();
  byVariant.delete(line.preorder_variant_id);
  items.push({family,color,size,qty:line.qty,unit_cents:4500,line_cents:line.qty*4500});
 }
 const subtotal=items.reduce((n,line)=>n+line.line_cents,0);
 const shipping=p.fulfillment==='shipping'&&subtotal<10000?895:0;
 if(byVariant.size||subtotal!==p.subtotal_cents||shipping!==p.shipping_cents||
    shippingLines!==(shipping?1:0)||p.total_cents!==subtotal+shipping)fail();
 const email=p.customer?.email;
 if(typeof email!=='string'||email.length>254||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/).test(email)||
    /[\x00-\x1f\x7f]/.test(email)||p.customer.fulfillment!==p.fulfillment)fail();
 const order={kind:'christmas_preorder',order_id:row.order_id,order_number:row.order_number,receipt_id:row.receipt_id,
    created_at:created.toISOString(),payment_status:'paid_verified',persisted:true,payment_policy:'full_upfront',
    payment_method:p.method,fulfillment:p.fulfillment,fulfillment_status:'reserved_incoming',
    items,subtotal_cents:subtotal,shipping_cents:shipping,tax_cents:0,total_cents:p.total_cents,
    paid_cents:p.paid_cents,amount_due_cents:0};
 // The email address is separate from the printable payload. No customer name,
 // street, phone, employee credentials, or internal source payload is returned.
 return {order,emailTo:email,printKey:row.receipt_id+':print',emailKey:row.receipt_id+':email'};
}
async function readAcknowledgedReceipt(source,requestId){
 if(!uuid(requestId))throw Error('Invalid preorder request');
 const result=await source.query('select * from pos_internal.showroom_acknowledged_receipt($1)',[requestId]);
 if(!Array.isArray(result.rows)||result.rows.length>1)throw Error('Invalid receipt source result');
 if(!result.rows.length)return null;
 if(result.rows[0]?.payload?.request_id!==requestId)throw Error('Receipt request mismatch');
 return projectAcknowledgedReceipt(result.rows[0]);
}
module.exports={projectAcknowledgedReceipt,readAcknowledgedReceipt};
