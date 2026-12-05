'use strict';
// REVIEW ONLY. Trusted server worker; pass dedicated autocommit PostgreSQL pools.
// No browser endpoint, payment action, stock mutation, or credential handling.
function stableJson(value) {
 if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number")return JSON.stringify(value);
 if(Array.isArray(value))return "["+value.map(stableJson).join(",")+"]";
 if(typeof value==="object"&&Object.getPrototypeOf(value)===Object.prototype)return "{"+Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stableJson(value[k])).join(",")+"}";
 throw new Error("Invalid JSON");
}
async function deliverPaidPreorders({source,destination,sourceId,limit=25}) {
 const validId=v=>typeof v==="string"&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
 if(!validId(sourceId)||!Number.isInteger(limit)||limit<1||limit>100)throw new Error("Invalid delivery configuration");
 const {rows}=await source.query("select * from pos_internal.showroom_pending_paid_orders($1)",[limit]);
 if(!Array.isArray(rows)||rows.length>limit)throw new Error("Invalid source result");
 const result={delivered:0,failed:0,stages:{source:0,import:0,readback:0,ack:0}};
 for(const row of rows){
  let stage="source";
  try{
   const {request_id:request,sale_id:sale,payload}=row;
   if(!validId(request)||!validId(sale)||!payload||payload.request_id!==request||payload.sale_id!==sale||
      payload.channel!=="pos"||payload.schema_version!==1||!["cash","venmo"].includes(payload.method)||
      !Number.isSafeInteger(payload.total_cents)||payload.total_cents<=0||payload.paid_cents!==payload.total_cents)throw new Error("Invalid source evidence");
   const canonical=stableJson(payload);
   stage="import";
   // Each call MUST use an autocommit pool, never an open destination transaction.
   const imported=await destination.query("select holiday_shop.import_incoming_preorder($1,$2,$3,$4::jsonb) as order_id",[sourceId,request,sale,canonical]);
   const orderId=imported.rows?.length===1?imported.rows[0].order_id:null;
   if(!validId(orderId))throw new Error("Invalid destination result");
   stage="readback";
   const read=await destination.query("select * from holiday_shop.read_imported_incoming_preorder($1,$2)",[sourceId,request]);
   const confirmed=read.rows?.length===1?read.rows[0]:null;
   if(!confirmed||confirmed.order_id!==orderId||confirmed.request_id!==request||confirmed.sale_id!==sale||
      stableJson(confirmed.payload)!==canonical)throw new Error("Destination readback mismatch");
   stage="ack";
   const ack=await source.query("select pos_internal.showroom_ack_paid_order($1,$2,$3,$4::jsonb) as order_id",[request,sale,orderId,stableJson(confirmed.payload)]);
   if(ack.rows?.length!==1||ack.rows[0].order_id!==orderId)throw new Error("Source acknowledgment mismatch");
   result.delivered++;
  }catch(_error){
   // No raw errors, contact information, credential, payment reference or payload in output.
   // Keep source pending unless the acknowledgment actually committed; next run reconciles.
   result.failed++;result.stages[stage]++;
  }
 }
 return result;
}
module.exports={deliverPaidPreorders};
