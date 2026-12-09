'use strict';
// Follow-up reminders for the Command Center. Pure date logic over the
// business_tasks and business_invoices rows admin.js already loads.
// Dates are compared as local calendar days (YYYY-MM-DD), never UTC.
(function(root){
 const DAY=86400000;
 function localDay(date=new Date()){
  const d=new Date(date);
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
 }
 function addDays(day,n){
  const [y,m,d]=String(day).split('-').map(Number);
  return localDay(new Date(y,m-1,d+n));
 }
 function daysBetween(a,b){
  const [ay,am,ad]=String(a).split('-').map(Number),[by,bm,bd]=String(b).split('-').map(Number);
  return Math.round((new Date(by,bm-1,bd)-new Date(ay,am-1,ad))/DAY);
 }
 const validDay=v=>/^\d{4}-\d{2}-\d{2}$/.test(String(v||''));
 // Bucket an open task: overdue, today, week (next 7 days), later, none.
 function bucket(task,today=localDay()){
  if(!validDay(task?.due_date))return 'none';
  const diff=daysBetween(today,task.due_date);
  if(diff<0)return 'overdue';
  if(diff===0)return 'today';
  if(diff<=7)return 'week';
  return 'later';
 }
 const PRIORITY={Urgent:0,High:1,Normal:2};
 function groups(tasks,today=localDay()){
  const g={overdue:[],today:[],week:[],later:[],none:[],done:[]};
  for(const t of tasks||[]){if(t?.status==='Done')g.done.push(t);else g[bucket(t,today)].push(t)}
  const byDue=(a,b)=>String(a.due_date||'9999').localeCompare(String(b.due_date||'9999'))||(PRIORITY[a.priority]??2)-(PRIORITY[b.priority]??2)||String(a.title||'').localeCompare(String(b.title||''));
  for(const k of Object.keys(g))g[k].sort(byDue);
  return g;
 }
 function dueLabel(task,today=localDay()){
  const b=bucket(task,today);
  if(b==='none')return 'No due date';
  const diff=daysBetween(today,task.due_date);
  if(b==='overdue')return diff===-1?'1 day overdue':(-diff)+' days overdue';
  if(b==='today')return 'Due today';
  if(diff===1)return 'Due tomorrow';
  return 'Due in '+diff+' days';
 }
 // Estimates that were sent a while ago, never became an invoice, and have
 // no open follow-up for that customer yet.
 function suggestions(invoices,tasks,{today=localDay(),afterDays=3}={}){
  const open=new Set((tasks||[]).filter(t=>t?.status!=='Done').map(t=>String(t.customer_name||'').trim().toLowerCase()).filter(Boolean));
  const converted=new Set((invoices||[]).map(i=>i?.source_estimate_id).filter(Boolean));
  const out=[];
  for(const e of invoices||[]){
   if(e?.document_type!=='Estimate'||e.status!=='Sent'||converted.has(e.id))continue;
   const name=String(e.customer_name||'').trim();
   if(!name||open.has(name.toLowerCase()))continue;
   const sentDay=localDay(e.updated_at||e.created_at||Date.now());
   const age=daysBetween(sentDay,today);
   if(age<afterDays)continue;
   out.push({id:e.id,customer_name:name,invoice_number:String(e.invoice_number||''),age,total:e.total??e.total_amount??null,
    title:'Follow up on estimate'+(e.invoice_number?' '+e.invoice_number:'')+' for '+name});
  }
  return out.sort((a,b)=>b.age-a.age);
 }
 const api=Object.freeze({localDay,addDays,daysBetween,bucket,groups,dueLabel,suggestions});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.PersenFollowups=api;
})(typeof window!=='undefined'?window:null);
