-- Local test for supabase/storefront-migrations/20261220_01_receipt_snap.sql (no live data, no Supabase).
-- Run:  psql -v ON_ERROR_STOP=1 -f tests/sql/receipt_snap_test.sql
-- It builds a throwaway database with stand-ins for Supabase's auth and storage schemas, applies the
-- Dec 11 money page migration, then this migration, then checks who can do what. Any failed check stops
-- the run with an error that names it. The last line prints "receipt snap: all checks passed".
\set ON_ERROR_STOP 1
drop database if exists receipt_snap_test;
create database receipt_snap_test;
\c receipt_snap_test
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end$$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key, email text);
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid());
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated; grant select, insert, update, delete on storage.objects to authenticated;
create table public.admin_users(user_id uuid primary key);
create function public.is_persen_admin() returns boolean language sql stable security definer set search_path to '' as $$
 select exists (select 1 from public.admin_users where user_id = (select auth.uid()));$$;
\i supabase/storefront/cc_pricing.sql
\i supabase/migrations/20261211000000_money_page.sql
insert into public.cc_expenses(id, amount, category, vendor, spent_on) values
 ('eeeeeeee-0000-4000-8000-000000000001', 120.50, 'blanks', 'S&S Activewear', '2026-12-01');
\i supabase/storefront-migrations/20261220_01_receipt_snap.sql
-- Run the migration a second time: it must be safe to repeat.
\i supabase/storefront-migrations/20261220_01_receipt_snap.sql

insert into auth.users values
 ('11111111-1111-4111-8111-111111111111','owner@example.invalid'),
 ('22222222-2222-4222-8222-222222222222','ruth@example.invalid'),
 ('33333333-3333-4333-8333-333333333333','customer@example.invalid');
insert into public.admin_users values ('11111111-1111-4111-8111-111111111111');
insert into public.cc_bookkeepers(user_id, label) values ('22222222-2222-4222-8222-222222222222','Ruth');
create table public.customer_contacts(id int primary key, full_name text);
insert into public.customer_contacts values (1,'Private customer');
alter table public.customer_contacts enable row level security;
create policy admin_only on public.customer_contacts for all to authenticated using (public.is_persen_admin());

create function pg_temp.blocked(label text, stmt text) returns text language plpgsql as $$
declare n bigint; begin
  begin execute stmt; get diagnostics n = row_count;
  exception when others then return label || ': blocked (' || sqlerrm || ')'; end;
  if n = 0 then return label || ': blocked (no rows)'; end if;
  raise exception 'FAILED % : statement was allowed', label;
end $$;
create function pg_temp.check(label text, ok boolean) returns text language plpgsql as $$
begin if ok is not true then raise exception 'FAILED %', label; end if; return label || ': ok'; end $$;
create function pg_temp.changes(label text, stmt text) returns text language plpgsql as $$
declare n bigint; begin execute stmt; get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAILED % : changed % rows', label, n; end if; return label || ': ok'; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

select pg_temp.check('existing expense keeps source manual and checked', (select source='manual' and checked and receipt_path is null from public.cc_expenses where id='eeeeeeee-0000-4000-8000-000000000001'));

-- Ruth (bookkeeper)
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.check('R1 Ruth is a bookkeeper', public.cc_is_bookkeeper());
select pg_temp.check('R2 Ruth is not an owner', not public.is_persen_admin());
select pg_temp.check('R3 Ruth sees the expense log', (select count(*) from public.cc_expenses) = 1);
select pg_temp.check('R4 Ruth sees no customers', (select count(*) from public.customer_contacts) = 0);
select pg_temp.check('R5 Ruth sees her own bookkeeper row only', (select count(*) from public.cc_bookkeepers) = 1);
insert into public.cc_expenses(id, amount, category, vendor, spent_on, source, checked, receipt_path, ai_reading)
 values ('eeeeeeee-0000-4000-8000-000000000002', 64.20, 'transfers', 'Ninja Transfers', '2026-12-18', 'receipt', false,
         '22222222-2222-4222-8222-222222222222/20261218-ninja.jpg', '{"total":64.2}');
