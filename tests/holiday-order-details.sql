-- Local test for 20261209220000_holiday_order_details (run on a scratch Postgres, never production).
\set ON_ERROR_STOP on
drop database if exists hm_test; create database hm_test; \c hm_test
create schema holiday_shop;
create table public.stock_items(id uuid primary key, quantity int, updated_at timestamptz);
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
\i supabase/rollback/20261209220000_holiday_manage_before_details.sql
select md5(prosrc)='a653fbaa738ae9b29762ab195b6b818e' as "rollback copy matches live" from pg_proc where proname='holiday_manage';
\i supabase/migrations/20261209220000_holiday_order_details.sql
insert into holiday_shop.orders(id,request_id,contact_name,email,phone,fulfillment,address,total,paid,status,method,gift_message) values
 ('00000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','Jess M','jess@example.com','631-555-0199','pickup','',4500,4500,'confirmed','venmo','old gift'),
 ('00000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','Sam','sam@example.com','5165550100','shipping','1 Main St, Huntington, NY 11743, US',5395,5395,'ready','venmo',''),
 ('00000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000003','Lee','lee@example.com','5165550111','shipping','9 Oak Ave, Babylon, NY 11702, US',5395,5395,'fulfilled','venmo','');
update holiday_shop.orders set shipped_at=now(), carrier='USPS', tracking_number='9400ABC123' where id='00000000-0000-4000-8000-000000000003';
create table results(name text, ok bool);
create function try(p_name text, p_req uuid, p_change jsonb, p_expect text) returns void language plpgsql as $$
declare msg text := 'ok';
begin
  begin perform public.holiday_manage('aaaaaaaa-0000-4000-8000-000000000000', p_req, p_change); exception when others then msg := sqlerrm; end;
  insert into results values (p_name || ' -> ' || msg, msg = p_expect);
end $$;
-- 1 pickup order: contact details change, address ignored, nothing else changes
select try('pickup edit', '20000000-0000-4000-8000-000000000001', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":"  Jessica Miller ","email":" Jess.M@Example.com ","phone":"(631) 555-0100","gift":"Merry Christmas!","address":"ignored street 123"}', 'ok');
insert into results select 'pickup row', contact_name='Jessica Miller' and email='jess.m@example.com' and phone='(631) 555-0100' and gift_message='Merry Christmas!' and address='' and total=4500 and paid=4500 and status='confirmed' and method='venmo' and fulfillment='pickup' from holiday_shop.orders where id='00000000-0000-4000-8000-000000000001';
insert into results select 'logged in actions', count(*)=1 from holiday_shop.actions where id='20000000-0000-4000-8000-000000000001' and request->>'action'='details';
insert into results select 'no customer email queued', count(*)=0 from holiday_shop.mail;
-- 2 same request again = no-op success; same id with different change = conflict
select try('retry same', '20000000-0000-4000-8000-000000000001', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":"  Jessica Miller ","email":" Jess.M@Example.com ","phone":"(631) 555-0100","gift":"Merry Christmas!","address":"ignored street 123"}', 'ok');
select try('reuse id', '20000000-0000-4000-8000-000000000001', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":"Other","email":"a@b.co","phone":"6315550100","gift":""}', 'Conflicting request');
-- 3 validation
select try('bad email', '20000000-0000-4000-8000-000000000002', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":"Jess","email":"nope","phone":"6315550100","gift":""}', 'Check the name, email, phone and gift message');
select try('bad phone', '20000000-0000-4000-8000-000000000003', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":"Jess","email":"a@b.co","phone":"call me","gift":""}', 'Check the name, email, phone and gift message');
select try('short name', '20000000-0000-4000-8000-000000000004', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":" J ","email":"a@b.co","phone":"6315550100","gift":""}', 'Check the name, email, phone and gift message');
select try('missing gift', '20000000-0000-4000-8000-000000000005', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":"Jess","email":"a@b.co","phone":"6315550100"}', 'Check the name, email, phone and gift message');
select try('long gift', '20000000-0000-4000-8000-000000000006', jsonb_build_object('action','details','order','00000000-0000-4000-8000-000000000001','name','Jess','email','a@b.co','phone','6315550100','gift',repeat('x',251)), 'Check the name, email, phone and gift message');
select try('number as name', '20000000-0000-4000-8000-000000000007', '{"action":"details","order":"00000000-0000-4000-8000-000000000001","name":12345,"email":"a@b.co","phone":"6315550100","gift":""}', 'Check the name, email, phone and gift message');
insert into results select 'failed edits changed nothing', contact_name='Jessica Miller' and email='jess.m@example.com' from holiday_shop.orders where id='00000000-0000-4000-8000-000000000001';
insert into results select 'failed edits not logged', count(*)=1 from holiday_shop.actions;
-- 4 shipping: address required, can change before shipping, not after
select try('ship no address', '20000000-0000-4000-8000-000000000008', '{"action":"details","order":"00000000-0000-4000-8000-000000000002","name":"Sam","email":"sam@example.com","phone":"5165550100","gift":""}', 'Check the shipping address');
select try('ship new address', '20000000-0000-4000-8000-000000000009', '{"action":"details","order":"00000000-0000-4000-8000-000000000002","name":"Sam","email":"sam@example.com","phone":"5165550100","gift":"","address":"22 Elm St, Huntington, NY 11743, US"}', 'ok');
insert into results select 'ship address saved', address='22 Elm St, Huntington, NY 11743, US' and status='ready' from holiday_shop.orders where id='00000000-0000-4000-8000-000000000002';
select try('shipped address locked', '20000000-0000-4000-8000-000000000010', '{"action":"details","order":"00000000-0000-4000-8000-000000000003","name":"Lee","email":"lee@example.com","phone":"5165550111","gift":"","address":"5 New Rd, Islip, NY 11751, US"}', 'This order already shipped, so its address cannot change');
select try('shipped phone fix ok', '20000000-0000-4000-8000-000000000011', '{"action":"details","order":"00000000-0000-4000-8000-000000000003","name":"Lee","email":"lee@example.com","phone":"5165550122","gift":"","address":"9 Oak Ave, Babylon, NY 11702, US"}', 'ok');
select try('unknown order', '20000000-0000-4000-8000-000000000012', '{"action":"details","order":"00000000-0000-4000-8000-0000000000ff","name":"Lee","email":"lee@example.com","phone":"5165550111","gift":""}', 'query returned no rows');
-- 5 existing actions still behave the same
select try('paid wrong cents still refused', '20000000-0000-4000-8000-000000000013', '{"action":"paid","order":"00000000-0000-4000-8000-000000000001","method":"venmo","cents":1}', 'Enter the exact payment received');
select try('ready still works', '20000000-0000-4000-8000-000000000014', '{"action":"ready","order":"00000000-0000-4000-8000-000000000001"}', 'ok');
insert into results select 'ready email still queued', count(*)=1 from holiday_shop.mail where kind like 'event-ready-%';
select try('unknown action still refused', '20000000-0000-4000-8000-000000000015', '{"action":"total","order":"00000000-0000-4000-8000-000000000001"}', 'Unknown order action');
select ok, name from results order by ok, name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from results;
