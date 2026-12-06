import test from 'node:test';
import assert from 'node:assert/strict';
import {mountEstimateEditor,formatConfirmedEstimateCopy,isConfirmedDocument} from '../showroom-estimate-editor.mjs';

// Minimal DOM fixture, no real customer records or network. Browser/iPad
// layout and barcode input still require an actual integration test.
class Element {
 constructor(tag){this.tagName=tag;this.children=[];this.listeners={};this.value='';this.disabled=false;this.hidden=false;this.textContent=''}
 append(...nodes){for(const n of nodes){n.parent=this;this.children.push(n)}}
 replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes)}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null}}
 setAttribute(){}
 addEventListener(name,fn){this.listeners[name]=fn}
 focus(){}
 querySelectorAll(tags){const names=tags.split(',');return this.children.flatMap(n=>[...(names.includes(n.tagName)?[n]:[]),...n.querySelectorAll(tags)])}
 click(){if(!this.disabled&&!this.hidden)this.listeners.click?.()}
}
test('owner reviews frozen estimate, fresh credentials on exact retry, lock clears draft',async()=>{
 const old={HTMLElement:globalThis.HTMLElement,document:globalThis.document,setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval,window:globalThis.window};
 let tick;let unlocked=true,attempt=0;const calls=[];const number='EST-POS-'+'A'.repeat(48);let printed=0,printClosed=0,confirmPrint=false,paper=null;
 const popup={opener:{},document:{createElement:()=>({style:{}}),body:{replaceChildren:p=>{paper=p}}},addEventListener(){},focus(){},print(){printed++},close(){printClosed++}};
 globalThis.window={confirm:()=>confirmPrint,open:()=>popup};
 globalThis.HTMLElement=Element;globalThis.document={createElement:t=>new Element(t)};
 globalThis.setInterval=fn=>(tick=fn,1);globalThis.clearInterval=()=>{};
 try{
  const host=new Element('host');
  const saveEstimate=async request=>{calls.push(request);if(++attempt===1)throw Error('Mock uncertain save');return {document_type:'Estimate',invoice_number:number,total_cents:request.estimate.total_cents,print_queued:true}};
  assert.throws(()=>mountEstimateEditor(host,{canUseRegister:()=>false,saveEstimate}));
  let closed=0,acknowledged=0;
  const recovery={loadRecovery:async()=>({state:'clear'}),acknowledgeEstimate:async r=>{assert.equal(r.invoice_number,number);assert.equal(r.request_id,calls.at(-1).request_id);acknowledged++;return acknowledged>1}};
  mountEstimateEditor(host,{canUseRegister:()=>unlocked,saveEstimate,...recovery,onClose:()=>{closed++}});await Promise.resolve();await Promise.resolve();
  const labels=()=>host.querySelectorAll('label'),field=name=>labels().find(n=>n.textContent===name).children[0];
  const button=name=>host.querySelectorAll('button').find(n=>n.textContent===name);
  const fill=()=>{field('Customer name').value='Test Customer';field('Phone').value='555-010-1234';field('Email').value='test@example.invalid';field('Product name').value='Mock Hoodie';field('Quantity').value='2';field('Unit price ($)').value='45.00';field('Shipping ($)').value='8.95'};
  fill();
  const approval=field('Owner badge').parent.parent;
  assert.equal(approval.hidden,true);assert.equal(calls.length,0);assert.equal(button('Print saved estimate copy').hidden,true);button('Print saved estimate copy').click();assert.equal(printed,0);
  button('Review estimate & print').click();
  assert.equal(approval.hidden,false);assert.equal(field('Unit price ($)').disabled,true);assert.equal(field('Customer name').disabled,true);
  field('Owner badge').value='mock-owner-badge';field('Owner PIN').value='mock-pin';
  button('Edit before approval').click();
  assert.equal(approval.hidden,true);assert.equal(field('Owner badge').value,'');assert.equal(field('Owner PIN').value,'');assert.equal(field('Unit price ($)').disabled,false);
  field('Unit price ($)').value='46.00';
  button('Review estimate & print').click();
  const confirm=button('Owner: approve, save & queue print');
  confirm.click();assert.equal(calls.length,0);
  field('Owner badge').value='mock-owner-badge';field('Owner PIN').value='mock-pin';
  confirm.click();await Promise.resolve();await Promise.resolve();
  assert.equal(calls.length,1);assert.equal(calls[0].estimate.total_cents,10095);assert.equal(calls[0].print,true);
  assert.equal(field('Owner badge').value,'');assert.equal(field('Owner PIN').value,'');assert.equal(button('Edit before approval').disabled,true);
  button('Close').click();assert.equal(closed,0);assert.equal(host.children.length,1);assert.ok(host.querySelectorAll('p').some(n=>n.textContent.includes('Resolve or acknowledge')));
  confirm.click();assert.equal(calls.length,1);
  field('Owner badge').value='mock-owner-badge';field('Owner PIN').value='mock-pin';
  confirm.click();await Promise.resolve();await Promise.resolve();
  assert.equal(calls.length,2);assert.equal(calls[0].request_id,calls[1].request_id);assert.deepEqual(calls[0].estimate,calls[1].estimate);assert.equal(confirm.disabled,true);
  const printCopy=button('Print saved estimate copy');assert.equal(printCopy.hidden,false);printCopy.click();assert.equal(printed,0);confirmPrint=true;printCopy.click();assert.equal(printed,1);assert.equal(popup.opener,null);assert.match(paper.textContent,/ESTIMATE — NOT PAID/);assert.match(paper.textContent,/\$100\.95/);assert.match(paper.textContent,/Mock Hoodie/);assert.ok(!paper.textContent.includes('mock-pin'));assert.equal(calls.length,2);
  assert.throws(()=>formatConfirmedEstimateCopy(calls[1].estimate,{document_type:'Invoice',invoice_number:number,total_cents:10095}));
  assert.throws(()=>formatConfirmedEstimateCopy(calls[1].estimate,{document_type:'Estimate',invoice_number:number,total_cents:1}));
  assert.throws(()=>formatConfirmedEstimateCopy(calls[1].estimate,{document_type:'Estimate',invoice_number:'EST-MOCK',total_cents:10095}));
  button('Close').click();assert.equal(closed,0);
  const acknowledge=button('Acknowledge saved document');assert.ok(acknowledge,'Saved-document acknowledgment control must exist');assert.equal(acknowledge.hidden,false);acknowledge.click();await Promise.resolve();await Promise.resolve();assert.equal(closed,1);assert.equal(acknowledged,2);assert.equal(host.children.length,0);assert.equal(printClosed,1);
  mountEstimateEditor(host,{canUseRegister:()=>unlocked,saveEstimate,...recovery});await Promise.resolve();await Promise.resolve();fill();
  const allInputs=host.querySelectorAll('input');unlocked=false;tick();
  assert.equal(host.children.length,0);assert.ok(allInputs.every(n=>n.value===''));
 }finally{Object.assign(globalThis,old)}
});

