// Static source assertions; does not execute PostgreSQL.
const fs=require('node:fs');const path=require('node:path');
function checkBatch(sql){
 const checks=[];
 function check(name,ok){if(!ok)throw Error(name);checks.push(name)}
 function body(name){const start=sql.indexOf("create function "+name+"(");if(start<0)throw Error(name);const end=sql.indexOf("end $$;",start);if(end<0)throw Error(name+" terminator");return sql.slice(start,end+7)}
 const owner=body("public.pos_showroom_owner_verify_allocation"),batch=body("pos_internal.showroom_reserve_batch"),payment=body("pos_internal.showroom_require_full_payment"),release=body("pos_internal.showroom_release_batch");
 for(const fragment of ["pos_internal.showroom_staff_scope(","auth.uid() is distinct from v_owner","public.is_persen_admin()","staff_role='owner'","p_family not in ('hoodie','crewneck')","p_variant is null","p_quantity<1","length(p_evidence) not between 1 and 200","then 38 else 50","update pos_internal.showroom_shipment_guard","v_other+p_quantity>v_limit","p_quantity<v_old.reserved_quantity","Canonical variant identity cannot change"])check("owner: "+fragment,owner.includes(fragment));
 check("canonical IDs unique",sql.includes("canonical_variant_id uuid unique"));
 check("normalized variant uniqueness",sql.includes("on pos_internal.showroom_incoming_allocations(family,lower(btrim(color)),lower(btrim(size)))"));
 for(const fragment of ["p_channel not in ('online','pos')","p_fulfillment not in ('pickup','shipping')","jsonb_typeof(p_lines) is distinct from 'array'","k.key not in ('variant_id','qty')","sum((j->>'qty')::integer)","v_units not between 1 and 88","v_subtotal:=4500*v_units","v_subtotal<10000 then 895 else 0","on conflict(channel,request_id) do nothing","v_old.items is distinct from v_items","v_old.fulfillment is distinct from p_fulfillment","order by a.id nulls last","No verified incoming allocation","pos_internal.showroom_reserve_incoming(","'paid',false"])check("batch: "+fragment,batch.includes(fragment));
 for(const fragment of ["where channel=p_channel and request_id=p_request and state='held' and expires_at>clock_timestamp() for update","p_method not in ('cash','venmo')","p_verified_cents is distinct from v_total","Full verified payment required; deposits not accepted"])check("payment: "+fragment,payment.includes(fragment));
 for(const t of ["showroom_shipment_guard","showroom_preorder_batches"]){check(t+" RLS",sql.includes("alter table pos_internal."+t+" enable row level security"));check(t+" revoke",sql.includes("revoke all on pos_internal."+t+" from public,anon,authenticated,service_role"))}
 check("internal methods not granted",!/grant execute on function pos_internal\./i.test(sql));
 check("only owner verification RPC granted",(sql.match(/grant execute on function public\./g)||[]).length===1&&sql.includes("grant execute on function public.pos_showroom_owner_verify_allocation"));
 check("no physical inventory or payment writes",!/\b(?:insert into|update|delete from)\s+public\.(?:stock_items|pos_checkouts|pos_sales|pos_payments|pos_print_jobs)\b/i.test(sql));
 check("four complete function bodies",(sql.match(/\$\$/g)||[]).length===8&&(sql.match(/set search_path=''/g)||[]).length===4);
 check("paid state linked to unique existing sale",sql.includes("pos_sale_id uuid unique references public.pos_sales(id)")&&sql.includes("state='paid' and channel='pos'"));
 check("paid requires method and evidence",sql.includes("paid_at is not null and paid_method is not null and pos_sale_id is not null"));
 check("paid reservation release blocked",release.includes("v_batch.state='paid' then raise exception 'Paid preorder cannot be released'"));
 check("bounded hold duration",sql.includes("clock_timestamp()+interval '15 minutes'"));
 check("terminal retries rejected",batch.includes("v_old.state<>'held' or v_old.expires_at<=clock_timestamp()"));
 for(const fragment of ["p_reason not in ('expired','cancelled')","where channel=p_channel and request_id=p_request for update","if v_batch.state=p_reason then return true","v_batch.expires_at>v_now","released_at is null","order by allocation_id for update","reserved_quantity=reserved_quantity-v_line.qty","reserved_quantity>=v_line.qty","set released_at=v_now where id=v_line.id","set state=p_reason,released_at=v_now"])check("release: "+fragment,release.includes(fragment));
 return checks;
}
const checks=checkBatch(fs.readFileSync(path.join(__dirname,'../sql/showroom_preorder_batch_20261204_REVIEW_ONLY.sql'),'utf8'));
for(const check of checks)console.log('PASS '+check);
console.log(checks.length+' static assertions passed');
