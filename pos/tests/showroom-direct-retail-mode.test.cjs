'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const r=fs.readFileSync('pos/register.js','utf8'),s=fs.readFileSync('pos/swivel-mode.js','utf8');
const cut=(src,a,b)=>{const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i);return src.slice(i,j)};
test('direct retail mode and checkout deny closed, locked or wrong-mode actions',()=>{
 let closed=false,authorized=true;
 const body={dataset:{employeeMode:'sales'},classList:{contains:()=>closed}};
 const source=cut(r,'function authorizedEmployeeMode(','function addVariant(')+cut(r,'function secureHandoffRequest(){','function lockSecureHandoffCheckout(');
 const cart=[{stock_id:'mock',name:'Fixture',qty:1,unit_cents:4500,service:'Apparel',taxable:false}];
 const h=new Function('document','window','db','user','register','busy','checkout','pendingCash','cart','C','EV','by','let employeeMode="sales";'+source+';return {authorizedEmployeeMode,secureHandoffRequest,mode:m=>employeeMode=m}')({body},{PersenPOSSwivel:{canUseRegister:()=>authorized}}, {},{}, {id:'mock-register'},false,null,null,cart,{discountBps:()=>0},{serviceName:x=>x},()=>({value:''}));
 assert.equal(h.authorizedEmployeeMode('sales'),true);assert.equal(h.secureHandoffRequest().items[0].unit_cents,4500);
 for(const [flag,local,open,auth] of [['sales','sales',false,true],['sales','sales',true,false],['sales','inventory',true,true],['inventory','inventory',true,true],['','sales',true,true],['showroom','sales',true,true]]){
  body.dataset.employeeMode=flag;h.mode(local);closed=!open;authorized=auth;
  assert.equal(h.authorizedEmployeeMode('sales'),false);assert.throws(()=>h.secureHandoffRequest());
 }
 body.dataset.employeeMode='inventory';h.mode('inventory');closed=false;authorized=true;assert.equal(h.authorizedEmployeeMode('inventory'),true);
 assert.match(r,/function scanSku\(input\)\{[\s\S]*?!authorizedEmployeeMode\('sales'\)/);
 assert.match(r,/function checkInventorySku\(input\)\{[\s\S]*?!authorizedEmployeeMode\('inventory'\)&&!authorizedEmployeeMode\('sales'\)/);
 for(const handler of ['qty.onchange','price.onchange','service.onchange','remove.onclick'])assert.ok(r.includes(handler+"=()=>{if(!authorizedEmployeeMode('sales')"));
 // The canonical module owns stale exits and restores the menu through onView.
 const nav=fs.readFileSync('pos/showroom-navigation.js','utf8');
 assert.ok(nav.includes('if(current===entry)close()'));
 assert.ok(s.includes('globalThis.PersenPOSShowroomNavigation.create('));
 assert.ok(s.includes("home.querySelector('#employee-home-menu').hidden=!!kind"));
 assert.ok(s.includes("function renderIdleLock(reason='idle'){\n  showroom?.close"));
});
