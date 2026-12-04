import test from 'node:test';
import assert from 'node:assert/strict';
import {mountEstimateEditor} from '../showroom-estimate-editor.mjs';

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
 const old={HTMLElement:globalThis.HTMLElement,document:globalThis.document,setInterval:globalThis.setInterval,clearInterval:globalThis.clearInterval};
 let tick;let unlocked=true,attempt=0;const calls=[];
 globalThis.HTMLElement=Element;globalThis.document={createElement:t=>new Element(t)};
 globalThis.setInterval=fn=>(tick=fn,1);globalThis.clearInterval=()=>{};
 try{
  const host=new Element('host');
  const saveEstimate=async request=>{calls.push(request);if(++attempt===1)throw Error('Mock uncertain save');return {document_type:'Estimate',invoice_number:'EST-MOCK',total_cents:request.estimate.total_cents,print_queued:true}};
  assert.throws(()=>mountEstimateEditor(host,{canUseRegister:()=>false,saveEstimate}));
  let closed=0,acknowledged=0;
  const recovery={loadRecovery:async()=>({state:'clear'}),acknowledgeEstimate:async r=>{assert.equal(r.invoice_number,'EST-MOCK');assert.equal(r.request_id,calls.at(-1).request_id);acknowledged++;return true}};
  mountEstimateEditor(host,{canUseRegister:()=>unlocked,saveEstimate,...recovery,onClose:()=>{closed++}});await Promise.resolve();await Promise.resolve();
  const labels=()=>host.querySelectorAll('label'),field=name=>labels().find(n=>n.textContent===name).children[0];
  const button=name=>host.querySelectorAll('button').find(n=>n.textContent===name);
  const fill=()=>{field('Customer name').value='Test Customer';field('Phone').value='555-010-1234';field('Email').value='test@example.invalid';field('Product name').value='Mock Hoodie';field('Quantity').value='2';field('Unit price ($)').value='45.00';field('Shipping ($)').value='8.95'};
  fill();
  const approval=field('Owner badge').parent.parent;
  assert.equal(approval.hidden,true);assert.equal(calls.length,0);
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
  button('Close').click();assert.equal(closed,0);
  const acknowledge=button('Acknowledge saved document');assert.ok(acknowledge,'Saved-document acknowledgment control must exist');assert.equal(acknowledge.hidden,false);acknowledge.click();await Promise.resolve();await Promise.resolve();assert.equal(closed,1);assert.equal(acknowledged,1);assert.equal(host.children.length,0);
  mountEstimateEditor(host,{canUseRegister:()=>unlocked,saveEstimate,...recovery});await Promise.resolve();await Promise.resolve();fill();
  const allInputs=host.querySelectorAll('input');unlocked=false;tick();
  assert.equal(host.children.length,0);assert.ok(allInputs.every(n=>n.value===''));
 }finally{Object.assign(globalThis,old)}
});
