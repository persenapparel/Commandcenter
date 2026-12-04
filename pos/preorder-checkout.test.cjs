'use strict';
const M=require('./preorder-checkout-model.js'),G=require('../pos-guest/preorder-summary.js'),R=require('./preorder-receipt.js');
function suite(M,G,R){
 return (async()=>{
  let n=0;const equal=(a,b)=>{if(a!==b)throw Error('Expected '+b+' got '+a);n++};
  const throws=f=>{let bad=false;try{f()}catch{bad=true}equal(bad,true)};
  const rejects=async f=>{let bad=false;try{await f()}catch{bad=true}equal(bad,true)};
  const l={family:'hoodie',color:'red',size:'M',qty:1},c={name:'Fixture Customer',email:'fixture@example.invalid'};
  for(const [qty,ship,pickup] of [[1,5395,4500],[2,9895,9000],[3,13500,13500],[4,18000,18000]]){
   equal(M.preview([{...l,qty}],'shipping').total_cents,ship);equal(M.preview([{...l,qty}],'pickup').total_cents,pickup);
  }
  equal(M.preview([l,l],'pickup').items[0].qty,2);
  for(const item of [{...l,family:'longsleeve'},{...l,color:'unknown'},{...l,size:'unknown'},{...l,qty:0},{...l,qty:1.5},{...l,qty:100}])throws(()=>M.preview([item],'pickup'));
  throws(()=>M.preview([],'pickup'));throws(()=>M.preview([l],'unknown'));throws(()=>M.customerOf(c,'shipping'));throws(()=>M.customerOf({name:'Fixture'},'pickup'));throws(()=>M.customerOf({name:'Fixture',email:'bad'},'pickup'));
  equal(M.customerOf({...c,address1:'123 Fixture Road',city:'Test',state:'NY',postal:'00000'},'shipping').shipping.country,'US');
  equal(Object.hasOwn(M.customerOf({...c,address1:'secret'},'pickup'),'shipping'),false);
  const clock=Date.parse('2026-12-04T17:00:00Z');
  const makeQuote=r=>({...M.preview(r.items,r.fulfillment),kind:'christmas_preorder_quote',request_id:r.request_id,quote_id:'fixture-quote',authorized:true,incoming_verified:true,payment_enabled:true,payment_policy:'full_upfront',amount_due_cents:M.preview(r.items,r.fulfillment).total_cents,tax_cents:0,expires_at:new Date(clock+60000).toISOString(),items:r.items.map(x=>({...x,variant_id:'fixture-variant',unit_cents:4500,incoming_verified:true})),methods:['cash','venmo']});
  const request={request_id:'fixture-id',items:[l],fulfillment:'pickup'};
  const q=makeQuote(request);
  equal(M.paymentGate(q,request,clock),true);
  for(const patch of [{payment_policy:'deposit'},{payment_policy:undefined},{amount_due_cents:100},{amount_due_cents:undefined},{authorized:false},{incoming_verified:false},{payment_enabled:false},{total_cents:1},{tax_cents:1},{request_id:'wrong'},{expires_at:new Date(clock).toISOString()},{methods:[]},{methods:['applecash']},{items:[{...q.items[0],incoming_verified:false}]},{items:[{...q.items[0],unit_cents:4000}]}])equal(M.paymentGate({...q,...patch},request,clock),false);
  let auth=true,now=clock,handed=0;
  const ctrl=M.createController({isAuthorized:()=>auth,now:()=>now,newId:()=>'fixture-id',adapter:{quote:async r=>makeQuote(r),handoff:async r=>{handed++;return {kind:'christmas_preorder_handoff',request_id:r.request_id,isolated:true,cashier_locked:true,payment_policy:'full_upfront',checkout_id:'fixture-checkout'}}}});
  throws(()=>ctrl.prepare([l],'pickup',c,false));ctrl.prepare([l],'pickup',c,true);equal(ctrl.status().canPay,false);equal(await ctrl.checkQuote(),true);equal(ctrl.status().canPay,true);now=clock+61000;equal(ctrl.status().canPay,false);await rejects(()=>ctrl.submit('handoff'));now=clock;auth=false;equal(ctrl.status().canPay,false);await rejects(()=>ctrl.submit('handoff'));auth=true;
  const first=ctrl.submit('handoff');await rejects(()=>ctrl.submit('handoff'));equal(await first,'handed_off');equal(handed,1);equal(ctrl.status().canPay,false);
  let inquiries=0;
  const inquiry=M.createController({isAuthorized:()=>true,newId:()=>'fixture-inquiry',adapter:{inquiry:async r=>{inquiries++;return {kind:'christmas_preorder_inquiry',request_id:r.request_id,saved:true,payment_status:'not_paid',fulfillment_status:'not_reserved',inquiry_id:'fixture-inquiry'}}}});
  inquiry.prepare([l],'pickup',c,true);equal(await inquiry.checkQuote(),false);equal(inquiry.status().canPay,false);equal(inquiry.status().canInquire,true);const p=inquiry.submit('inquiry');await rejects(()=>inquiry.submit('inquiry'));equal(await p,'inquiry_saved');equal(inquiries,1);
  const failed=M.createController({isAuthorized:()=>true,newId:()=>'fixture-fail',adapter:{inquiry:async()=>{throw Error('Network')}}});
  failed.prepare([l],'pickup',c,true);await rejects(()=>failed.submit('inquiry'));equal(failed.status().state,'uncertain');equal(failed.recovery().request_id,'fixture-fail');equal(failed.recovery().operation,'inquiry');throws(()=>failed.prepare([l],'pickup',c,true));await rejects(()=>failed.submit('inquiry'));
  const g={kind:'christmas_preorder',checkoutId:'fixture-checkout',items:[{family:'hoodie',color:'red',size:'M',quantity:1,unit_cents:4500,line_cents:4500}],fulfillment:'shipping',subtotal_cents:4500,shipping_cents:895,tax_cents:0,total_cents:5395,payment_status:'not_paid',payment_policy:'full_upfront',paid_cents:0,amount_due_cents:5395,fulfillment_status:'reserved_incoming',payment_enabled:true,methods:['cash','venmo'],customer:{email:'private@example.invalid'},staff_secret:'private'};
  const publicSnapshot=G.snapshot(g,g.checkoutId);
  equal(publicSnapshot.total,'$53.95');equal(publicSnapshot.methods.length,2);equal(Object.hasOwn(publicSnapshot,'customer'),false);equal(Object.hasOwn(publicSnapshot,'staff_secret'),false);equal(G.snapshot({...g,payment_enabled:false},g.checkoutId).methods.length,0);equal(G.snapshot({...g,fulfillment_status:'awaiting_stock'},g.checkoutId).methods.length,0);equal(G.snapshot({...g,payment_status:'paid_verified',paid_cents:5395,amount_due_cents:0},g.checkoutId).methods.length,0);
  throws(()=>G.snapshot({...g,payment_policy:'deposit'},g.checkoutId));throws(()=>G.snapshot({...g,paid_cents:100,amount_due_cents:5295},g.checkoutId));throws(()=>G.snapshot({...g,payment_status:'paid_verified'},g.checkoutId));throws(()=>G.snapshot(g,'wrong'));throws(()=>G.snapshot({...g,total_cents:1},g.checkoutId));throws(()=>G.snapshot({...g,methods:['applecash']},g.checkoutId));
  const order={...g,order_id:'order-fixture',order_number:'P-001',receipt_id:'receipt-fixture',created_at:'2026-12-04T17:00:00Z',persisted:true,payment_status:'paid_verified',payment_method:'cash',paid_cents:5395,amount_due_cents:0,items:[{...l,unit_cents:4500,line_cents:4500}]};
  const receipt=R.prepare(order);equal(receipt.total_cents,5395);equal(receipt.print_width_mm,80);equal(R.textLines(order).includes('Delayed fulfillment. No delivery date is guaranteed.'),true);
  equal(receipt.paid_cents,5395);equal(receipt.amount_due_cents,0);throws(()=>R.prepare({...order,paid_cents:100,amount_due_cents:5295}));throws(()=>R.prepare({...order,payment_policy:'deposit'}));throws(()=>R.prepare({...order,paid_cents:5394}));throws(()=>R.prepare({...order,paid_cents:5396}));throws(()=>R.prepare({...order,payment_status:'not_paid'}));throws(()=>R.prepare({...order,persisted:false}));throws(()=>R.prepare({...order,total_cents:1}));throws(()=>R.prepare({...order,payment_method:'applecash'}));
  return n;
 })()
}
suite(M,G,R).then(n=>console.log(n+' preorder assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
