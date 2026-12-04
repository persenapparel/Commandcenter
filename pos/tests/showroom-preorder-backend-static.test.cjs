// Static regression checks for the reviewed SQL, not a PostgreSQL execution test.
const fs=require('node:fs');
const path=require('node:path');
function checkSql(sql){
 const checks=[];
 function check(name,condition){if(!condition)throw Error(name);checks.push(name)}
 function body(name){const start=sql.indexOf("create function "+name+"(");if(start<0)throw Error("Missing "+name);const end=sql.indexOf("end $$;",start);if(end<0)throw Error("Missing terminator "+name);return sql.slice(start,end+7)}
 const status=body("public.pos_showroom_preorder_status"), inquiry=body("public.pos_showroom_submit_inquiry"), auth=body("pos_internal.showroom_staff_scope"), reserve=body("pos_internal.showroom_reserve_incoming"), owner=body("public.pos_showroom_owner_inquiries");
 check("paid checkout is hard-disabled",status.includes("'paid_enabled',false")&&status.includes("'verified_variants',jsonb_build_array()"));
 check("status checks employee scope",status.includes("pos_internal.showroom_staff_scope("));
 check("inquiry checks employee scope",inquiry.includes("pos_internal.showroom_staff_scope("));
 check("owner inbox checks scope",owner.includes("pos_internal.showroom_staff_scope(")&&owner.includes("auth.uid() is distinct from v_owner")&&owner.includes("staff_role='owner'")&&owner.includes("public.is_persen_admin()"));
 for(const fragment of ["s.auth_user_id=v_uid","c.auth_user_id=v_uid","s.revoked_at is null","s.expires_at>now()","c.enabled","c.credential_version=s.credential_version","s.secret_digest=extensions.digest","g.staff_id=v_staff.id and g.active","g.owner_id=v_reg.owner_id","id=p_register and active","e.status='open'"])check("staff scope: "+fragment,auth.includes(fragment));
 check("fixed integer cents",inquiry.includes("v_subtotal:=4500*v_units")&&inquiry.includes("'unit_cents',4500"));
 check("shipping threshold",inquiry.includes("p_fulfillment='shipping' and v_subtotal<10000 then 895 else 0"));
 check("reject client-supplied fields",inquiry.includes("not in ('family','color','size','qty')"));
 check("canceled long sleeves excluded",inquiry.includes("v_family not in ('hoodie','crewneck')"));
 check("planning totals never seed allocation",!/\binsert into pos_internal\.showroom_incoming_allocations\b/i.test(sql)&&status.includes("'hoodie',38,'crewneck',50"));
 check("inquiry is explicitly unpaid and unreserved",inquiry.includes("'paid',false")&&inquiry.includes("'reserved',false"));
 check("inquiry retry conflict",inquiry.includes("on conflict(register_id,staff_id,request_id) do nothing")&&inquiry.includes("v_old is distinct from v_payload"));
 check("reservation capacity lock",reserve.includes("where id=p_allocation for update")&&reserve.includes("reserved_quantity<=verified_quantity-p_qty"));
 check("reservation retry checked before capacity update",reserve.indexOf("v_existing.qty<>p_qty")<reserve.indexOf("set reserved_quantity=reserved_quantity+p_qty")&&reserve.includes("return v_existing.id"));
 check("both reservation channels use same ledger",reserve.includes("p_channel not in ('online','pos')")&&reserve.includes("pos_internal.showroom_incoming_allocations"));
 check("reservation capacity constrained",sql.includes("reserved_quantity>=0 and reserved_quantity<=verified_quantity"));
 check("no physical-stock writes",!/\b(?:insert into|update|delete from)\s+public\.stock_items\b/i.test(sql));
 check("no checkout, sale, payment writes",!/\b(?:insert into|update|delete from)\s+public\.pos_(?:checkouts|sales|payments|print_jobs)\b/i.test(sql));
 for(const t of ["showroom_preorder_inquiries","showroom_incoming_allocations","showroom_incoming_reservations"]){
  check(t+" RLS",sql.includes("alter table pos_internal."+t+" enable row level security"));
  check(t+" private grants",sql.includes("revoke all on pos_internal."+t+" from public,anon,authenticated,service_role"));
 }
 check("no internal function grants",!/grant execute on function pos_internal\./i.test(sql));
 check("exactly three authenticated entry points",(sql.match(/grant execute on function public\.pos_showroom_/g)||[]).length===3);
 check("no anonymous execute grants",!/grant execute[\s\S]{0,200}?\bto\s+(anon|public)\b/i.test(sql));
 check("all five functions pin search path",(sql.match(/set search_path=''/g)||[]).length===5);
 check("five dollar quote pairs",(sql.match(/\$\$/g)||[]).length===10);
 return checks;
}
const checks=checkSql(fs.readFileSync(path.join(__dirname,'../sql/showroom_preorder_backend_20261204_REVIEW_ONLY.sql'),'utf8'));
for(const check of checks) console.log('PASS '+check);
console.log(checks.length+' static assertions passed');
