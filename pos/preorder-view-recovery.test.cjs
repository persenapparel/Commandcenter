'use strict';
const fs=require('node:fs'),path=require('node:path'),M=require('./preorder-checkout-model.js');
async function suite(model,source){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('Expected '+b+' got '+a);n++};
 const req='00000000-0000-4000-8000-000000000003';
 function fixture(adapter,report){
  let authorized=true,removed=false,reset=0;const nodes=new Map();
  class Node{constructor(){this.children=[];this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.checked=false}append(...a){this.children.push(...a)}replaceChildren(){this.children=[]}remove(){removed=true}setAttribute(){}addEventListener(){}reset(){reset++;for(const x of Object.values(this.elements||{})){x.value='';x.checked=false}}querySelector(s){return node(s)}querySelectorAll(){return Object.values(node('form').elements)}}
  function node(s){if(!nodes.has(s))nodes.set(s,new Node());return nodes.get(s)}
  const form=node('form');form.elements=Object.fromEntries(['family','color','size','qty','fulfillment','name','email','phone','address1','address2','city','state','postal','ack'].map(k=>[k,new Node()]));
  Object.assign(form.elements.family,{value:'hoodie'});form.elements.color.value='red';form.elements.size.value='M';form.elements.qty.value='1';form.elements.fulfillment.value='shipping';
  const section=new Node(),host=new Node();host.closest=()=>true;host.childElementCount=0;
  const document={createElement:t=>t==='section'?section:new Node(),addEventListener(){},removeEventListener(){}};
  const window={PersenPOSPreorderCheckout:model,crypto:{randomUUID:()=>req}};
  new Function('window','document','setInterval','clearInterval',source)(window,document,()=>1,()=>{});
  const view=window.PersenPOSPreorderView.mount({host,isAuthorized:()=>authorized,adapter,onExit:()=>{},onRecoveryRequired:report});
  return {view,node,form,click:k=>node('[data-action="'+k+'"]').onclick(),lock:()=>{authorized=false},removed:()=>removed,reset:()=>reset};
 }
 let saved=0;
 let h=fixture({quote:async()=>{saved++;throw Error('unexpected quote')}},()=>{saved++});
 eq(h.node('[data-contact]').hidden,true);for(const x of ['review','inquiry','pay'])eq(h.node('[data-action="'+x+'"]').hidden,true);
 await h.click('add');eq(h.node('[data-total]').textContent,'Estimated total $53.95');await h.click('review');await h.click('inquiry');eq(saved,0);h.view.dispose();eq(h.removed(),true);
 let reports=[],resolve;h=fixture({inquiryOnly:true,inquiry:()=>new Promise(r=>{resolve=r})},id=>reports.push(id));
 h.form.elements.name.value='Fixture';h.form.elements.email.value='test@example.invalid';h.form.elements.ack.checked=true;
 await h.click('add');await h.click('review');eq(h.node('[data-action="inquiry"]').disabled,false);h.click('inquiry');eq(typeof resolve,'function');h.lock();h.view.dispose();eq(reports.length,1);eq(reports[0].request_id,req);eq(Object.keys(reports[0]).sort().join(','),'operation,request_id');eq(h.form.elements.name.value,'');resolve({kind:'christmas_preorder_inquiry',request_id:req,saved:true,inquiry_id:req,payment_status:'not_paid',fulfillment_status:'not_reserved'});for(let i=0;i<20;i++)await Promise.resolve();eq(reports.length,1);eq(h.removed(),true);
 // The sibling navigation can omit inquiryOnly; without a handoff the view
 // still must not collect a shipping address or claim payment is due.
 let delivered=[];h=fixture({inquiry:async()=>({kind:'christmas_preorder_inquiry',request_id:req,saved:true,inquiry_id:req,payment_status:'not_paid',fulfillment_status:'not_reserved',requires_acknowledgment:true})},id=>delivered.push(id));
 h.form.elements.name.value='Fixture';h.form.elements.email.value='fixture@example.invalid';h.form.elements.ack.checked=true;
 await h.click('add');eq(h.node('[data-address]').hidden,true);eq(h.node('[data-total]').textContent,'Estimated total $53.95');await h.click('review');h.click('inquiry');for(let i=0;i<20;i++)await Promise.resolve();eq(delivered.length,1);eq(delivered[0].request_id,req);eq(h.node('[data-status]').textContent.includes('Acknowledge'),true);h.view.dispose();eq(delivered.length,1);
 return n;
}
suite(M,fs.readFileSync(path.join(__dirname,'preorder-checkout-view.js'),'utf8')).then(n=>console.log(n+' preview/recovery assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
