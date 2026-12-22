-- Stock count import (inventory_import_count) and youth sizes, on a LOCAL copy of the storefront stock tables.
-- No live data, no Supabase. Tables are built as live (Dec 22), the size grid function is installed from
-- inventory/inventory-actions-2026.sql and checked against the live fingerprint, then the Dec 22 migration,
-- then its rollback.
-- Run from the repository root:
--   psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/stock_count_test.sql
-- Every check prints "ok ..." as a NOTICE. Any failed check stops the run with "FAIL ...".
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
drop database if exists stocktest;
create database stocktest;
\c stocktest
set client_min_messages = notice;
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end$$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- ---------- tables as live (storefront project, Dec 22) ----------
create table public.admin_users(user_id uuid primary key);
create function public.is_persen_admin() returns boolean language sql stable security definer set search_path to '' as $$
 select exists (select 1 from public.admin_users where user_id = (select auth.uid()));$$;
create table public.products(id text primary key, name text not null);
create table public.stock_items(id uuid primary key default gen_random_uuid(), product_id text references public.products(id) on delete set null,
  sku text not null unique check (length(sku) between 2 and 100), color text not null default '', size text not null default '',
  quantity integer not null default 0 check (quantity between 0 and 1000000), reorder_at integer not null default 5 check (reorder_at between 0 and 1000000),
  supplier text not null default '', internal_notes text not null default '', updated_at timestamptz not null default now(), product_name text not null default '');
create unique index stock_items_named_variant_unique on public.stock_items (lower(btrim(product_name)), lower(btrim(color)), lower(btrim(size))) where btrim(product_name) <> '';
alter table public.stock_items enable row level security;
create policy "admin stock read" on public.stock_items for select to authenticated using (public.is_persen_admin());
create policy "admin stock update" on public.stock_items for update to authenticated using (public.is_persen_admin()) with check (public.is_persen_admin());
create policy "admin stock create" on public.stock_items for insert to authenticated with check (public.is_persen_admin());
create table public.inventory_catalog(name text primary key, inventory_type text not null default 'blanks' check (inventory_type in ('blanks','sales')),
  price_cents integer check (price_cents between 0 and 100000000), is_active boolean not null default true, updated_at timestamptz not null default now(),
  constraint inventory_catalog_name_len check (length(btrim(name)) between 1 and 140));
create unique index inventory_catalog_name_ci on public.inventory_catalog (lower(name));
alter table public.inventory_catalog enable row level security;
create policy "persen owners manage inventory catalog" on public.inventory_catalog for all to authenticated using (public.is_persen_admin()) with check (public.is_persen_admin());
grant select, insert, update, delete on public.stock_items, public.inventory_catalog to authenticated;

\i inventory/inventory-actions-2026.sql

create function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin if cond is not true then raise exception 'FAIL %', label; end if; raise notice 'ok  %', label; end $$;
create function pg_temp.fails(q text, expect text, label text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then
    if position(expect in sqlerrm) = 0 then raise exception 'FAIL % (wrong error: %)', label, sqlerrm; end if;
    raise notice 'ok  %', label; return;
  end;
  raise exception 'FAIL % (no error)', label;
end $$;
create function pg_temp.fp() returns text language sql as $$select md5(pg_get_functiondef('public.inventory_save_size_grid(text,text,integer,jsonb)'::regprocedure))$$;

select pg_temp.ok(pg_temp.fp() = '2fcc07f2aae6aa36472e30480fcf58ea', 'A1 size grid function before the update matches live');

-- live-like data
insert into public.admin_users values ('11111111-1111-1111-1111-111111111111');
insert into public.inventory_catalog(name, inventory_type, price_cents) values ('Christmas Collection Hoodie','sales',4500), ('Gildan 64000 Softstyle Tee','blanks',null);
insert into public.stock_items(sku, product_name, color, size, quantity, updated_at) values
 ('S1','Christmas Collection Hoodie','Red','M',9,'2026-11-10'), ('S2','Christmas Collection Hoodie','Red','XL',0,'2026-11-10'), ('S3','Gildan 64000 Softstyle Tee','Black','M',4,'2026-11-10');

\i supabase/storefront-migrations/20261222_01_stock_count.sql

set role authenticated;
-- ---------- who can use it ----------
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"X","color":"Red","size":"M","quantity":1}]')$q$, 'Owner access required', 'B1 nobody signed in is refused');
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"X","color":"Red","size":"M","quantity":1}]')$q$, 'Owner access required', 'B2 a signed-in customer is refused');
reset role;
select pg_temp.ok(not has_function_privilege('anon','public.inventory_import_count(jsonb,text,text)','execute'), 'B3 anon cannot call the import');
set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);

-- ---------- bad input saves nothing ----------
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"Eagles Hoodie","color":"Navy","size":"M","quantity":3},{"product":"Eagles Hoodie","color":"Navy","size":"ZZ","quantity":1}]')$q$, 'Unknown size', 'C1 an unknown size is refused');
select pg_temp.ok((select count(*) from public.stock_items) = 3 and (select count(*) from public.inventory_catalog) = 2, 'C2 a refused paste saves nothing, not even its good rows');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"A","color":"Red","size":"M","quantity":-1}]')$q$, 'whole number', 'C3 a negative count is refused');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"A","color":"Red","size":"M","quantity":2.5}]')$q$, 'whole number', 'C4 a fraction is refused');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"A","color":"","size":"M","quantity":2}]')$q$, 'Color must be', 'C5 a missing color is refused');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"","color":"Red","size":"M","quantity":2}]')$q$, 'Product name', 'C6 a missing product is refused');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"A","color":"Red","size":"M","quantity":2},{"product":"a","color":"red","size":"m","quantity":1}]')$q$, 'appear twice', 'C7 the same size twice is refused');
select pg_temp.fails($q$select public.inventory_import_count('[]')$q$, 'between 1 and 2000', 'C8 an empty paste is refused');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"A","color":"Red","size":"M","quantity":2}]','replace')$q$, 'set or add', 'C9 an unknown mode is refused');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"A","color":"Red","size":"M","quantity":2}]','set','other')$q$, 'Blanks or Sales', 'C10 an unknown type is refused');

