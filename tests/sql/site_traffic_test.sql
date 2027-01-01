-- Site traffic migration (20270101_02) on a LOCAL copy of public.site_analytics_events. No live data, no Supabase.
-- The table is built as live (Jan 1 2027: columns, checks, policies, column grants), then the migration,
-- then the checks, then the rollback, which must bring the table back to the live shape.
-- Run from the repository root:
--   psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/site_traffic_test.sql
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
drop database if exists traffictest;
create database traffictest;
\c traffictest
set client_min_messages = notice;
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end$$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;

-- ---------- as live (storefront project, Jan 1 2027) ----------
create table public.admin_users(user_id uuid primary key);
create function public.is_persen_admin() returns boolean language sql stable security definer set search_path to '' as $$
 select exists (select 1 from public.admin_users where user_id = (select auth.uid()));$$;
grant execute on function public.is_persen_admin() to anon, authenticated;
create table public.site_analytics_events(
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  event_type text not null check (event_type = any (array['page_view'::text, 'quote_started'::text, 'design_lab_opened'::text])),
  page_path text not null check (((length(page_path) >= 1) and (length(page_path) <= 100)) and (page_path ~ '^/[a-zA-Z0-9/_-]*$'::text)),
  session_id uuid not null);
create index site_analytics_events_date_idx on public.site_analytics_events (occurred_at desc);
alter table public.site_analytics_events enable row level security;
create policy "owners read analytics" on public.site_analytics_events for select to authenticated using (public.is_persen_admin());
create policy "public sends limited analytics" on public.site_analytics_events for insert to anon, authenticated
  with check (event_type = any (array['page_view'::text, 'quote_started'::text, 'design_lab_opened'::text]));
grant insert (page_path, event_type, session_id) on public.site_analytics_events to anon, authenticated;
grant select (session_id, event_type, id, occurred_at, page_path) on public.site_analytics_events to authenticated;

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
grant execute on all functions in schema pg_temp to anon, authenticated;
create table pg_temp.shape(what text);
insert into pg_temp.shape select 'col '||attname||' '||format_type(atttypid,atttypmod)||' '||attnotnull from pg_attribute where attrelid='public.site_analytics_events'::regclass and attnum>0 and not attisdropped;
insert into pg_temp.shape select 'con '||conname||' '||pg_get_constraintdef(oid) from pg_constraint where conrelid='public.site_analytics_events'::regclass;
insert into pg_temp.shape select 'pol '||policyname||' '||cmd||' '||coalesce(qual,'')||' '||coalesce(with_check,'')||' '||roles::text from pg_policies where tablename='site_analytics_events';
insert into pg_temp.shape select 'grant '||grantee||' '||privilege_type||' '||column_name from information_schema.column_privileges where table_name='site_analytics_events' and grantee in ('anon','authenticated');
insert into pg_temp.shape select 'idx '||indexdef from pg_indexes where tablename='site_analytics_events';

-- old-style rows already there
insert into public.site_analytics_events(event_type,page_path,session_id,occurred_at) values
 ('page_view','/','11111111-1111-1111-1111-111111111111', now()-interval '10 days'),
 ('quote_started','/quote','11111111-1111-1111-1111-111111111111', now()-interval '10 days');

\i supabase/storefront-migrations/20270101_02_site_traffic.sql

-- ---------- the website (anon) ----------
set role anon;
select pg_temp.ok(true,'anon can use the role');
insert into public.site_analytics_events(event_type,page_path,session_id,referrer_host,utm_source,utm_medium,utm_campaign,device,landing_path,lang)
 values ('page_view','/areas/port-jefferson','22222222-2222-2222-2222-222222222222','www.google.com','google','cpc','spring-teams','phone','/areas/port-jefferson','en');
insert into public.site_analytics_events(event_type,page_path,session_id,device,landing_path,event_label,value_cents)
 values ('add_to_cart','/shop','22222222-2222-2222-2222-222222222222','phone','/areas/port-jefferson','Hoodie',2900);
insert into public.site_analytics_events(event_type,page_path,session_id,landing_path)
 values ('quote_sent','/quote','22222222-2222-2222-2222-222222222222','/areas/port-jefferson');
insert into public.site_analytics_events(event_type,page_path,session_id) values ('page_view','/','33333333-3333-3333-3333-333333333333');
select pg_temp.ok(true,'anon sends new event types and detail columns');
select pg_temp.fails($q$insert into public.site_analytics_events(event_type,page_path,session_id) values ('buy_now','/','33333333-3333-3333-3333-333333333333')$q$,'violates','unknown event type refused');
select pg_temp.fails($q$insert into public.site_analytics_events(event_type,page_path,session_id,referrer_host) values ('page_view','/','33333333-3333-3333-3333-333333333333','https://evil.example/path?x=1')$q$,'violates','referrer must be a bare host');
select pg_temp.fails($q$insert into public.site_analytics_events(event_type,page_path,session_id,event_label) values ('page_view','/','33333333-3333-3333-3333-333333333333','jane@example.com')$q$,'violates','email-like label refused');
select pg_temp.fails($q$insert into public.site_analytics_events(event_type,page_path,session_id,device) values ('page_view','/','33333333-3333-3333-3333-333333333333','iPhone 15 Safari')$q$,'violates','device is only phone, tablet or desktop');
select pg_temp.fails($q$insert into public.site_analytics_events(event_type,page_path,session_id) values ('page_view','/?email=a','33333333-3333-3333-3333-333333333333')$q$,'violates','query strings refused');
select pg_temp.fails($q$insert into public.site_analytics_events(event_type,page_path,session_id,occurred_at) values ('page_view','/','33333333-3333-3333-3333-333333333333', now()-interval '1 year')$q$,'permission denied','anon cannot set the time');
select pg_temp.fails($q$select count(*) from public.site_analytics_events$q$,'permission denied','anon cannot read events');
select pg_temp.fails($q$select public.cc_site_traffic(now()-interval '7 days', now())$q$,'permission denied','anon cannot run the owner summary');
reset role;

