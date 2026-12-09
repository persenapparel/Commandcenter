-- Disposable-Postgres test for supabase/storefront-migrations/20261209_01_owner_order_alerts.sql
-- Stubs the Supabase pieces (roles, auth.uid, vault, is_persen_admin) and the two order tables.
\set ON_ERROR_STOP on
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema vault; create schema extensions;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table vault.decrypted_secrets(name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('owner_alert_worker_secret', repeat('a', 64));
create table public.admin_users(user_id uuid primary key);
insert into public.admin_users values ('00000000-0000-0000-0000-00000000000a');
create function public.is_persen_admin() returns boolean language sql stable security definer as $$ select exists(select 1 from public.admin_users where user_id = auth.uid()) $$;
create table public.quote_requests(id uuid primary key default gen_random_uuid(), user_id uuid, name text, created_at timestamptz default now());
create table public.customer_orders(id uuid primary key default gen_random_uuid(), user_id uuid, title text, created_at timestamptz default now());
alter table public.quote_requests enable row level security;
create policy q_ins on public.quote_requests for insert to authenticated with check (user_id = auth.uid());
grant insert, select on public.quote_requests to authenticated;
grant usage on schema public, auth to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
insert into public.quote_requests(name) values ('old quote 1'), ('old quote 2');
insert into public.customer_orders(title) values ('old order');

\i supabase/storefront-migrations/20261209_01_owner_order_alerts.sql

-- 1. Existing quotes/orders are marked "existing" (never emailed)
do $$ begin
  assert (select count(*) from public.owner_order_alerts where status='existing') = 3, 'expected 3 existing rows';
end $$;
-- 2. Running the migration twice is safe
\i supabase/storefront-migrations/20261209_01_owner_order_alerts.sql
do $$ begin assert (select count(*) from public.owner_order_alerts) = 3, 'rerun duplicated rows'; end $$;
-- 3. A customer can still submit a quote (order path unchanged)
set role authenticated; select set_config('test.uid','00000000-0000-0000-0000-0000000000c1',false);
insert into public.quote_requests(user_id,name) values ('00000000-0000-0000-0000-0000000000c1','new quote');
-- 4. A signed-in customer sees no alert rows
do $$ begin assert (select count(*) from public.owner_order_alerts) = 0, 'customer saw alerts'; end $$;
-- 5. ...and cannot write them
do $$ begin
  begin insert into public.owner_order_alerts(source,source_id,status) values ('quote',gen_random_uuid(),'sent');
        raise exception 'customer could insert';
  exception when insufficient_privilege then null; end;
end $$;
-- 6. ...and cannot call the secret check
do $$ begin
  begin perform public.owner_alert_check_secret(repeat('a',64)); raise exception 'customer could call check';
  exception when insufficient_privilege then null; end;
end $$;
-- 7. The admin can read alert rows
select set_config('test.uid','00000000-0000-0000-0000-00000000000a',false);
do $$ begin assert (select count(*) from public.owner_order_alerts) = 3, 'admin cannot read'; end $$;
reset role;
-- 8. Anonymous visitors see nothing
set role anon;
do $$ begin
  begin perform 1 from public.owner_order_alerts; raise exception 'anon could read';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- 9. Secret check: right secret yes, wrong/short/null no
set role service_role;
do $$ begin
  assert public.owner_alert_check_secret(repeat('a',64)) is true, 'right secret refused';
  assert public.owner_alert_check_secret(repeat('b',64)) is false, 'wrong secret accepted';
  assert public.owner_alert_check_secret('aaaa') is false, 'short secret accepted';
  assert public.owner_alert_check_secret(null) is false, 'null accepted';
end $$;
reset role;
-- 10. Status values are limited
do $$ begin
  begin insert into public.owner_order_alerts(source,source_id,status) values ('quote',gen_random_uuid(),'bogus'); raise exception 'bad status allowed';
  exception when check_violation then null; end;
end $$;
-- 11. Rollback works and leaves the order tables untouched
begin;
drop function public.owner_alert_check_secret(text); drop table public.owner_order_alerts;
do $$ begin assert (select count(*) from public.quote_requests) = 3 and (select count(*) from public.customer_orders) = 1, 'rollback touched orders'; end $$;
rollback;
select 'ALL 11 SQL CHECKS PASSED';