test('document confirmation requires canonical type-specific number and exact total',()=>{
 const e='EST-POS-'+'A'.repeat(48), i='INV-POS-'+'B'.repeat(48);
 const estimate={document_type:'Estimate',invoice_number:e,total_cents:4500};
 const invoice={document_type:'Invoice',invoice_number:i,total_cents:4500};
 assert.equal(isConfirmedDocument(estimate,'Estimate',4500),true);
 assert.equal(isConfirmedDocument(invoice,'Invoice',4500),true);
 assert.equal(isConfirmedDocument({...estimate,invoice_number:i},'Estimate',4500),false);
 assert.equal(isConfirmedDocument({...invoice,invoice_number:e},'Invoice',4500),false);
 assert.equal(isConfirmedDocument({...estimate,invoice_number:'EST-MOCK'},'Estimate',4500),false);
 assert.equal(isConfirmedDocument({...estimate,total_cents:4501},'Estimate',4500),false);
 assert.equal(isConfirmedDocument(null,'Estimate',4500),false);
 assert.equal(isConfirmedDocument(estimate,'Estimate','4500'),false);
 assert.equal(isConfirmedDocument(estimate,'Other',4500),false);
 assert.equal(isConfirmedDocument({...estimate,invoice_number:e.toLowerCase()},'Estimate',4500),false);
});
