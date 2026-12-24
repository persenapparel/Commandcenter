-- Local test for supabase/storefront-migrations/20261223_01_quote_artwork.sql (no live data, no Supabase).
-- Run from the repository root:  psql -X -v ON_ERROR_STOP=1 -f tests/sql/quote_artwork_test.sql
-- Builds a throwaway database with stand-ins for Supabase's auth and storage schemas, applies the
-- migration twice, checks who can add, read and delete quote pictures, then runs the rollback.
-- The last line prints "QUOTE ARTWORK: ALL CHECKS PASSED".
\set ON_ERROR_STOP 1
drop database if exists quote_artwork_test;
create database quote_artwork_test;
\c quote_artwork_test
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
end$$;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
create schema storage;
create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text, owner uuid default auth.uid());
-- Same as Supabase's storage.foldername: the folders of a path, without the file name.
create function storage.foldername(name text) returns text[] language plpgsql immutable as $$
declare _parts text[]; begin select string_to_array(name, '/') into _parts; return _parts[1:array_length(_parts,1)-1]; end $$;
alter table storage.objects enable row level security;
grant usage on schema storage to anon, authenticated; grant select, insert, update, delete on storage.objects to anon, authenticated;
grant execute on function storage.foldername(text) to anon, authenticated;
create table public.admin_users(user_id uuid primary key);
create function public.is_persen_admin() returns boolean language sql stable security definer set search_path to '' as $$
 select exists (select 1 from public.admin_users where user_id = (select auth.uid()));$$;
grant execute on function public.is_persen_admin() to anon, authenticated;
insert into public.admin_users values ('11111111-1111-4111-8111-111111111111');
-- Existing customer-files bucket and policy, as live, to prove the new policies leave it alone.
insert into storage.buckets values ('customer-files','customer-files',false,26214400,null);
create policy "customer hub files read" on storage.objects for select to authenticated using (bucket_id='customer-files' and public.is_persen_admin());
create policy "customer hub files add" on storage.objects for insert to authenticated with check (bucket_id='customer-files' and public.is_persen_admin());
insert into storage.objects(bucket_id,name,owner) values ('customer-files','private/contract.pdf',null);

\i supabase/storefront-migrations/20261223_01_quote_artwork.sql
\i supabase/storefront-migrations/20261223_01_quote_artwork.sql

create function pg_temp.blocked(label text, stmt text) returns text language plpgsql as $$
declare n bigint; begin
  begin execute stmt; get diagnostics n = row_count;
  exception when others then return label || ': blocked'; end;
  if n = 0 then return label || ': blocked (no rows)'; end if;
  raise exception 'FAILED % : statement was allowed', label;
end $$;
create function pg_temp.check(label text, ok boolean) returns text language plpgsql as $$
begin if ok is not true then raise exception 'FAILED %', label; end if; return label || ': ok'; end $$;
create function pg_temp.changes(label text, stmt text) returns text language plpgsql as $$
declare n bigint; begin execute stmt; get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAILED % : changed % rows', label, n; end if; return label || ': ok'; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

select pg_temp.check('B1 bucket is private, images only, 5 MB', (select not public and file_size_limit=5242880 and allowed_mime_types=array['image/png','image/jpeg','image/webp'] from storage.buckets where id='quote-artwork'));
select pg_temp.check('B2 migration twice leaves one bucket', (select count(*) from storage.buckets where id='quote-artwork')=1);

-- Customer A
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.changes('A1 customer adds a preview to their own folder', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','22222222-2222-4222-8222-222222222222/q1/1-front-preview.png')$q$);
select pg_temp.changes('A2 customer adds a logo (webp)', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','22222222-2222-4222-8222-222222222222/q1/1-front-art-1.webp')$q$);
select pg_temp.blocked('A3 customer adding to someone else''s folder', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','33333333-3333-4333-8333-333333333333/q1/x.png')$q$);
select pg_temp.blocked('A4 customer adding to the top of the bucket', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','loose.png')$q$);
select pg_temp.blocked('A5 customer adding a non-picture file name', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','22222222-2222-4222-8222-222222222222/q1/page.svg')$q$);
select pg_temp.blocked('A6 customer adding to customer-files', $q$insert into storage.objects(bucket_id,name) values ('customer-files','22222222-2222-4222-8222-222222222222/x.png')$q$);
select pg_temp.check('A7 customer sees only their own 2 pictures', (select count(*) from storage.objects)=2);
select pg_temp.blocked('A8 customer renaming a picture', $q$update storage.objects set name='22222222-2222-4222-8222-222222222222/q1/renamed.png' where bucket_id='quote-artwork'$q$);
select pg_temp.blocked('A9 customer deleting a picture', $q$delete from storage.objects where bucket_id='quote-artwork'$q$);

-- Customer B
select set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',false);
select pg_temp.check('C1 another customer sees none of A''s pictures', (select count(*) from storage.objects)=0);
select pg_temp.changes('C2 another customer adds to their own folder', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','33333333-3333-4333-8333-333333333333/q2/1-back-preview.jpg')$q$);

-- Signed out
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select pg_temp.check('N1 signed-out visitor sees nothing', (select count(*) from storage.objects)=0);
select pg_temp.blocked('N2 signed-out visitor uploading', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','x/y.png')$q$);

-- Owner
reset role; set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select pg_temp.check('O1 owner sees every quote picture', (select count(*) from storage.objects where bucket_id='quote-artwork')=3);
select pg_temp.check('O2 owner still sees customer-files', (select count(*) from storage.objects where bucket_id='customer-files')=1);
select pg_temp.changes('O3 owner deletes one quote picture', $q$delete from storage.objects where name='33333333-3333-4333-8333-333333333333/q2/1-back-preview.jpg'$q$);
reset role;

\i supabase/storefront-migrations/20261223_01_quote_artwork_ROLLBACK.sql
select pg_temp.check('R1 rollback removes the three policies', not exists (select 1 from pg_policies where policyname like 'quote artwork%'));
select pg_temp.check('R2 rollback keeps uploaded pictures', (select count(*) from storage.objects where bucket_id='quote-artwork')=2);
select pg_temp.check('R3 rollback leaves customer-files policies', (select count(*) from pg_policies where policyname like 'customer hub files%')=2);
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select pg_temp.blocked('R4 after rollback customers can no longer upload', $q$insert into storage.objects(bucket_id,name) values ('quote-artwork','22222222-2222-4222-8222-222222222222/q3/x.png')$q$);
reset role;
\echo QUOTE ARTWORK: ALL CHECKS PASSED
