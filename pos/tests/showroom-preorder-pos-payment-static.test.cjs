// Static source checks, not a PostgreSQL execution test.
const fs=require('node:fs');const path=require('node:path');
function checkPayment(sql){
 const checks=[];
 function check(name,ok){if(!ok)throw Error(name);checks.push(name)}
 function body(name){const start=sql.indexOf("create function "+name+"(");if(start<0)throw Error(name);const end=sql.indexOf("end $$;",start);if(end<0)throw Error(name+" terminator");return sql.slice(start,end+7)}
 const items=body("pos_internal.showroom_pos_checkout_items"),bind=body("pos_internal.showroom_bind_pos_checkout"),payment=body("pos_internal.showroom_finalize_pos_payment");
 for(const fragment of ["v_batch.state<>'held'","v_batch.expires_at<=clock_timestamp()","'stock_id',null","'unit_cents',4500","r.released_at is null","r.qty=(j->>'qty')::integer","v_count<>jsonb_array_length(v_batch.items)","'unit_cents',v_batch.shipping_cents"])check("items: "+fragment,items.includes(fragment));
 for(const fragment of ["pos_internal.showroom_staff_scope(","v_c.status<>'awaiting_customer'","exists(select 1 from public.pos_sales where checkout_id=p_checkout)","pos_internal.showroom_pos_checkout_items(p_request)","v_c.items is distinct from v_items","v_c.total_cents is distinct from v_batch.total_cents","v_c.subtotal_cents is distinct from v_batch.total_cents","v_c.discount_cents<>0","v_c.tax_cents<>0","v_c.tax_milli<>0","on conflict(checkout_id) do nothing","v_existing.request_id is distinct from p_request","v_existing.shift_id is distinct from p_shift_id"])check("binding: "+fragment,bind.includes(fragment));
 for(const fragment of ["v_c.status<>'completed'","from public.pos_sales where checkout_id=p_checkout and owner_id=v_binding.owner_id for update","v_sale.created_at<v_binding.bound_at","v_sale.snapshot->'items' is distinct from v_binding.items","v_sale.total_cents is distinct from v_batch.total_cents","v_sale.tendered_cents::bigint-v_sale.change_cents is distinct from v_batch.total_cents::bigint","v_batch.state='paid'","v_batch.pos_sale_id is distinct from v_sale.id","v_batch.expires_at<=clock_timestamp()","h.shift_id=v_binding.shift_id and h.phase='cashier'","v_sale.payment_method='cash' and v_c.payment_preference='cash'","v_sale.payment_method='venmo' and v_c.payment_preference='venmo_info'","v_sale.change_cents=0","public.pos_external_payment_approvals a","a.sale_id=v_sale.id","a.approved_by=v_binding.owner_id","a.method='venmo'","a.total_cents=v_batch.total_cents","pos_internal.showroom_require_full_payment(","set state='paid',paid_at=clock_timestamp(),paid_method=v_sale.payment_method,pos_sale_id=v_sale.id"])check("proof: "+fragment,payment.includes(fragment));
 check("binding unique per request",sql.includes("request_id uuid not null unique"));
 check("binding RLS",sql.includes("alter table pos_internal.showroom_pos_payment_bindings enable row level security"));
 check("no binding table grants",sql.includes("revoke all on pos_internal.showroom_pos_payment_bindings from public,anon,authenticated,service_role"));
 check("no function grants",!/grant execute on function/i.test(sql));
 check("no direct writes to existing retail or payment tables",!/\b(?:insert into|update|delete from)\s+public\.(?:stock_items|pos_checkouts|pos_sales|pos_external_payment_approvals|pos_print_jobs)\b/i.test(sql));
 check("three complete functions",(sql.match(/\$\$/g)||[]).length===6&&(sql.match(/set search_path=''/g)||[]).length===3);
 return checks;
}
const checks=checkPayment(fs.readFileSync(path.join(__dirname,'../sql/showroom_preorder_pos_payment_20261204_REVIEW_ONLY.sql'),'utf8'));
for(const check of checks)console.log('PASS '+check);
console.log(checks.length+' static assertions passed');
