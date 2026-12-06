'use strict';
const assert=require('node:assert/strict');
const {estimateText,escposEstimate,createEstimateProcessor}=require('../epson-station/estimate-print.cjs');
const sample={"document_type":"Estimate","invoice_number":"EST-POS-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA","created_at":"2026-12-04T17:00:00Z","customer_name":"Test Customer","customer_phone":"555-010-1234","customer_email":"test@example.invalid","items":[{"name":"Custom hoodie","description":"Printed","size":"L","design":"Front logo","qty":2,"unit_cents":4500,"line_cents":9000}],"subtotal_cents":9000,"shipping_cents":895,"total_cents":9895};
(async()=>{
 const s=estimateText(sample),bytes=escposEstimate(sample);
 assert.match(s,/ESTIMATE - NOT PAID/);assert.match(s,/\$98\.95/);assert.match(s,/2 x \$45\.00 = \$90\.00/);assert.match(s,/Front logo/);
 assert.ok(s.includes('https://persenapparel.com/track-estimate'));assert.ok(bytes.includes(Buffer.from('https://persenapparel.com/track-estimate','ascii')));assert.ok(bytes.includes(Buffer.from([0x1d,0x28,0x6b,3,0,49,81,48])));
 assert.ok(s.split('\n').every(l=>l.length<=42));assert.ok(!/[\x1b\x1d]/.test(s));assert.ok(!bytes.includes(Buffer.from([0x1b,0x70])));assert.ok(!bytes.includes(Buffer.from([0x1d,0x28,0x45])));
 assert.throws(()=>estimateText({...sample,total_cents:1}));assert.throws(()=>estimateText({...sample,document_type:'Invoice'}));assert.throws(()=>estimateText({...sample,customer_name:'x\x1bp'}));assert.throws(()=>estimateText({...sample,items:[{...sample.items[0],line_cents:1}]}));
 const calls=[],writes=[];let claim={id:'00000000-0000-4000-8000-000000000001',payload:sample};
 const worker=createEstimateProcessor({rpc:async(n,a)=>{calls.push([n,a]);if(n==='pos_claim_estimate_print_job'){const x=claim;claim=null;return x}return true},raw:async b=>writes.push(b),encode:escposEstimate});
 assert.equal((await worker()).spooled,true);assert.equal(writes.length,1);assert.equal(calls[1][0],'pos_finish_estimate_print_job');assert.equal(calls[1][1].p_submitted,true);
 assert.equal(await worker(),null);assert.equal(writes.length,1);assert.ok(calls.every(([n])=>!n.includes('drawer')&&!n.includes('sale')));
 const fail=createEstimateProcessor({rpc:async(n,a)=>n==='pos_claim_estimate_print_job'?{id:'00000000-0000-4000-8000-000000000002',payload:sample}:(assert.equal(a.p_submitted,false),true),raw:async()=>{throw Error('mock spooler error')},encode:escposEstimate});
 assert.equal((await fail()).spooled,false);console.log('Estimate Epson mock tests passed; no hardware or database access');
})().catch(e=>{console.error(e);process.exitCode=1});