-- cap: 150 per 10 minutes per session
set role anon;
do $$begin for i in 1..160 loop
  insert into public.site_analytics_events(event_type,page_path,session_id) values ('page_view','/shop','44444444-4444-4444-4444-444444444444');
end loop; end$$;
reset role;
select pg_temp.ok((select count(*) from public.site_analytics_events where session_id='44444444-4444-4444-4444-444444444444')=150,'events past 150 in 10 minutes from one visit are dropped quietly');
select pg_temp.ok((select count(*) from public.site_analytics_events where session_id='33333333-3333-3333-3333-333333333333')=1,'other visits are not affected by the cap');

-- ---------- signed-in customer who is not an owner ----------
set request.jwt.claim.sub = 'aaaaaaaa-0000-0000-0000-000000000001';
set role authenticated;
select pg_temp.ok((select count(*) from public.site_analytics_events)=0,'a customer sees no events');
select pg_temp.fails($q$select public.cc_site_traffic(now()-interval '7 days', now())$q$,'owners only','a customer cannot run the owner summary');
reset role;

-- ---------- owner ----------
insert into public.admin_users values ('bbbbbbbb-0000-0000-0000-000000000001');
set request.jwt.claim.sub = 'bbbbbbbb-0000-0000-0000-000000000001';
set role authenticated;
create temp table t as select public.cc_site_traffic(now()-interval '7 days', now()+interval '1 minute') j;
select pg_temp.ok((select (j->'totals'->>'sessions')::int from t)=3,'owner summary counts 3 visits this week (older one left out)');
select pg_temp.ok((select (j->'totals'->>'page_views')::int from t)=152,'owner summary counts page views');
select pg_temp.ok((select (j->'totals'->>'sessions_with_quote_sent')::int from t)=1,'owner summary counts visits that sent a quote');
select pg_temp.ok((select j->'referrers' @> '[{"host":"www.google.com","sessions":1}]' from t),'referrer hosts listed');
select pg_temp.ok((select j->'campaigns' @> '[{"source":"google","campaign":"spring-teams"}]' from t),'campaigns listed');
select pg_temp.ok((select j->'quote_pages' @> '[{"landing":"/areas/port-jefferson","sessions":1}]' from t),'landing page of visits that sent a quote');
select pg_temp.ok((select j->'labels' @> '[{"type":"add_to_cart","label":"Hoodie"}]' from t),'event labels listed');
select pg_temp.ok((select j->'devices' @> '[{"device":"phone","sessions":1}]' from t),'devices listed');
select pg_temp.ok((select jsonb_array_length(j->'daily')>=1 from t),'daily rows');
create temp table t2 as select public.cc_site_traffic(now()-interval '30 days', now()+interval '1 minute') j;
select pg_temp.ok((select (j->'totals'->>'sessions')::int from t2)=4,'30 days includes the older visit');
select pg_temp.fails($q$select public.cc_site_traffic(now(), now()-interval '1 day')$q$,'bad date range','backwards range refused');
select pg_temp.fails($q$select public.cc_site_traffic(now()-interval '900 days', now())$q$,'range too long','very long range refused');
select pg_temp.ok((select count(*) from public.site_analytics_events where referrer_host is not null)=1,'owner can read the new columns');
reset role;

-- ---------- rollback ----------
\i supabase/storefront-migrations/20270101_02_site_traffic_ROLLBACK.sql
create table pg_temp.shape2(what text);
insert into pg_temp.shape2 select 'col '||attname||' '||format_type(atttypid,atttypmod)||' '||attnotnull from pg_attribute where attrelid='public.site_analytics_events'::regclass and attnum>0 and not attisdropped;
insert into pg_temp.shape2 select 'con '||conname||' '||pg_get_constraintdef(oid) from pg_constraint where conrelid='public.site_analytics_events'::regclass;
insert into pg_temp.shape2 select 'pol '||policyname||' '||cmd||' '||coalesce(qual,'')||' '||coalesce(with_check,'')||' '||roles::text from pg_policies where tablename='site_analytics_events';
insert into pg_temp.shape2 select 'grant '||grantee||' '||privilege_type||' '||column_name from information_schema.column_privileges where table_name='site_analytics_events' and grantee in ('anon','authenticated');
insert into pg_temp.shape2 select 'idx '||indexdef from pg_indexes where tablename='site_analytics_events';
select pg_temp.ok(not exists((select what from pg_temp.shape except select what from pg_temp.shape2) union all (select what from pg_temp.shape2 except select what from pg_temp.shape)),'rollback returns the table to the live shape');
select pg_temp.ok((select count(*) from public.site_analytics_events where event_type not in ('page_view','quote_started','design_lab_opened'))=0,'rollback removed new-type events');
select pg_temp.ok((select count(*) from public.site_analytics_events where session_id='11111111-1111-1111-1111-111111111111')=2,'old rows kept through migration and rollback');
select pg_temp.ok(to_regprocedure('public.cc_site_traffic(timestamptz,timestamptz)') is null,'owner summary removed');
\echo 'SITE TRAFFIC: ALL CHECKS PASSED'
\c postgres
drop database traffictest;
