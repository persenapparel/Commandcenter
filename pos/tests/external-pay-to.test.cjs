'use strict';
// When the customer chooses Venmo or Apple Cash, the cashier screen shows where to send the money.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('pos/register.js','utf8');
const start=source.indexOf('const EXTERNAL_PAY_TO=');
const end=source.indexOf('async function ownerApproveExternalPayment(');
assert.ok(start>0&&end>start);
const C=require('../pos-core.js');
function panel(method,{status='contact_received',owns=true}={}){
 const el={};const by=id=>(el[id]=el[id]||{textContent:'',hidden:true});
 const ctx={C,by,checkout:{id:'c1',status,payment_preference:method,total_cents:4500},
  window:{PersenPOSSwivel:{ownsCheckout:()=>owns}}};
 vm.runInNewContext(source.slice(start,end)+';updateExternalApprovalPanel();',ctx);
 return el;
}
test('Venmo shows @persenapparel and the amount',()=>{
 const el=panel('venmo_info');
 assert.equal(el['external-approval-panel'].hidden,false);
 assert.equal(el['external-pay-to-handle'].textContent,'@persenapparel');
 assert.match(el['external-pay-to-label'].textContent,/\$45\.00 by Venmo/);
});
test('Apple Cash shows the phone number and the amount',()=>{
 const el=panel('apple_cash_info');
 assert.equal(el['external-pay-to-handle'].textContent,'(631) 644-0633');
 assert.match(el['external-pay-to-label'].textContent,/\$45\.00 by Apple Cash/);
});
test('cash or an unresumed checkout shows no transfer panel',()=>{
 assert.equal(panel('cash')['external-approval-panel'].hidden,true);
 assert.equal(panel('venmo_info',{owns:false})['external-approval-panel'].hidden,true);
 assert.equal(panel('venmo_info',{status:'awaiting_customer'})['external-approval-panel'].hidden,true);
});
test('approval still needs the owner badge and PIN on the server',()=>{
 assert.match(source,/db\.rpc\('pos_owner_confirm_external_payment',\{\s*p_checkout:checkoutId,p_owner_badge:badge,p_owner_pin:pin/);
 const html=fs.readFileSync('pos/register.html','utf8');
 assert.ok(html.includes('id="external-pay-to-handle"'));
 assert.ok(html.includes('id="copy-apple-cash"'));
});
