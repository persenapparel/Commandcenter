// Source assertions only; runtime SQL fixture is separate.
const fs=require('node:fs'),path=require('node:path');
function checkRecovery(sql){
 const checks=[];const check=(n,b)=>{if(!b)throw Error(n);checks.push(n)};
 const body=n=>{const a=sql.indexOf("create function public."+n+"("),b=sql.indexOf("end $$;",a);if(a<0||b<0)throw Error(n);return sql.slice(a,b+7)};
 const prep=body("pos_showroom_prepare_inquiry"),commit=body("pos_showroom_commit_inquiry"),status=body("pos_showroom_inquiry_recovery_status"),resolve=body("pos_showroom_resolve_inquiry");
 for(const [n,b] of Object.entries({prep,commit,status,resolve}))check(n+" staff scope",b.includes("pos_internal.showroom_staff_scope("));
 for(const x of ["primary key(register_id,request_id)","on pos_internal.showroom_inquiry_recovery(register_id) where state in ('prepared','saved')","inquiry_id uuid unique","enable row level security","revoke all on pos_internal.showroom_inquiry_recovery from public,anon,authenticated,service_role","revoke execute on function public.pos_showroom_submit_inquiry"])check("schema "+x,sql.includes(x));
 for(const x of ["v_row.owner_id is distinct from v_owner","v_row.staff_id is distinct from v_staff","v_row.event_id is distinct from p_event","v_row.state not in ('prepared','saved')","Unresolved inquiry requires recovery","returning * into v_row"])check("prepare "+x,prep.includes(x));
 for(const x of ["v_row.staff_id is distinct from v_staff","v_row.event_id is distinct from p_event","v_row.state not in ('prepared','saved')","v_result:=public.pos_showroom_submit_inquiry(","v_row.inquiry_id is distinct from v_id","set state='saved',inquiry_id=v_id"])check("commit "+x,commit.includes(x));
 check("save before state transition",commit.indexOf("v_result:=public.pos_showroom_submit_inquiry(")<commit.indexOf("set state='saved'"));
 for(const x of ["state in ('prepared','saved') for update","auth.uid()=v_owner","public.is_persen_admin()","staff_role='owner'","'state','owner_recovery_required'","'request_id',v_row.request_id","'can_cancel',v_is_owner and v_row.state='prepared'"])check("status "+x,status.includes(x));
 check("no PII in recovery status",!/\b(payload|email|phone|name)\b/.test(status));
 for(const x of ["p_action not in ('acknowledge','cancel')","v_row.staff_id is distinct from v_staff and not v_is_owner","p_action='cancel' and not v_is_owner","if v_row.state=v_target","p_action='acknowledge' and v_row.state<>'saved'","p_action='cancel' and v_row.state<>'prepared'","set state=v_target,resolved_at=clock_timestamp()"])check("resolve "+x,resolve.includes(x));
 check("no physical or payment writes",!/\b(?:insert into|update|delete from)\s+public\.(?:stock_items|pos_sales|pos_checkouts|pos_payments|pos_print_jobs)/i.test(sql));
 check("only four authenticated grants",(sql.match(/grant execute on function public\./g)||[]).length===4&&(sql.match(/to authenticated;/g)||[]).length===4);
 check("all functions pin search path",(sql.match(/set search_path=''/g)||[]).length===4);
 return checks;
}
const checks=checkRecovery(fs.readFileSync(path.join(__dirname,'../sql/showroom_inquiry_recovery_20261204_REVIEW_ONLY.sql'),'utf8'));
for(const check of checks)console.log('PASS '+check);
console.log(checks.length+' static assertions passed');
