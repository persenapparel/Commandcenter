-- Read-only retail deployment preflight. One row per unmet requirement.
with required_tables(name) as (
  values ('pos_registers'), ('pos_checkouts'), ('pos_sales'), ('stock_items'),
         ('pos_print_jobs'), ('pos_receipt_delivery_jobs')
),
required_rpcs(signature, staff_execute) as (
  values
    ('pos_staff_start_shift(text,text,uuid)', true),
    ('pos_staff_resume_shift(uuid,text,text,uuid)', true),
    ('pos_staff_begin_checkout(uuid,text,uuid,jsonb,integer,integer,uuid)', true),
    ('pos_staff_complete_cash(uuid,text,uuid,integer,jsonb,jsonb,integer)', true),
    ('pos_staff_finish_order(uuid,text,uuid)', true),
    ('pos_handoff_issue_guest(uuid,uuid,text)', true),
    ('pos_handoff_resume(uuid,uuid,text,text)', true),
    ('pos_handoff_guest_view(uuid,text)', false),
    ('pos_handoff_guest_submit(uuid,text,jsonb)', false)
),
checks as (
  select name as object, case when c.oid is null then 'missing table'
    when not c.relrowsecurity then 'row-level security disabled' end as blocker
  from required_tables
  left join pg_class c on c.oid = to_regclass('public.' || name)
  union all
  select signature, case
    when f.oid is null then 'missing RPC'
    when has_function_privilege('anon', f.oid, 'EXECUTE') then 'anonymous execution granted'
    when has_function_privilege('authenticated', f.oid, 'EXECUTE') is distinct from staff_execute
      then 'unexpected authenticated execution grant'
    when not staff_execute and not has_function_privilege('service_role', f.oid, 'EXECUTE')
      then 'guest Edge Function cannot execute RPC'
    end
  from required_rpcs
  cross join lateral (select to_regprocedure('public.' || signature)::oid as oid) f
)
select object, blocker from checks where blocker is not null order by object;
