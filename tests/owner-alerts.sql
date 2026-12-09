-- Disposable-Postgres test for the POS-project owner alerts migration and the storefront feed.
\set ON_ERROR_STOP on
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema vault; create schema holiday_shop;
create table vault.decrypted_secrets(name text, decrypted_secret text);
insert into vault.decrypted_secrets values ('owner_alert_worker_secret', repeat('a',64)), ('owner_alert_storefront_token', repeat('t',64));
create table holiday_shop.orders(id uuid primary key default gen_random_uuid(), contact_name text, phone text, total int, method text, fulfillment text, status text, created_at timestamptz default now());
create table holiday_shop.lines(order_id uuid, name text, size text, qty int);
insert into holiday_shop.orders(contact_name,total,created_at) values ('Old',4500,now()-interval '1 hour'), ('Ancient',4500,now()-interval '10 days');
-- storefront stubs (same database is fine for the test)
create table public.quote_requests(id uuid primary key default gen_random_uuid(), name text, email text, contact_phone text, category text, quantity int, design_summary text, details text, created_at timestamptz default now());
create table public.customer_orders(id uuid primary key default gen_random_uuid(), title text, limited_item_title text, item_size text, item_quantity int, item_subtotal numeric, payment_status text, fulfillment text, customer_name text, customer_email text, customer_phone text, customer_notes text, created_at timestamptz default now());
create table public.owner_order_alerts(source text, source_id uuid, status text);
insert into public.quote_requests(name) values ('old quote');
insert into public.owner_order_alerts select 'quote', id, 'existing' from public.quote_requests;
grant usage on schema public to anon, authenticated, service_role;

\i supabase/migrations/20261209200000_owner_alerts.sql
\i supabase/storefront-migrations/20261209_03_owner_alert_feed.sql

do $$ begin assert (select count(*) from public.owner_alerts_log where status='existing') = 2, 'existing Christmas orders not recorded'; end $$;
-- new Christmas order after install
insert into holiday_shop.orders(contact_name,total) values ('New',4500);
insert into holiday_shop.lines select id,'Snow Hoodie','M',1 from holiday_shop.orders where contact_name='New';
set role service_role;
do $$ declare r jsonb := public.owner_alerts_recent_christmas(); begin
  assert jsonb_array_length(r) = 2, 'expected 2 recent (old+new), got '||jsonb_array_length(r);
  assert r::text like '%Snow Hoodie M x1%', 'items missing';
  assert public.owner_alert_check_secret(repeat('a',64)) and not public.owner_alert_check_secret(repeat('b',64)), 'secret check';
  assert public.owner_alert_storefront_token() = repeat('t',64), 'token';
end $$;
reset role;
insert into public.quote_requests(name, category) values ('new quote', 'Hats');
-- anon / customers can't use any of the POS functions or see the log
set role anon;
do $$ begin
  begin perform public.owner_alerts_recent_christmas(); raise exception 'anon read orders'; exception when insufficient_privilege then null; end;
  begin perform public.owner_alert_storefront_token(); raise exception 'anon read token'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.owner_alerts_log; raise exception 'anon read log'; exception when insufficient_privilege then null; end;
end $$;
do $$ declare f jsonb; begin
  begin perform public.owner_alert_feed('nope'); raise exception 'short token accepted'; exception when insufficient_privilege then null; end;
  begin perform public.owner_alert_feed(repeat('x',64)); raise exception 'wrong token accepted'; exception when insufficient_privilege then null; end;
  f := public.owner_alert_feed(repeat('t',64));
  assert jsonb_array_length(f->'quotes') = 1 and f->'quotes'->0->>'name' = 'new quote', 'feed should have only the new quote';
  assert jsonb_array_length(f->'orders') = 0, 'no orders expected';
end $$;
reset role;
set role authenticated;
do $$ begin begin perform public.owner_alert_feed(repeat('t',64)); raise exception 'signed-in customer could call feed'; exception when insufficient_privilege then null; end; end $$;
reset role;
-- running the migration again is safe
\i supabase/migrations/20261209200000_owner_alerts.sql
do $$ begin assert (select count(*) from public.owner_alerts_log) = 3, 'rerun changed log: '||(select count(*) from public.owner_alerts_log); end $$;
select 'ALL OWNER-ALERTS SQL CHECKS PASSED';
