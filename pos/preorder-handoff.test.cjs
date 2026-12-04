'use strict';
const fs=require('node:fs'),path=require('node:path');
const F=require('./isolated-guest-frame.cjs'),G=require('../pos-guest/preorder-summary.js');
const source=fs.readFileSync(path.join(__dirname,'../pos-guest/guest.js'),'utf8');
async function suite(F,G,guestSource,URLImpl){
 let n=0;const eq=(a,b)=>{if(a!==b)throw Error('Expected '+b+' got '+a);n++};
 const reject=async f=>{let bad=false;try{await f()}catch{bad=true}eq(bad,true)};
 const cashier='https://pos.persenapparel.com',guest='https://commandcenter-4yg.pages.dev',id='11111111-1111-4111-8111-111111111111',cap='a'.repeat(64);
 function frameFixture(){
  const listeners=new Map(),messages=[];
  const frame={contentWindow:{postMessage:(data,origin)=>messages.push({data,origin})},setAttribute(){},removeAttribute(){},remove(){}};
  const win={location:{origin:cashier},document:{createElement:()=>frame},addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name),setTimeout:()=>1,clearTimeout(){}};
  const bridge=F.createIsolatedGuestFrame({window:win,container:{appendChild(){}},cashierOrigin:cashier,guestOrigin:guest,guestEntryUrl:guest+'/pos-guest/'});
  return {bridge,messages,signal:(data,origin=guest,source=frame.contentWindow)=>listeners.get('message')?.({data,origin,source})};
 }
 let f=frameFixture(),p=f.bridge.open({checkoutId:id,capability:cap,checkoutKind:'christmas_preorder'});
 f.signal({type:'persen:checkout-ready:v1',preorderCheckout:true},cashier);eq(f.messages.length,0);
 f.signal({type:'persen:checkout-ready:v1',preorderCheckout:true},guest,{});eq(f.messages.length,0);
 f.signal({type:'persen:checkout-ready:v1'});await reject(()=>p);eq(f.messages.length,0);eq(f.bridge.active(),false);
 f=frameFixture();p=f.bridge.open({checkoutId:id,capability:cap,checkoutKind:'christmas_preorder'});f.signal({type:'persen:checkout-ready:v1',preorderCheckout:true});await p;eq(f.messages[0].origin,guest);eq(f.messages[0].data.checkoutKind,'christmas_preorder');f.bridge.dispose();eq(f.bridge.active(),false);
 f=frameFixture();p=f.bridge.open({checkoutId:id,capability:cap});f.signal({type:'persen:checkout-ready:v1'});await p;eq(Object.hasOwn(f.messages[0].data,'checkoutKind'),false);f.bridge.dispose();
 const legacy={checkoutId:id,items:[{name:'Fixture retail',quantity:1,lineTotal:'$45.00'}],total:'$45.00'};
 const pre={kind:'christmas_preorder',checkoutId:id,items:[{family:'hoodie',color:'red',size:'M',quantity:1,unit_cents:4500,line_cents:4500}],fulfillment:'shipping',subtotal_cents:4500,shipping_cents:895,tax_cents:0,total_cents:5395,payment_status:'not_paid',payment_policy:'full_upfront',paid_cents:0,amount_due_cents:5395,fulfillment_status:'reserved_incoming',payment_enabled:true,methods:['cash','venmo']};
 const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve()};
 function guestFixture(snapshot,checkoutKind){
  const listeners=new Map(),requests=[],messages=[];let doc;
  class Node{
   constructor(tag){this.tag=tag;this.children=[];this.style={};this.events={};this.isConnected=true;this.ownerDocument=doc;this._text='';this.className='';this.classList={toggle(){}};}
   set textContent(v){this._text=String(v);this.children=[]}
   get textContent(){return this._text+this.children.map(x=>x.textContent).join(' ')}
   append(...children){this.children.push(...children)}
   replaceChildren(...children){this.children=children;this._text=''}
   get firstChild(){return this.children[0]}
   setAttribute(){}
   addEventListener(k,fn){this.events[k]=fn}
   querySelector(sel){return all(this).find(x=>sel[0]==='.'?x.className.split(' ').includes(sel.slice(1)):x.tag===sel)||null}
   querySelectorAll(sel){return all(this).filter(x=>x.tag===sel)}
  }
  function all(node){return [node,...node.children.flatMap(all)]}
  doc={createElement:tag=>new Node(tag),getElementById:()=>root};const root=new Node('root');
  const parent={postMessage:(data,origin)=>messages.push({data,origin})};
  const window={parent,PersenPOSGuestPreorder:G,addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k)};
  const fetch=async (url,opts)=>{requests.push({url,opts,body:JSON.parse(opts.body)});return {ok:true,json:async()=>url.endsWith('/view')?snapshot:{accepted:true}}};
  class Abort{constructor(){this.signal={}}abort(){}}
  new Function('window','document','location','fetch','setTimeout','clearTimeout','AbortController','URL',guestSource)(window,doc,{origin:guest},fetch,()=>1,()=>{},Abort,URLImpl);
  const signal=(origin=cashier,source=parent)=>listeners.get('message')?.({origin,source,data:{type:'persen:checkout-bootstrap:v1',checkoutId:id,capability:cap,...(checkoutKind?{checkoutKind}: {})}});
  const click=text=>{const b=all(root).find(x=>x.tag==='button'&&x.textContent===text);if(!b)throw Error('Missing button '+text+' / '+root.textContent);b.events.click({})};
  const choose=method=>{const node=all(root).find(x=>x.tag==='input'&&x.value===method);if(!node)throw Error('Missing payment option '+method);node.events.change({})};
  return {root,signal,requests,messages,click,choose};
 }
 let g=guestFixture(legacy,'christmas_preorder');g.signal(guest);await flush();eq(g.requests.length,0);g.signal(cashier,{});await flush();eq(g.requests.length,0);g.signal();await flush();eq(g.requests.length,1);eq(g.root.textContent.includes('Checkout unavailable'),true);eq(g.requests[0].opts.credentials,'omit');
 g=guestFixture(pre);g.signal();await flush();eq(g.root.textContent.includes('Checkout unavailable'),true);
 for(const patch of [{payment_enabled:false},{payment_policy:'deposit'},{paid_cents:100,amount_due_cents:5295}]){g=guestFixture({...pre,...patch},'christmas_preorder');g.signal();await flush();eq(g.root.textContent.includes('Checkout unavailable'),true)}
 g=guestFixture(pre,'christmas_preorder');eq(g.messages[0].data.preorderCheckout,true);g.signal();await flush();eq(g.root.textContent.includes('Full payment upfront'),true);eq(g.root.textContent.includes('$53.95'),true);eq(g.root.textContent.includes('Shipping $8.95'),true);
 g.click('Next →');eq(g.root.textContent.includes('Apple Cash'),false);eq(g.root.textContent.includes('Cash'),true);eq(g.root.textContent.includes('Venmo'),true);g.choose('venmo');g.click('Next →');eq(g.root.textContent.includes('no delivery date guaranteed'),true);g.click('Submit & return to cashier →');await flush();
 eq(g.requests.length,2);eq(g.requests[1].body.kind,'christmas_preorder');eq(g.requests[1].body.paymentPreference,'venmo_info');eq(g.requests[1].body.paymentPolicy,'full_upfront');eq(g.requests[1].body.delayedFulfillmentAcknowledged,true);eq(Object.hasOwn(g.requests[1].body,'email'),false);eq(Object.hasOwn(g.requests[1].body,'phone'),false);eq(g.root.textContent.includes('does not mean you have paid'),true);
 g=guestFixture(legacy);g.signal();await flush();eq(g.root.textContent.includes('Fixture retail'),true);g.click('Next →');eq(g.root.textContent.includes("What's your phone number?"),true);
 return n;
}
suite(F,G,source,URL).then(n=>console.log(n+' preorder handoff assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
