-- Run after owner_approvals_base.sql:
--   psql -f tests/sql/owner_approvals_base.sql
--   psql -v mig=supabase/storefront-migrations/20261219_01_tax_page.sql -v rb=supabase/storefront-migrations/20261219_01_tax_page_ROLLBACK.sql -f tests/sql/tax_page_test.sql
-- Each line prints a label and what it checks. "ERROR" lines are expected only where the label says "blocked".
\set ON_ERROR_STOP 1
\c v7test
-- Production shape of the two tables as read on 2026-12-19.
create table if not exists public.cc_pricing(key text primary key check (key in ('settings','job_costs','finance','production')), value jsonb not null, updated_at timestamptz default now());
alter table public.cc_pricing add constraint cc_pricing_value_check check (pg_column_size(value) <= 500000);
create table if not exists public.cc_expenses(id uuid primary key default gen_random_uuid(), spent_on date not null default current_date,
  amount numeric(10,2) not null check (amount > 0 and amount <= 100000),
  category text not null default 'other' constraint cc_expenses_category_check check (category in ('blanks','transfers','supplies','equipment','shipping','fees','other')),
  vendor text, note text, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
insert into public.cc_pricing values ('finance','{"perPiece":1.5}'),('production','{}');
insert into public.cc_expenses(amount,category) values (12.45,'blanks');
insert into public.admin_users values('11111111-1111-1111-1111-111111111111') on conflict do nothing;
\i :mig
\echo '--- applying twice is safe'
\i :mig
\set ON_ERROR_STOP 0
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
with x as (insert into public.cc_pricing(key,value) values ('tax','{"setAsidePct":25}') returning 1) select 'S1 tax settings saved', count(*) from x;
select 'S2 old rows kept', count(*) from public.cc_pricing where key in ('finance','production');
with x as (insert into public.cc_expenses(amount,category,miles,note) values (7.25,'mileage',10,'supplier pickup') returning 1) select 'E1 mileage expense', count(*) from x;
with x as (insert into public.cc_expenses(amount,category) values (5,'packaging'),(6,'ink'),(7,'samples') returning 1) select 'E2 packaging/ink/samples', count(*) from x;
select 'E3 blocked bad kind'; insert into public.cc_expenses(amount,category) values (5,'snacks');
select 'E4 blocked negative miles'; insert into public.cc_expenses(amount,category,miles) values (5,'mileage',-3);
select 'E5 old expense kept', count(*) from public.cc_expenses where category='blanks';
with x as (insert into public.cc_sale_exclusions(sale_key,reason,note,amount,sale_day) values ('register:3c2f0f6e-1111-4111-8111-111111111111','test','my own test',40,'2026-11-21') returning 1) select 'X1 leave out', count(*) from x;
select 'X2 blocked no reason'; insert into public.cc_sale_exclusions(sale_key) values ('christmas:abc');
select 'X3 blocked made-up reason'; insert into public.cc_sale_exclusions(sale_key,reason) values ('christmas:abc','felt like it');
select 'X4 blocked twice'; insert into public.cc_sale_exclusions(sale_key,reason) values ('register:3c2f0f6e-1111-4111-8111-111111111111','refunded');
select 'X5 blocked odd key'; insert into public.cc_sale_exclusions(sale_key,reason) values ('<script>:1','test');
select 'X6 created_by is owner', created_by from public.cc_sale_exclusions;
with x as (delete from public.cc_sale_exclusions returning 1) select 'X7 count it again', count(*) from x;
\echo '--- someone who is not the owner'
select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false);
select 'N1 sees no exclusions', count(*) from public.cc_sale_exclusions;
select 'N2 blocked insert'; insert into public.cc_sale_exclusions(sale_key,reason) values ('christmas:abc','test');
reset role;
set role anon;
select 'A1 blocked anon read'; select count(*) from public.cc_sale_exclusions;
reset role;
\echo '--- rollback (after moving new kinds back)'
update public.cc_expenses set category='other' where category in ('ink','packaging','samples','mileage');
\set ON_ERROR_STOP 1
\i :rb
\set ON_ERROR_STOP 0
select 'R1 table gone', to_regclass('public.cc_sale_exclusions');
select 'R2 miles gone', count(*) from information_schema.columns where table_name='cc_expenses' and column_name='miles';
select 'R3 tax row gone', count(*) from public.cc_pricing where key='tax';
select 'R4 old keys kept', count(*) from public.cc_pricing;
select 'R5 old kinds only again'; insert into public.cc_expenses(amount,category) values (5,'ink');
