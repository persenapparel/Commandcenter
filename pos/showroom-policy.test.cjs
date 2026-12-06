'use strict';
const assert=require('node:assert/strict');
const p=require('./showroom-policy.js');
function checkPolicy(p,assert){
 let count=0;const eq=(a,b)=>{assert(a===b,`${a} !== ${b}`);count++;};const rejects=(fn)=>{let caught=false;try{fn()}catch(e){caught=true;}assert(caught,'Expected rejection');count++;};
 const stock=[{id:'hood-red-M',family:'hoodie',color:'Red',size:'M',remaining:3,verified:true},{id:'crew-green-L',family:'crewneck',color:'Green',size:'L',remaining:2,verified:true},{id:'long',family:'longsleeve',color:'Tan',size:'L',remaining:20,verified:true},{id:'unknown',family:'hoodie',color:'Red',size:'S',remaining:5,verified:false}];
 const h=(qty)=>({variant_id:'hood-red-M',qty});
 eq(p.shippingFor(9999,'shipping'),895);eq(p.shippingFor(10000,'shipping'),0);eq(p.shippingFor(0,'shipping'),0);eq(p.shippingFor(4500,'pickup'),0);
 eq(p.preorderPreview([h(1)],stock,'shipping').total_cents,5395);
 eq(p.preorderPreview([h(2)],stock,'shipping').total_cents,9895);
 eq(p.preorderPreview([h(2),h(1)],stock,'shipping').total_cents,13500);
 eq(p.preorderPreview([h(1)],stock,'pickup').total_cents,4500);
 eq(p.preorderPreview([{...h(1),unit_cents:1}],stock,'pickup').total_cents,4500);
 eq(p.preorderPreview([h(1),h(1)],stock,'shipping').items.length,1);
 rejects(()=>p.preorderPreview([h(2),h(2)],stock,'shipping'));
 rejects(()=>p.preorderPreview([{variant_id:'long',qty:1}],stock,'shipping'));
 rejects(()=>p.preorderPreview([{variant_id:'unknown',qty:1}],stock,'shipping'));
 rejects(()=>p.preorderPreview([h(1.5)],stock,'shipping'));
 rejects(()=>p.preorderPreview([h(0)],stock,'shipping'));
 rejects(()=>p.preorderPreview([h(1)],stock,'delivery'));
 rejects(()=>p.preorderPreview([h(1)],[],'pickup'));
 const e=p.estimatePreview([{name:'Custom tees',qty:20,unit_cents:1500}],895);
 eq(e.total_cents,30895);eq(e.paid,false);eq(e.kind,'estimate_preview');eq(e.label,'ESTIMATE — NOT PAID');
 rejects(()=>p.estimatePreview([{name:'',qty:1,unit_cents:1}]));
 rejects(()=>p.estimatePreview([{name:'Custom tees',qty:1,unit_cents:-1}]));
 rejects(()=>p.estimatePreview([{name:'Custom tees',qty:1,unit_cents:1}],-1));
 return count;
}
console.log('Showroom policy: '+checkPolicy(p,assert.ok)+' checks passed');
