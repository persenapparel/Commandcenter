'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const canonical=require('../customer-checkout-screen.cjs').createCustomerCheckout;
const source=fs.readFileSync(require.resolve('../../pos-guest/guest.js'),'utf8');
const start=source.indexOf('const createCustomerCheckout=(()=>{');
const end=source.indexOf('function createGuestApi(){',start);
assert.ok(start>=0&&end>start);
const hosted=vm.runInNewContext(source.slice(start,end)+'\ncreateCustomerCheckout',{URL,Date,Math});
function dom(){
 const doc={createElement(tag){return new Node(tag)}};
 class Node{
  constructor(tag){this.tag=tag;this.children=[];this.style={};this.events={};this.ownerDocument=doc;this.textContent='';this.className='';this.disabled=false}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes}
  setAttribute(){}
  addEventListener(event,fn){this.events[event]=fn}
  emit(event){this.events[event]?.({})}
  querySelector(selector){return walk(this).find(n=>'.'+n.className===selector)||null}
 }
 function walk(n){return [n,...n.children.flatMap(walk)]}
 const root=new Node('root');
 return {root,find:fn=>walk(root).find(fn),copy:()=>walk(root).map(n=>n.textContent).join(' ')};
}
for(const [name,controller] of [['module',canonical],['hosted',hosted]]){
 const origins={origin:'https://guest.example.test',cashierOrigin:'https://cashier.example.test'};
 test(name+' connection error offers cashier recovery without declaring payment status',async()=>{
  const d=dom();
  await controller({...origins,root:d.root,guestApi:{view:async()=>{throw Error('offline')},submit:async()=>{throw Error('unexpected')}}}).start();
  assert.match(d.copy(),/Checkout unavailable/);
  assert.match(d.copy(),/does not confirm a payment/);
  assert.doesNotMatch(d.copy(),/No payment was completed/);
 });
 test(name+' ambiguous submission is one-shot and tells cashier to reconcile',async()=>{
  const d=dom();let submits=0;
  const guestApi={view:async()=>({checkoutId:'11111111-1111-4111-8111-111111111111',items:[{name:'Shirt',quantity:1,lineTotal:'$20'}],total:'$20'}),submit:async()=>{submits++;throw Error('lost response')}};
  await controller({...origins,root:d.root,guestApi}).start();
  const click=cls=>{const node=d.find(n=>n.className===cls);assert.ok(node,cls);node.emit('click')};
  click('guest-next');click('guest-skip');click('guest-skip');
  d.find(n=>n.tag==='input'&&n.value==='cash').emit('change');
  click('guest-next');
  assert.doesNotMatch(d.copy(),/for this test/);
  const submit=d.find(n=>n.className==='guest-next');
  submit.emit('click');submit.emit('click');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(submits,1);
  assert.match(d.copy(),/Checkout needs cashier review/);
  assert.match(d.copy(),/may have been received/);
  assert.match(d.copy(),/Do not pay again/);
  assert.equal(d.find(n=>n.className==='guest-next'),undefined);
 });
}