select pg_temp.check('R6 Ruth adds an unchecked expense, logged in her name', (select logged_by = '22222222-2222-4222-8222-222222222222' from public.cc_expenses where id='eeeeeeee-0000-4000-8000-000000000002'));
select pg_temp.blocked('R7 Ruth adding an already-checked expense', $q$insert into public.cc_expenses(amount, category, checked) values (5,'other',true)$q$);
select pg_temp.blocked('R8 Ruth adding an expense in someone else''s name', $q$insert into public.cc_expenses(amount, category, checked, logged_by) values (5,'other',false,'11111111-1111-4111-8111-111111111111')$q$);
select pg_temp.changes('R9 Ruth fixes her unchecked expense', $q$update public.cc_expenses set amount = 64.25 where id='eeeeeeee-0000-4000-8000-000000000002'$q$);
select pg_temp.blocked('R10 Ruth marking it checked', $q$update public.cc_expenses set checked = true where id='eeeeeeee-0000-4000-8000-000000000002'$q$);
select pg_temp.blocked('R11 Ruth changing an owner-checked expense', $q$update public.cc_expenses set amount = 1 where id='eeeeeeee-0000-4000-8000-000000000001'$q$);
select pg_temp.blocked('R12 Ruth deleting an expense', $q$delete from public.cc_expenses where id='eeeeeeee-0000-4000-8000-000000000002'$q$);
select pg_temp.blocked('R13 Ruth adding a bookkeeper', $q$insert into public.cc_bookkeepers(user_id) values ('33333333-3333-4333-8333-333333333333')$q$);
select pg_temp.blocked('R14 Ruth changing pricing', $q$insert into public.cc_pricing(key, value) values ('finance','{}')$q$);
insert into storage.objects(bucket_id, name) values ('expense-receipts','22222222-2222-4222-8222-222222222222/20261218-ninja.jpg');
select pg_temp.check('R15 Ruth sees receipt photos', (select count(*) from storage.objects where bucket_id='expense-receipts') = 1);
select pg_temp.blocked('R16 Ruth deleting a receipt photo', $q$delete from storage.objects where bucket_id='expense-receipts'$q$);
select pg_temp.blocked('R17 Ruth uploading to another bucket', $q$insert into storage.objects(bucket_id, name) values ('customer-files','x/y.jpg')$q$);
select pg_temp.blocked('R18 bad receipt path', $q$update public.cc_expenses set receipt_path = '../../etc/passwd' where id='eeeeeeee-0000-4000-8000-000000000002'$q$);
reset role;

-- A signed-in customer
set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select pg_temp.check('C1 customer is not a bookkeeper', not public.cc_is_bookkeeper());
select pg_temp.check('C2 customer sees no expenses', (select count(*) from public.cc_expenses) = 0);
select pg_temp.check('C3 customer sees no receipt photos', (select count(*) from storage.objects) = 0);
select pg_temp.blocked('C4 customer adding an expense', $q$insert into public.cc_expenses(amount, category, checked) values (5,'other',false)$q$);
select pg_temp.blocked('C5 customer uploading a receipt', $q$insert into storage.objects(bucket_id, name) values ('expense-receipts','x/y.jpg')$q$);
reset role;

-- Not signed in
set role anon; select set_config('request.jwt.claim.sub','',false);
select pg_temp.blocked('A1 anon calling cc_is_bookkeeper', $q$select public.cc_is_bookkeeper()$q$);
select pg_temp.blocked('A2 anon reading expenses', $q$select * from public.cc_expenses$q$);
reset role;

-- Owner
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.check('O1 owner sees every expense', (select count(*) from public.cc_expenses) = 2);
select pg_temp.changes('O2 owner marks Ruth''s expense checked', $q$update public.cc_expenses set checked = true where id='eeeeeeee-0000-4000-8000-000000000002'$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.blocked('R19 Ruth changing it after the owner checked it', $q$update public.cc_expenses set amount = 1 where id='eeeeeeee-0000-4000-8000-000000000002'$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.changes('O3 owner removes Ruth''s bookkeeper login', $q$delete from public.cc_bookkeepers where user_id='22222222-2222-4222-8222-222222222222'$q$);
select pg_temp.changes('O4 owner deletes a receipt photo', $q$delete from storage.objects where bucket_id='expense-receipts'$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.check('R20 removed bookkeeper sees nothing', (select count(*) from public.cc_expenses) = 0 and not public.cc_is_bookkeeper());
reset role;

-- Rollback leaves the Dec 11 expense log as it was.
\i supabase/storefront-migrations/20261220_01_receipt_snap_ROLLBACK.sql
select pg_temp.check('rollback removes the new columns', not exists (select 1 from information_schema.columns where table_name='cc_expenses' and column_name in ('receipt_path','source','logged_by','checked','ai_reading')));
select pg_temp.check('rollback keeps the expenses', (select count(*) from public.cc_expenses) = 2);
select pg_temp.check('rollback removes the bucket', not exists (select 1 from storage.buckets where id='expense-receipts'));
\echo 'receipt snap: all checks passed'
\c postgres
drop database receipt_snap_test;
