-- Local test for 20261209230000_holiday_price (run on a scratch Postgres, never production).
\set ON_ERROR_STOP on
drop database if exists hp_test; create database hp_test; \c hp_test
create schema holiday_shop;
create table public.stock_items(id uuid primary key, product_name text, color text, size text, quantity int, updated_at timestamptz);
create table public.inventory_catalog(name text primary key, price_cents int, is_active bool default true);
create table holiday_shop.discount_codes(code text primary key, kind text, value int, minimum_cents int, max_uses int, per_customer int, starts_at timestamptz, ends_at timestamptz, active bool);
create table holiday_shop.variants(stock_id uuid primary key, unit_cost int);
create table holiday_shop.settings(video_path text, poster_path text);
create table holiday_shop.actions(id uuid primary key, actor uuid not null, request jsonb not null, created_at timestamptz not null);
create table holiday_shop.orders(id uuid primary key, request_id uuid not null unique, fingerprint text not null default 'f', customer_id uuid, contact_name text not null, email text not null, phone text not null,
  fulfillment text not null check (fulfillment in ('pickup','delivery','shipping')), address text not null default '', total int not null check (total>=0), paid int not null default 0, refunded int not null default 0,
  status text not null check (status in ('reserved','confirmed','ready','fulfilled','cancelled','expired')), estimated_date date, expires_at timestamptz, created_at timestamptz not null default now(),
  method text not null check (method in ('cash','venmo')), shipping_cents int not null default 0, gift_message text not null default '' check (length(gift_message)<=250), carrier text, tracking_number text, shipped_at timestamptz,
  discount_code text references holiday_shop.discount_codes(code), discount_cents int not null default 0, check (0<=refunded and refunded<=paid and paid<=total));
create table holiday_shop.lines(order_id uuid not null, stock_id uuid not null, name text not null, color text not null, size text not null, qty int not null, unit_price int not null, unit_cost int, returned int not null default 0);
create table holiday_shop.mail(order_id uuid not null, kind text not null, sent_at timestamptz, retry_at timestamptz not null default now(), attempts int not null default 0, snapshot jsonb not null, unique(order_id,kind));
create function holiday_shop.expire() returns void language sql as $$ select $$;
create function holiday_shop.release_order(uuid) returns void language sql as $$ select $$;
\i supabase/rollback/20261209230000_holiday_manage_before_price.sql
select md5(prosrc)='78e4ed8b4657c4c0285f32e34975b7da' as "rollback copy matches live" from pg_proc where proname='holiday_manage';
\i supabase/migrations/20261209230000_holiday_price.sql
insert into public.inventory_catalog values ('Christmas Collection Hoodie',4500,true),('Christmas Collection Crewneck',4500,true),('Regular Tee',2000,true);
insert into public.stock_items values ('a0000000-0000-4000-8000-000000000001','Christmas Collection Hoodie','Red','S',5,now()),('a0000000-0000-4000-8000-000000000002','Christmas Collection Hoodie','Green','M',5,now()),('a0000000-0000-4000-8000-000000000003','Christmas Collection Crewneck','Red','S',5,now()),('a0000000-0000-4000-8000-000000000009','Regular Tee','Black','M',5,now());
insert into holiday_shop.variants values ('a0000000-0000-4000-8000-000000000001',0),('a0000000-0000-4000-8000-000000000002',0),('a0000000-0000-4000-8000-000000000003',0);
create table results(name text, ok bool);
create function try(p_name text, p_req uuid, p_change jsonb, p_expect text) returns void language plpgsql as $$
declare msg text := 'ok';
begin
  begin perform public.holiday_manage('aaaaaaaa-0000-4000-8000-000000000000', p_req, p_change); exception when others then msg := sqlerrm; end;
  insert into results values (p_name || ' -> ' || msg, msg = p_expect);
end $$;
select try('price change', '20000000-0000-4000-8000-000000000001', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000002","cents":3900,"expected":4500}', 'ok');
insert into results select 'only that product changed', (select price_cents from public.inventory_catalog where name='Christmas Collection Hoodie')=3900 and (select price_cents from public.inventory_catalog where name='Christmas Collection Crewneck')=4500 and (select price_cents from public.inventory_catalog where name='Regular Tee')=2000;
insert into results select 'logged', count(*)=1 from holiday_shop.actions where request->>'action'='price';
insert into results select 'no email', count(*)=0 from holiday_shop.mail;
select try('retry same', '20000000-0000-4000-8000-000000000001', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000002","cents":3900,"expected":4500}', 'ok');
select try('stale screen', '20000000-0000-4000-8000-000000000002', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000001","cents":5000,"expected":4500}', 'Price changed or product unavailable. Refresh before editing the price');
select try('not a Christmas product', '20000000-0000-4000-8000-000000000003', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000009","cents":1500,"expected":2000}', 'Price changed or product unavailable. Refresh before editing the price');
select try('too low', '20000000-0000-4000-8000-000000000004', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000001","cents":99,"expected":3900}', 'Enter a price from $1.00 to $1,000.00');
select try('too high', '20000000-0000-4000-8000-000000000005', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000001","cents":100001,"expected":3900}', 'Enter a price from $1.00 to $1,000.00');
select try('decimal text', '20000000-0000-4000-8000-000000000006', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000001","cents":"39.5","expected":3900}', 'Enter a price from $1.00 to $1,000.00');
select try('negative', '20000000-0000-4000-8000-000000000007', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000001","cents":-5,"expected":3900}', 'Enter a price from $1.00 to $1,000.00');
select try('missing expected', '20000000-0000-4000-8000-000000000008', '{"action":"price","variant":"a0000000-0000-4000-8000-000000000001","cents":4000}', 'Enter a price from $1.00 to $1,000.00');
select try('unknown variant', '20000000-0000-4000-8000-000000000009', '{"action":"price","variant":"a0000000-0000-4000-8000-0000000000ff","cents":4000,"expected":3900}', 'Price changed or product unavailable. Refresh before editing the price');
insert into results select 'failed attempts left prices alone', (select price_cents from public.inventory_catalog where name='Christmas Collection Hoodie')=3900 and (select price_cents from public.inventory_catalog where name='Regular Tee')=2000;
select try('stock still works', '20000000-0000-4000-8000-000000000010', '{"action":"stock","variant":"a0000000-0000-4000-8000-000000000001","value":7,"expected":5}', 'ok');
select try('cost still works', '20000000-0000-4000-8000-000000000011', '{"action":"cost","variant":"a0000000-0000-4000-8000-000000000001","value":1800}', 'ok');
select try('unknown action still refused', '20000000-0000-4000-8000-000000000012', '{"action":"total","order":"00000000-0000-4000-8000-000000000001"}', 'query returned no rows');
select ok, name from results order by ok, name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
