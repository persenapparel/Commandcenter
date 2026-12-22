-- Stock boxes and barcodes (20261222_02_stock_boxes.sql) on a LOCAL copy of the storefront stock tables.
-- No live data, no Supabase. Builds the tables as live (Dec 22, after the stock count update), then the
-- boxes migration, then its rollback.
-- Run from the repository root:
--   psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/stock_boxes_test.sql
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
drop database if exists boxtest;
create database boxtest;
\c boxtest
set client_min_messages = notice;
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end$$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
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
create policy "admin stock delete" on public.stock_items for delete to authenticated using (public.is_persen_admin());
create table public.inventory_catalog(name text primary key, inventory_type text not null default 'blanks' check (inventory_type in ('blanks','sales')),
  price_cents integer check (price_cents between 0 and 100000000), is_active boolean not null default true, updated_at timestamptz not null default now(),
  constraint inventory_catalog_name_len check (length(btrim(name)) between 1 and 140));
create unique index inventory_catalog_name_ci on public.inventory_catalog (lower(name));
alter table public.inventory_catalog enable row level security;
create policy "persen owners manage inventory catalog" on public.inventory_catalog for all to authenticated using (public.is_persen_admin()) with check (public.is_persen_admin());
grant select, insert, update, delete on public.stock_items, public.inventory_catalog to authenticated;
\i inventory/inventory-actions-2026.sql
\i supabase/storefront-migrations/20261222_01_stock_count.sql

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

insert into public.admin_users values ('11111111-1111-1111-1111-111111111111');
insert into public.stock_items(id, sku, product_name, color, size, quantity, updated_at) values
 ('a0000000-0000-0000-0000-000000000001','S1','Christmas Collection Hoodie','Red','M',9,'2026-11-10'),
 ('a0000000-0000-0000-0000-000000000002','S2','Christmas Collection Hoodie','Red','L',7,'2026-11-11'),
 ('a0000000-0000-0000-0000-000000000003','S3','Gildan 64000 Softstyle Tee','Black','M',12,'2026-12-01');

\i supabase/storefront-migrations/20261222_02_stock_boxes.sql

select pg_temp.ok((select array_agg(barcode order by updated_at) from public.stock_items) = array['PA000001','PA000002','PA000003'], 'A1 rows that exist get codes, oldest first');
select pg_temp.ok((select count(*) from public.stock_items where box_id is not null) = 0, 'A2 nothing is in a box yet');

set role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
-- ---------- new rows get codes, whichever screen saves them ----------
select public.inventory_import_count('[{"product":"Gildan 64000 Softstyle Tee","color":"Black","size":"L","quantity":4}]') as r \gset
select pg_temp.ok((select barcode from public.stock_items where product_name='Gildan 64000 Softstyle Tee' and size='L') = 'PA000004', 'B1 the count import gives a new row the next code');
select public.inventory_save_size_grid('Eagles Hoodie','sales',3500,'[{"color":"Navy","size":"YM","quantity":3}]') as r \gset
select pg_temp.ok((select barcode from public.stock_items where product_name='Eagles Hoodie') = 'PA000005', 'B2 the size grid gives a new row the next code');
insert into public.stock_items(sku, product_name, color, size, quantity, barcode) values ('S9','Hat','Black','OS',1,'PA000001');
select pg_temp.ok((select barcode from public.stock_items where sku='S9') = 'PA000006', 'B3 a code typed in by hand is replaced, so codes never clash');
update public.stock_items set barcode='HACK', quantity=10 where sku='S1';
select pg_temp.ok((select barcode||quantity from public.stock_items where sku='S1') = 'PA00000110', 'B4 an existing code cannot be changed, the rest of the edit still saves');
select public.inventory_import_count('[{"product":"Gildan 64000 Softstyle Tee","color":"Black","size":"M","quantity":20}]') as r \gset
select pg_temp.ok((select barcode||quantity from public.stock_items where sku='S3') = 'PA00000320', 'B5 a new count keeps the code (one code per product, color and size)');

-- ---------- boxes ----------
insert into public.stock_boxes(name, location) values ('Black tees', 'Shelf A') returning id as box1 \gset
insert into public.stock_boxes(name) values ('Christmas hoodies') returning id as box2 \gset
select pg_temp.ok((select array_agg(code order by created_at, code) from public.stock_boxes) = array['BX0001','BX0002'], 'C1 boxes get their own codes');
select pg_temp.fails($q$insert into public.stock_boxes(name) values ('black TEES ')$q$, 'stock_boxes_name_ci', 'C2 two boxes cannot share a name');
select pg_temp.fails($q$insert into public.stock_boxes(name) values ('  ')$q$, 'check', 'C3 a box needs a name');

