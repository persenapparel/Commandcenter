/* Register orders: sell like a normal sale, then save it as an order for pickup or shipping.
 * The cashier fills in the customer (name, phone, email; address when shipping). Shipping adds the
 * $8.95 "Shipping" line to the cart. After the sale is paid, the order is saved with a number
 * (PA-1001...) that prints on the receipt. The customer tracks it at persenapparel.com/track with
 * the order number + phone, and can save it to their account there.
 * Pure helpers are tested in node; the dialog runs in the browser only. */
(function(root,factory){const api=factory(root);if(typeof module==='object'&&module&&module.exports)module.exports=api;else root.PersenPOSOrders=api;})(typeof window!=='undefined'?window:globalThis,function(root){
 'use strict';
 const SHIPPING_CENTS=895;
 const KEY='persen-pos-order-pending-v1';
 const TRACK_URL='persenapparel.com/track';
 const STATES=['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];
 const clean=(v,max)=>String(v??'').replace(/[\x00-\x1f\x7f-\x9f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
 const digits=v=>String(v??'').replace(/[^0-9]/g,'');
 const money=c=>'$'+(c/100).toFixed(2);

 // Returns {ok:true,details} or {ok:false,error}. Same rules as the database function.
 function validate(input){
  const d={fulfillment:input?.fulfillment==='shipping'?'shipping':'pickup',name:clean(input?.name,100),phone:clean(input?.phone,32),
   email:clean(input?.email,254).toLowerCase(),street:clean(input?.street,200),city:clean(input?.city,100),
   state:clean(input?.state,2).toUpperCase(),zip:clean(input?.zip,10),note:clean(input?.note,300)};
  if(d.name.length<2)return {ok:false,error:'Enter the customer\'s name.'};
  if(!/^[0-9+(). -]{7,32}$/.test(d.phone)||digits(d.phone).length<7||digits(d.phone).length>15)return {ok:false,error:'Enter a phone number.'};
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email))return {ok:false,error:'Enter an email address.'};
  if(d.fulfillment==='shipping'){
   if(d.street.length<5)return {ok:false,error:'Enter the street address.'};
   if(d.city.length<2)return {ok:false,error:'Enter the city.'};
   if(!STATES.includes(d.state))return {ok:false,error:'Choose the state.'};
   if(!/^[0-9]{5}(-[0-9]{4})?$/.test(d.zip))return {ok:false,error:'Enter a 5-digit ZIP code.'};
  }else{d.street=d.city=d.state=d.zip='';}
  return {ok:true,details:d};
 }
 const isShippingLine=x=>!!x&&!x.stock_id&&String(x.name||'').trim().toLowerCase()==='shipping'&&x.unit_cents===SHIPPING_CENTS&&x.qty===1;
 const shippingLine=()=>({stock_id:null,name:'Shipping',size:'',color:'',qty:1,unit_cents:SHIPPING_CENTS,service:'Other',taxable:false});
 // Lines printed on the receipt for a saved order.
 function receiptLines(order){
  if(!order||!order.order_number)return [];
  const out=['ORDER '+order.order_number,order.fulfillment==='shipping'?'SHIP TO: '+order.address:'LOCAL PICKUP · we\'ll contact you when it\'s ready',
   order.customer_name+' · '+order.phone];
  if(order.email)out.push(order.email);
  out.push('Track your order or save it to your account: '+TRACK_URL+' (order # + phone)');
  return out;
 }

 // ---------- Browser state ----------
 let pending=null,saved=new Map(),dialog=null,opts={};
 const store=()=>{try{return root.localStorage}catch{return null}};
 function load(){try{const v=JSON.parse(store()?.getItem(KEY)||'null');if(v&&v.details&&validate(v.details).ok)pending=v;}catch{pending=null}}
 function persist(){try{pending?store()?.setItem(KEY,JSON.stringify(pending)):store()?.removeItem(KEY)}catch{}}
 const reg=()=>root.PersenPOSRegister;
 function current(){return pending?.details||null}
 function clear(){pending=null;persist();reg()?.setOrderShipping?.(false);renderBanner();}
 function el(tag,cls,text){const n=root.document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}

 function renderBanner(){
  const box=root.document?.getElementById('order-banner');if(!box)return;
  box.replaceChildren();
  const d=current();box.hidden=!d;if(!d)return;
  const text=el('div','order-banner-text');
  text.append(el('strong',null,d.fulfillment==='shipping'?'Order · Ship ($8.95 added)':'Order · Pickup'),el('small',null,d.name+' · '+d.phone+(d.fulfillment==='shipping'?' · '+d.city+', '+d.state:'')));
  const edit=el('button',null,'Edit');edit.type='button';edit.onclick=()=>open({});
  const remove=el('button',null,'Not an order');remove.type='button';remove.onclick=()=>{if(reg()?.checkoutOpen?.())return reg()?.notice?.('Finish or cancel the checkout first.');clear();};
  box.append(text,edit,remove);
 }

 function field(form,label,name,attrs={}){
  const l=el('label','order-field');l.append(el('span',null,label));
  const i=el(attrs.tag||'input');i.name=name;for(const [k,v] of Object.entries(attrs))if(k!=='tag')i.setAttribute(k,v);
  l.append(i);form.append(l);return i;
 }
 function build(){
  dialog=el('dialog','order-dialog');dialog.setAttribute('aria-labelledby','order-dialog-title');
  const form=el('form');form.method='dialog';form.noValidate=true;
  form.append(el('h2',null,'Order details'));form.querySelector('h2').id='order-dialog-title';
  form.append(el('p','hint','Sell it like a normal sale. After payment the receipt prints with an order number the customer can track.'));
  const how=el('fieldset','order-how');how.append(el('legend',null,'How do they get it?'));
  for(const [v,t] of [['pickup','Pickup'],['shipping','Ship it · $8.95']]){const l=el('label','order-choice');const r=el('input');r.type='radio';r.name='fulfillment';r.value=v;l.append(r,el('span',null,t));how.append(l)}
  form.append(how);
  field(form,'Customer name','name',{autocomplete:'name',maxlength:'100',required:''});
  field(form,'Phone','phone',{type:'tel',autocomplete:'tel',maxlength:'32',required:'',inputmode:'tel'});
  field(form,'Email','email',{type:'email',autocomplete:'email',maxlength:'254',required:''});
  const ship=el('div','order-ship');form.append(ship);
  field(ship,'Street address','street',{autocomplete:'street-address',maxlength:'200'});
  field(ship,'City','city',{autocomplete:'address-level2',maxlength:'100'});
  const st=field(ship,'State','state',{tag:'select',autocomplete:'address-level1'});
  st.append(el('option',null,'Choose…'));st.firstChild.value='';for(const s of STATES){const o=el('option',null,s);o.value=s;st.append(o)}
  field(ship,'ZIP code','zip',{autocomplete:'postal-code',maxlength:'10',inputmode:'numeric'});
  field(form,'Note (optional)','note',{maxlength:'300'});
  const err=el('p','order-error');err.setAttribute('role','alert');form.append(err);
  const row=el('div','order-actions');const cancel=el('button',null,'Cancel');cancel.type='button';cancel.value='cancel';
  const ok=el('button','primary','Save order details');ok.type='submit';row.append(cancel,ok);form.append(row);
  dialog.append(form);root.document.body.append(dialog);
  const sync=()=>{ship.hidden=form.elements.fulfillment.value!=='shipping'};
  how.addEventListener('change',sync);
  form.addEventListener('input',()=>{err.textContent=''});
  cancel.onclick=()=>dialog.close();
  form.addEventListener('submit',e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(form).entries());
   const v=validate(data);if(!v.ok){err.textContent=v.error;return}
   if(reg()?.checkoutOpen?.()){err.textContent='Finish or cancel the current checkout first.';return}
   const problem=reg()?.setOrderShipping?.(v.details.fulfillment==='shipping');
   if(typeof problem==='string'){err.textContent=problem;return}
   pending={details:v.details,at:Date.now()};persist();renderBanner();dialog.close();
   try{opts.onSaved?.()}catch(x){reg()?.notice?.(x.message)}
   reg()?.notice?.(v.details.fulfillment==='shipping'?'Order started · $8.95 shipping added. Add the items, then check out like a normal sale.':'Pickup order started. Add the items, then check out like a normal sale.');
  });
  dialog._sync=sync;dialog._form=form;dialog._err=err;
 }
 function open(options){
  opts=options||{};if(!dialog)build();
  const f=dialog._form,d=current()||{fulfillment:'pickup'};
  for(const k of ['name','phone','email','street','city','state','zip','note'])f.elements[k].value=d[k]||'';
  f.elements.fulfillment.value=d.fulfillment;dialog._err.textContent='';dialog._sync();
  dialog.showModal();f.elements.name.focus();
 }

 // Called once the sale is paid. Saves the order and shows the number.
 async function attach(sale){
  if(!sale?.id)return null;
  if(saved.has(sale.id))return saved.get(sale.id);
  if(!pending)return null;
  const items=Array.isArray(sale.snapshot?.items)?sale.snapshot.items:[];
  if(pending.details.fulfillment==='shipping'&&!items.some(isShippingLine)){
   reg()?.notice?.('This sale has no $8.95 shipping line, so it was not saved as a shipping order. Edit the order to try again.');
   return null;
  }
  const db=root.PA?.db;if(!db)return null;
  try{
   const {data,error}=await db.rpc('pos_record_order',{p_sale:sale.id,p_details:pending.details});
   if(error||!data?.order_number)throw Error(error?.message||'Order not confirmed');
   saved.set(sale.id,data);pending=null;persist();reg()?.setOrderShipping?.(false,{keepCart:true});renderBanner();
   showSaved(data);reg()?.refreshReceipt?.();
   return data;
  }catch(e){
   showRetry(sale,e.message);return null;
  }
 }
 function showSaved(order){
  const d=el('dialog','order-dialog order-saved');
  d.append(el('h2',null,'Order '+order.order_number+' saved'),el('p',null,order.fulfillment==='shipping'?'Ship to: '+order.address:'Pickup order'),
   el('p','hint','Give the customer the receipt. They can track it at '+TRACK_URL+' with the order number and their phone.'));
  const row=el('div','order-actions');
  const print=el('button','primary','Print receipt');print.type='button';print.onclick=()=>{d.close();d.remove();reg()?.printReceipt?.()};
  const done=el('button',null,'Done');done.type='button';done.onclick=()=>{d.close();d.remove()};
  row.append(done,print);d.append(row);root.document.body.append(d);d.showModal();
 }
 function showRetry(sale,message){
  const d=el('dialog','order-dialog');
  d.append(el('h2',null,'The sale is paid, but the order was not saved yet'),el('p',null,clean(message,200)||'Connection problem.'),el('p','hint','The order details are kept on this iPad. Try again.'));
  const row=el('div','order-actions');
  const later=el('button',null,'Later');later.type='button';later.onclick=()=>{d.close();d.remove()};
  const again=el('button','primary','Try again');again.type='button';again.onclick=()=>{d.close();d.remove();void attach(sale)};
  row.append(later,again);d.append(row);root.document.body.append(d);d.showModal();
 }
 function renderReceipt(saleId){
  const box=root.document?.getElementById('receipt-order');if(!box)return;
  const lines=receiptLines(saved.get(saleId));
  box.replaceChildren(...lines.map((t,i)=>el(i===0?'strong':'p',null,t)));
  box.hidden=!lines.length;
 }
 if(root.document){load();root.addEventListener?.('DOMContentLoaded',renderBanner);}
 return {validate,receiptLines,isShippingLine,shippingLine,SHIPPING_CENTS,TRACK_URL,open,current,clear,attach,renderBanner,renderReceipt,savedFor:id=>saved.get(id)||null,money};
});