-- ---------- a count (set) ----------
select public.inventory_import_count($j$[
 {"product":"Rocky Point Eagles Hoodie","color":"Navy","size":"YM","quantity":5},
 {"product":"Rocky Point Eagles Hoodie","color":"Navy","size":"L","quantity":2},
 {"product":"gildan 64000 softstyle tee","color":"black","size":"M","quantity":12},
 {"product":"Christmas Collection Hoodie","color":"Red","size":"M","quantity":9},
 {"product":"Christmas Collection Hoodie","color":"Red","size":"XL","quantity":0},
 {"product":"Rocky Point Eagles Hoodie","color":"Navy","size":"S","quantity":0}
]$j$, 'set', 'sales') as r \gset
select pg_temp.ok((:'r')::jsonb = '{"added":2,"changed":1,"unchanged":3,"new_products":1,"units":28}'::jsonb, 'D1 count result: 2 added, 1 changed, 3 unchanged, 1 new product, 28 units');
select pg_temp.ok((select quantity from public.stock_items where sku='S3') = 12, 'D2 counted number replaces the old one');
select pg_temp.ok((select product_name from public.stock_items where sku='S3') = 'Gildan 64000 Softstyle Tee', 'D3 the existing spelling is kept');
select pg_temp.ok((select inventory_type from public.inventory_catalog where name='Gildan 64000 Softstyle Tee') = 'blanks', 'D4 an existing product keeps its type');
select pg_temp.ok((select price_cents from public.inventory_catalog where name='Christmas Collection Hoodie') = 4500, 'D5 an existing product keeps its price');
select pg_temp.ok((select inventory_type from public.inventory_catalog where name='Rocky Point Eagles Hoodie') = 'sales' and (select price_cents from public.inventory_catalog where name='Rocky Point Eagles Hoodie') is null, 'D6 a new product is added as the chosen type with no price');
select pg_temp.ok((select quantity from public.stock_items where product_name='Rocky Point Eagles Hoodie' and size='YM') = 5, 'D7 youth size saved');
select pg_temp.ok(not exists(select 1 from public.stock_items where product_name='Rocky Point Eagles Hoodie' and size='S'), 'D8 a zero for a size Stock never had adds no row');
select pg_temp.ok((select count(*) from public.stock_items where sku like 'PAH-%') = 2, 'D9 new rows get a generated code');
select pg_temp.ok((select updated_at from public.stock_items where sku='S1') > '2026-12-01', 'D10 an unchanged row is marked as counted today');

-- ---------- a delivery (add) ----------
select public.inventory_import_count('[{"product":"Gildan 64000 Softstyle Tee","color":"Black","size":"M","quantity":24},{"product":"Gildan 64000 Softstyle Tee","color":"Black","size":"L","quantity":6}]','add') as r2 \gset
select pg_temp.ok((select quantity from public.stock_items where sku='S3') = 36, 'E1 add puts the delivery on top (12 + 24)');
select pg_temp.ok((select quantity from public.stock_items where product_name='Gildan 64000 Softstyle Tee' and size='L') = 6, 'E2 add makes a new size row');
select pg_temp.ok((:'r2')::jsonb->>'changed' = '1' and (:'r2')::jsonb->>'added' = '1', 'E3 add result counts');
select pg_temp.fails($q$select public.inventory_import_count('[{"product":"Gildan 64000 Softstyle Tee","color":"Black","size":"M","quantity":999999}]','add')$q$, 'over one million', 'E4 add cannot go over one million');

-- ---------- the size grid takes youth sizes now, and still refuses junk ----------
select public.inventory_save_size_grid('Rocky Point Eagles Hoodie','sales',3500,'[{"color":"Navy","size":"YM","quantity":4},{"color":"Navy","size":"YXL","quantity":1}]') as g \gset
select pg_temp.ok((select quantity from public.stock_items where product_name='Rocky Point Eagles Hoodie' and size='YM') = 4 and exists(select 1 from public.stock_items where size='YXL'), 'F1 size grid saves youth sizes');
select pg_temp.fails($q$select public.inventory_save_size_grid('Rocky Point Eagles Hoodie','sales',3500,'[{"color":"Navy","size":"Y2XL","quantity":4}]')$q$, 'Invalid color, size or quantity', 'F2 size grid still refuses an unknown size');
select pg_temp.fails($q$select public.inventory_save_size_grid('rocky point eagles hoodie','sales',3500,'[{"color":"Navy","size":"M","quantity":4}]')$q$, 'different capitalization', 'F3 size grid unchanged otherwise (capitalization check)');

-- ---------- rollback ----------
reset role;
\i supabase/storefront-migrations/20261222_01_stock_count_ROLLBACK.sql
select pg_temp.ok(pg_temp.fp() = '2fcc07f2aae6aa36472e30480fcf58ea', 'G1 rollback puts back the live size grid exactly');
select pg_temp.ok(to_regprocedure('public.inventory_import_count(jsonb,text,text)') is null, 'G2 rollback removes the import');
select pg_temp.ok((select count(*) from public.stock_items) = 7, 'G3 rollback keeps saved stock');
\echo ALL STOCK COUNT CHECKS PASSED
