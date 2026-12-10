-- Customer hub (Dec 10): one customer page with account link, progress, notes and files.
-- Additive only: no table is dropped or renamed, existing rows keep their data.
-- Rollback (in this order):
--   drop table if exists public.customer_files;
--   delete from storage.objects where bucket_id='customer-files'; delete from storage.buckets where id='customer-files';
--   drop policy if exists "customer hub files read" on storage.objects; (and the other three "customer hub files" policies)
--   drop policy if exists "owner activities update" on public.customer_activities;
--   drop policy if exists "owner activities delete" on public.customer_activities;
--   alter table public.customer_contacts drop column if exists account_user_id, drop column if exists stage, drop column if exists address;

-- 1. Each customer record can be linked to its login account, and has a progress stage.
alter table public.customer_contacts
  add column if not exists account_user_id uuid references auth.users(id) on delete set null,
  add column if not exists stage text not null default 'new',
  add column if not exists address text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname='customer_contacts_stage_check') then
    alter table public.customer_contacts add constraint customer_contacts_stage_check
      check (stage in ('new','quoted','approved','in_production','ready','completed','on_hold'));
  end if;
end $$;
create unique index if not exists customer_contacts_account_user_id_key
  on public.customer_contacts(account_user_id) where account_user_id is not null;
-- Link existing customers to the account with the same email (one account per customer).
update public.customer_contacts c set account_user_id=u.id
  from auth.users u
 where c.account_user_id is null and c.email is not null and lower(u.email)=lower(c.email)
   and not exists (select 1 from public.customer_contacts o where o.account_user_id=u.id);

-- 2. Notes (customer_activities) can be corrected or removed by the owner.
drop policy if exists "owner activities update" on public.customer_activities;
create policy "owner activities update" on public.customer_activities for update to authenticated
  using (public.is_persen_admin()) with check (public.is_persen_admin());
drop policy if exists "owner activities delete" on public.customer_activities;
create policy "owner activities delete" on public.customer_activities for delete to authenticated
  using (public.is_persen_admin());

-- 3. Private files per customer (artwork, mockups, signed forms). Owner/staff only.
create table if not exists public.customer_files (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.customer_contacts(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (length(file_name) between 1 and 200),
  content_type text,
  size_bytes bigint check (size_bytes is null or size_bytes between 0 and 26214400),
  note text check (note is null or length(note)<=500),
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists customer_files_contact_idx on public.customer_files(contact_id, created_at desc);
alter table public.customer_files enable row level security;
drop policy if exists "customer hub files rows" on public.customer_files;
create policy "customer hub files rows" on public.customer_files for all to authenticated
  using (public.is_persen_admin()) with check (public.is_persen_admin());

insert into storage.buckets (id, name, public, file_size_limit)
values ('customer-files','customer-files', false, 26214400)
on conflict (id) do update set public=false, file_size_limit=26214400;
drop policy if exists "customer hub files read" on storage.objects;
create policy "customer hub files read" on storage.objects for select to authenticated
  using (bucket_id='customer-files' and public.is_persen_admin());
drop policy if exists "customer hub files add" on storage.objects;
create policy "customer hub files add" on storage.objects for insert to authenticated
  with check (bucket_id='customer-files' and public.is_persen_admin());
drop policy if exists "customer hub files change" on storage.objects;
create policy "customer hub files change" on storage.objects for update to authenticated
  using (bucket_id='customer-files' and public.is_persen_admin()) with check (bucket_id='customer-files' and public.is_persen_admin());
drop policy if exists "customer hub files remove" on storage.objects;
create policy "customer hub files remove" on storage.objects for delete to authenticated
  using (bucket_id='customer-files' and public.is_persen_admin());
