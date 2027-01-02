-- Local test for supabase/storefront-migrations/20270102_01_quick_expense.sql (no live data, no Supabase).
-- Run:  psql -v ON_ERROR_STOP=1 -f tests/sql/quick_expense_test.sql
-- It builds a throwaway database with stand-ins for Supabase's auth and storage schemas, applies the
-- Dec 11 money page migration, then this migration, then checks who can do what. Any failed check stops
-- the run with an error that names it. The last line prints "QUICK EXPENSE: ALL CHECKS PASSED".
\set ON_ERROR_STOP 1
drop database if exists quick_expense_test;
create database quick_expense_test;
\c quick_expense_test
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
\i supabase/storefront-migrations/20270102_01_quick_expense.sql
-- Run it a second time: it must be safe to repeat.
\i supabase/storefront-migrations/20270102_01_quick_expense.sql

insert into auth.users values
 ('11111111-1111-4111-8111-111111111111','owner@example.invalid'),
 ('22222222-2222-4222-8222-222222222222','ruth@example.invalid'),
 ('33333333-3333-4333-8333-333333333333','customer@example.invalid');
insert into public.admin_users values ('11111111-1111-4111-8111-111111111111');
insert into public.cc_bookkeepers(user_id, label) values ('22222222-2222-4222-8222-222222222222','Ruth');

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

select pg_temp.check('Q0 existing expense keeps empty tax, paid with and fingerprint', (select tax is null and paid_with is null and receipt_hash is null from public.cc_expenses where id='eeeeeeee-0000-4000-8000-000000000001'));

-- Owner
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.changes('Q1 owner saves tax, paid with and the photo fingerprint', $q$insert into public.cc_expenses(amount, category, vendor, tax, paid_with, receipt_hash, receipt_path, source)
  values (31.75, 'supplies', 'Uline', 2.35, 'card', repeat('a', 64), '11111111-1111-4111-8111-111111111111/20270102-uline.jpg', 'receipt')$q$);
select pg_temp.check('Q2 fingerprint lookup finds it', (select count(*) from public.cc_expenses where receipt_hash = repeat('a', 64)) = 1);
select pg_temp.blocked('Q3 tax bigger than the total', $q$insert into public.cc_expenses(amount, category, tax) values (5, 'other', 6)$q$);
select pg_temp.blocked('Q4 negative tax', $q$insert into public.cc_expenses(amount, category, tax) values (5, 'other', -1)$q$);
select pg_temp.blocked('Q5 unknown way of paying', $q$insert into public.cc_expenses(amount, category, paid_with) values (5, 'other', 'Visa 4242')$q$);
select pg_temp.blocked('Q6 fingerprint that is not SHA-256', $q$insert into public.cc_expenses(amount, category, receipt_hash) values (5, 'other', 'abc')$q$);
reset role;

-- Ruth (bookkeeper)
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.changes('Q7 Ruth saves tax and paid with (unchecked)', $q$insert into public.cc_expenses(amount, category, tax, paid_with, checked, receipt_path, source)
  values (64.20, 'transfers', 0, 'paypal', false, '22222222-2222-4222-8222-222222222222/20270102-saved.jpg', 'receipt')$q$);
insert into storage.objects(bucket_id, name) values
 ('expense-receipts','22222222-2222-4222-8222-222222222222/20270102-saved.jpg'),
 ('expense-receipts','22222222-2222-4222-8222-222222222222/20270102-cancelled.jpg');
reset role;
insert into storage.objects(bucket_id, name, owner) values ('expense-receipts','11111111-1111-4111-8111-111111111111/20270102-owner-unsaved.jpg','11111111-1111-4111-8111-111111111111');
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.changes('Q8 Ruth deletes the photo of a snap she cancelled', $q$delete from storage.objects where name='22222222-2222-4222-8222-222222222222/20270102-cancelled.jpg'$q$);
select pg_temp.blocked('Q9 Ruth deleting the photo of a saved expense', $q$delete from storage.objects where name='22222222-2222-4222-8222-222222222222/20270102-saved.jpg'$q$);
select pg_temp.blocked('Q10 Ruth deleting the owner''s unsaved photo', $q$delete from storage.objects where name='11111111-1111-4111-8111-111111111111/20270102-owner-unsaved.jpg'$q$);
select pg_temp.blocked('Q11 Ruth marking her expense checked', $q$update public.cc_expenses set checked = true where paid_with = 'paypal'$q$);
reset role;

-- A signed-in customer
set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select pg_temp.check('Q12 customer sees no expenses', (select count(*) from public.cc_expenses) = 0);
select pg_temp.blocked('Q13 customer deleting a receipt photo', $q$delete from storage.objects where bucket_id='expense-receipts'$q$);
reset role;

-- Owner can still delete any receipt photo.
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.changes('Q14 owner deletes an unsaved photo', $q$delete from storage.objects where name='11111111-1111-4111-8111-111111111111/20270102-owner-unsaved.jpg'$q$);
reset role;

-- Rollback: back to the Dec 20 state, expenses and photos kept.
\i supabase/storefront-migrations/20270102_01_quick_expense_ROLLBACK.sql
select pg_temp.check('QR1 rollback removes the three columns', not exists (select 1 from information_schema.columns where table_name='cc_expenses' and column_name in ('tax','paid_with','receipt_hash')));
select pg_temp.check('QR2 rollback keeps the expenses', (select count(*) from public.cc_expenses) = 3);
select pg_temp.check('QR3 rollback keeps the photos', (select count(*) from storage.objects where bucket_id='expense-receipts') = 1);
select pg_temp.check('QR4 rollback removes the bookkeeper delete rule', not exists (select 1 from pg_policies where policyname='expense receipts drop unsaved'));
select pg_temp.check('QR5 Dec 20 rules still there', exists (select 1 from pg_policies where policyname='expense receipts remove'));
\echo 'QUICK EXPENSE: ALL CHECKS PASSED'
\c postgres
drop database quick_expense_test;
