'use strict';
// Low-stock alerts by size. Read-only: it only looks at stock numbers the
// register and back office already load (stock_items.quantity / reorder_at).
// A size is "low" at or below its reorder point; when no reorder point is set
// the default is 2 left. A size at 0 is "out".
(function(root){
 const DEFAULT_LOW=2;
 const SIZE_ORDER=['XS','S','M','L','XL','2XL','3XL','4XL','One Size'];
 const rank=size=>{const i=SIZE_ORDER.indexOf(size);return i<0?99:i};
 function threshold(item){
  const r=Number(item?.reorder_at);
  return Number.isInteger(r)&&r>0?r:DEFAULT_LOW;
 }
 function level(item,inCart=0){
  const left=Number(item?.quantity||0)-Number(inCart||0);
  if(left<=0)return 'out';
  if(left<=threshold(item))return 'low';
  return 'ok';
 }
 const sizeName=item=>String(item?.size||'').trim()||'One Size';
 // For one product: which sizes are low or gone.
 function groupAlert(variants){
  const low=[],out=[];
  for(const v of (variants||[]).slice().sort((a,b)=>rank(sizeName(a))-rank(sizeName(b)))){
   const l=level(v),label=sizeName(v)+(v.color&&new Set((variants||[]).map(x=>x.color)).size>1?' '+v.color:'');
   if(l==='out')out.push(label);else if(l==='low')low.push(label+' ('+v.quantity+')');
  }
  return {low,out};
 }
 function groupAlertText(variants){
  const {low,out}=groupAlert(variants);
  const parts=[];
  if(low.length)parts.push('Low: '+low.join(', '));
  if(out.length)parts.push('Sold out: '+out.join(', '));
  return parts.join(' · ');
 }
 // Every low or sold-out size across the stock list, worst first.
 function lowStockList(stock){
  return (stock||[])
   .map(x=>({id:x.id,product:String(x.product_name||x.sku||'Product'),color:String(x.color||''),size:sizeName(x),quantity:Number(x.quantity||0),reorder_at:threshold(x),level:level(x)}))
   .filter(x=>x.level!=='ok')
   .sort((a,b)=>a.quantity-b.quantity||a.product.localeCompare(b.product)||rank(a.size)-rank(b.size));
 }
 const api=Object.freeze({DEFAULT_LOW,threshold,level,groupAlert,groupAlertText,lowStockList,rank});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenStockAlerts=api;
})(typeof window!=='undefined'?window:null);