select public.stock_box_set_items(:'box1', array['a0000000-0000-0000-0000-000000000003']::uuid[]) as r \gset
select pg_temp.ok((:'r')::jsonb = '{"put_in":1,"taken_out":0}', 'D1 put an item in a box');
select pg_temp.ok((select box_id from public.stock_items where sku='S3') = :'box1'::uuid, 'D2 the item knows its box');
select public.stock_box_set_items(:'box2', array['a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003']::uuid[]) as r \gset
select pg_temp.ok((select count(*) from public.stock_items where box_id=:'box2') = 3 and (select count(*) from public.stock_items where box_id=:'box1') = 0, 'D4 putting it in another box moves it (one box per item)');
select public.stock_box_set_items(:'box2', '{}', array['a0000000-0000-0000-0000-000000000003']::uuid[]) as r \gset
select pg_temp.ok((:'r')::jsonb = '{"put_in":0,"taken_out":1}' and (select box_id from public.stock_items where sku='S3') is null, 'D5 take an item out');
select public.stock_box_set_items(:'box1', '{}', array['a0000000-0000-0000-0000-000000000001']::uuid[]) as r \gset
select pg_temp.ok((:'r')::jsonb->>'taken_out' = '0' and (select box_id from public.stock_items where sku='S1') = :'box2'::uuid, 'D6 taking out of the wrong box changes nothing');
select pg_temp.fails($q$select public.stock_box_set_items(gen_random_uuid(), array[gen_random_uuid()])$q$, 'no longer exists', 'D7 an unknown box is refused');
select pg_temp.fails(format($q$select public.stock_box_set_items(%L, array[gen_random_uuid()])$q$, :'box1'), 'no longer exist', 'D8 an unknown item is refused');
select pg_temp.fails(format($q$select public.stock_box_set_items(%L, '{}','{}')$q$, :'box1'), 'Choose something', 'D9 nothing to do is refused');
select pg_temp.fails(format($q$select public.stock_box_set_items(%L, array['a0000000-0000-0000-0000-000000000001']::uuid[], array['a0000000-0000-0000-0000-000000000001']::uuid[])$q$, :'box1'), 'put in and taken out', 'D10 in and out at once is refused');

delete from public.stock_boxes where id = :'box2';
select pg_temp.ok((select count(*) from public.stock_items where box_id is null) = (select count(*) from public.stock_items) and (select sum(quantity) from public.stock_items) = 10+7+20+4+3+1, 'E1 deleting a box empties it; the stock stays');

-- ---------- who can use it ----------
select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
select pg_temp.ok((select count(*) from public.stock_boxes) = 0, 'F1 a signed-in customer sees no boxes');
select pg_temp.fails($q$insert into public.stock_boxes(name) values ('Mine')$q$, 'row-level security', 'F2 a signed-in customer cannot make a box');
select pg_temp.fails(format($q$select public.stock_box_set_items(%L, array['a0000000-0000-0000-0000-000000000001']::uuid[])$q$, :'box1'), 'Owner access required', 'F3 a signed-in customer cannot move stock');
reset role;
select pg_temp.ok(not has_function_privilege('anon','public.stock_box_set_items(uuid,uuid[],uuid[])','execute') and not has_table_privilege('anon','public.stock_boxes','select'), 'F4 anon cannot read boxes or move stock');
select pg_temp.ok(not has_function_privilege('authenticated','public.stock_items_give_barcode()','execute'), 'F5 the code maker cannot be called directly');

-- ---------- rollback ----------
\i supabase/storefront-migrations/20261222_02_stock_boxes_ROLLBACK.sql
select pg_temp.ok(to_regclass('public.stock_boxes') is null and not exists(select 1 from information_schema.columns where table_name='stock_items' and column_name in ('barcode','box_id')), 'G1 rollback removes boxes and codes');
select pg_temp.ok((select sum(quantity) from public.stock_items) = 45, 'G2 rollback keeps every quantity');
insert into public.stock_items(sku, product_name, color, size, quantity) values ('S10','Hat','Red','OS',1);
select pg_temp.ok(exists(select 1 from public.stock_items where sku='S10'), 'G3 saving stock works after rollback');
\echo ALL STOCK BOX CHECKS PASSED
