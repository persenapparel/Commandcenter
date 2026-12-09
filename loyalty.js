'use strict';
// Persen Rewards: spending tiers that reset every 9 months, for customers who
// sign up. Earned and used on invoices only (custom and other invoiced work),
// not on POS event sales or online drop orders. Pure math, no network.
//
// To change the program, edit CONFIG only:
//  - seasonStart: the first day of the first season (YYYY-MM-DD). Seasons then
//    run seasonMonths long, back to back (Sep 1 → Jun 1 → Mar 1 → …).
//  - tiers: lowest first. "min" is dollars paid on invoices in the current season.
(function(root){
 const CONFIG=Object.freeze({
  seasonStart:'2026-09-01',
  seasonMonths:9,
  tiers:Object.freeze([
   Object.freeze({key:'insider',name:'Insider',min:75,perks:Object.freeze(['Early access to new drops'])}),
   Object.freeze({key:'silver',name:'Silver',min:150,perks:Object.freeze(['Early access to new drops','$10 off one invoice this season'])}),
   Object.freeze({key:'gold',name:'Gold',min:300,perks:Object.freeze(['Early access to new drops','15% off every invoice','One free item this season (beanie or tee)'])}),
  ]),
 });
 const pad=n=>String(n).padStart(2,'0');
 const dayString=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
 function parseDay(v){
  if(v instanceof Date)return new Date(v.getFullYear(),v.getMonth(),v.getDate());
  const s=String(v||'');
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if(m)return new Date(+m[1],+m[2]-1,+m[3]);
  const d=new Date(s);
  return Number.isFinite(d.getTime())?new Date(d.getFullYear(),d.getMonth(),d.getDate()):null;
 }
 function addMonths(d,n){return new Date(d.getFullYear(),d.getMonth()+n,d.getDate())}
 // The season containing `when` (local calendar days). end is exclusive.
 function season(when=new Date(),config=CONFIG){
  const at=parseDay(when)||parseDay(new Date());
  let start=parseDay(config.seasonStart);
  const step=config.seasonMonths;
  while(at<start)start=addMonths(start,-step);
  while(at>=addMonths(start,step))start=addMonths(start,step);
  const end=addMonths(start,step),last=new Date(end.getFullYear(),end.getMonth(),end.getDate()-1);
  const fmt=d=>d.toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  return {start:dayString(start),end:dayString(end),label:fmt(start)+' – '+fmt(last),resets:fmt(end)};
 }
 function inSeason(when,s){const d=parseDay(when);return !!d&&dayString(d)>=s.start&&dayString(d)<s.end}
 // spend in dollars → current tier (or null), next tier, and progress toward it.
 function status(spend,config=CONFIG){
  const dollars=Math.max(0,Math.round(Number(spend||0)*100)/100);
  let tier=null,next=config.tiers[0]||null;
  for(let i=0;i<config.tiers.length;i++){
   if(dollars>=config.tiers[i].min){tier=config.tiers[i];next=config.tiers[i+1]||null}
  }
  const floor=tier?tier.min:0;
  const toNext=next?Math.max(0,Math.round((next.min-dollars)*100)/100):0;
  const progress=next?Math.min(1,Math.max(0,(dollars-floor)/(next.min-floor))):1;
  return {spend:dollars,tier,next,toNext,progress,perks:tier?tier.perks:[]};
 }
 // Sum payments that fall in the season. rows: [{amount (dollars), date}]
 function seasonSpend(rows,s=season()){
  let total=0;
  for(const r of rows||[]){if(inSeason(r.date,s)){const n=Number(r.amount);if(Number.isFinite(n)&&n>0)total+=n}}
  return Math.round(total*100)/100;
 }
 const phoneKey=v=>{const d=String(v||'').replace(/\D/g,'');return d.length>=10?d.slice(-10):''};
 const emailKey=v=>String(v||'').trim().toLowerCase();
 // Sign-up is stored as the tag "rewards" on the customer record (customer_contacts.tags).
 const MEMBER_TAG='rewards';
 const tagList=t=>String(t||'').split(',').map(x=>x.trim()).filter(Boolean);
 const isMember=contact=>tagList(contact?.tags).some(t=>t.toLowerCase()===MEMBER_TAG);
 const withMembership=(tags,on)=>{const rest=tagList(tags).filter(t=>t.toLowerCase()!==MEMBER_TAG);return (on?rest.concat(MEMBER_TAG):rest).join(', ')};
 const money=n=>'$'+Number(n||0).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:2});
 const api=Object.freeze({CONFIG,MEMBER_TAG,isMember,withMembership,season,inSeason,status,seasonSpend,phoneKey,emailKey,money,dayString});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenLoyalty=api;
})(typeof window!=='undefined'?window:null);
