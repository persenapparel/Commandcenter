'use strict';
const assert=require('node:assert/strict');
const {deliverPaidPreorders}=require('../showroom-paid-delivery-worker.cjs');
function stableJson(value) {
 if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number")return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(stableJson).join(",")+"]";
 if(typeof value==="object"&&Object.getPrototypeOf(value)===Object.prototype)return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stableJson(value[k])).join(",")+"}";
 throw new Error("Invalid JSON");
}
function fixture(){
 const id=n=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
 const p={schema_version:1,channel:"pos",request_id:id(1),sale_id:id(2),checkout_id:id(3),total_cents:4500,paid_cents:4500,method:"cash",customer:{name:"Fixture"}};
 let pending=true,persisted=null,imports=0,acks=0;const controls={};
 const source={async query(q,a){
  if(q.includes("pending_paid_orders"))return {rows:pending?[{request_id:p.request_id,sale_id:p.sale_id,payload:p}]:[]};
  if(!q.includes("ack_paid_order"))throw Error("Unexpected source query");
  if(controls.ackFail)throw Error("simulated ack failure");
  if(!persisted||a[2]!==persisted.order_id||stableJson(JSON.parse(a[3]))!==stableJson(persisted.payload))throw Error("bad ack");
  acks++;pending=false;
  if(controls.ackLost)throw Error("lost committed acknowledgment");
  return {rows:[{order_id:persisted.order_id}]};
 }};
 const destination={async query(q,a){
  if(q.includes("import_incoming_preorder")){
   if(controls.importFail)throw Error("import failure");
   if(!persisted){imports++;persisted={order_id:id(4),request_id:a[1],sale_id:a[2],payload:JSON.parse(a[3])};}
   if(controls.importLost)throw Error("lost committed import response");
   return {rows:[{order_id:persisted.order_id}]};
  }
  if(!q.includes("read_imported"))throw Error("Unexpected destination query");
  if(controls.readFail)throw Error("read failure");
  return {rows:persisted?[controls.badRead?{...persisted,payload:{...persisted.payload,paid_cents:1}}:persisted]:[]};
 }};
 return {args:{source,destination,sourceId:id(5)},p,controls,counts:()=>({pending,imports,acks})};
}
async function cases(assert){
 let count=0;const check=(v,m)=>{assert(v,m);count++};
 let f=fixture();let a=await deliverPaidPreorders(f.args);
 check(a.delivered===1,"successful delivery");check(f.counts().imports===1,"one destination");check(f.counts().acks===1,"one ack");
 a=await deliverPaidPreorders(f.args);check(a.delivered===0&&f.counts().imports===1,"repeated poll no duplicate");
 f=fixture();f.controls.importLost=true;a=await deliverPaidPreorders(f.args);check(a.stages.import===1&&f.counts().pending,"lost import response remains pending");
 f.controls.importLost=false;a=await deliverPaidPreorders(f.args);check(a.delivered===1&&f.counts().imports===1,"retry after import loss reuses destination");
 f=fixture();f.controls.readFail=true;a=await deliverPaidPreorders(f.args);check(a.stages.readback===1&&f.counts().acks===0,"no ack without readback");
 f.controls.readFail=false;a=await deliverPaidPreorders(f.args);check(a.delivered===1&&f.counts().imports===1,"readback retry");
 f=fixture();f.controls.badRead=true;a=await deliverPaidPreorders(f.args);check(a.stages.readback===1&&f.counts().acks===0,"changed payload not acknowledged");
 f=fixture();f.controls.ackFail=true;a=await deliverPaidPreorders(f.args);check(a.stages.ack===1&&f.counts().pending,"ack failure remains pending");
 f.controls.ackFail=false;a=await deliverPaidPreorders(f.args);check(a.delivered===1&&f.counts().imports===1,"ack retry no duplicate destination");
 f=fixture();f.controls.ackLost=true;a=await deliverPaidPreorders(f.args);check(a.stages.ack===1&&!f.counts().pending,"committed ack lost");
 a=await deliverPaidPreorders(f.args);check(a.delivered===0&&f.counts().imports===1&&f.counts().acks===1,"lost ack poll safe");
 f=fixture();f.p.paid_cents=1;a=await deliverPaidPreorders(f.args);check(a.stages.source===1&&f.counts().imports===0,"partial payment rejected");
 f=fixture();f.p.method="deposit";a=await deliverPaidPreorders(f.args);check(a.stages.source===1&&f.counts().imports===0,"unsupported tender rejected");
 f=fixture();f.controls.importFail=true;a=await deliverPaidPreorders(f.args);check(a.stages.import===1&&f.counts().acks===0,"failed import not acknowledged");
 f=fixture();let rejected=false;try{await deliverPaidPreorders({...f.args,sourceId:"unknown"})}catch{rejected=true}check(rejected,"unknown source configuration rejected");
 f=fixture();f.p.schema_version=2;a=await deliverPaidPreorders(f.args);check(a.stages.source===1,"unsupported schema rejected");
 return count;
}
cases(assert.ok).then(n=>console.log(n+' delivery assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
