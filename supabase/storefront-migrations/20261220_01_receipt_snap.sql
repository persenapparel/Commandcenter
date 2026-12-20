-- Snap a receipt (makeover phase 1, Dec 20). NOT APPLIED ANYWHERE. Needs the owner's approval first.
-- Target: the STOREFRONT Supabase project (icxeuh…), where cc_expenses and admin_users live.
--
-- What it adds (additive only; nothing existing is dropped, renamed or rewritten):
--   1. cc_bookkeepers: logins that may keep the books (Ruth). They are NOT owners: every other
--      table still checks admin_users, so a bookkeeper sees nothing but the expense log.
--   2. cc_is_bookkeeper(): lets the dashboard ask "is this login a bookkeeper?".
--   3. Five new columns on cc_expenses: receipt_path, source, logged_by, checked, ai_reading.
--      Existing rows get source 'manual' and checked true, so nothing changes for them.
--   4. Bookkeeper rules on cc_expenses: read every expense, add new ones, and change only the
--      ones still waiting for the owner's check. A bookkeeper can never mark an expense as checked
--      and can never delete one.
--   5. A private storage bucket 'expense-receipts' (10 MB, JPEG/PNG/WebP/PDF) for receipt photos.
--      Owners and bookkeepers can add and view; only owners can delete.
--
-- Rollback: supabase/storefront-migrations/20261220_01_receipt_snap_ROLLBACK.sql
-- Test: tests/sql/receipt_snap_test.sql (local PostgreSQL, no live data).

begin;

create table if not exists public.cc_bookkeepers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  label text not null default 'Bookkeeper' check (char_length(label) between 1 and 60),
  added_at timestamptz not null default now()
);
alter table public.cc_bookkeepers enable row level security;
revoke all on public.cc_bookkeepers from public, anon;
grant select, insert, update, delete on public.cc_bookkeepers to authenticated;
drop policy if exists cc_bookkeepers_admin_all on public.cc_bookkeepers;
create policy cc_bookkeepers_admin_all on public.cc_bookkeepers
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())))
  with check (exists (select 1 from public.admin_users a where a.user_id = (select auth.uid())));
drop policy if exists cc_bookkeepers_self_read on public.cc_bookkeepers;
create policy cc_bookkeepers_self_read on public.cc_bookkeepers
  for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.cc_is_bookkeeper()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.cc_bookkeepers b where b.user_id = (select auth.uid()));
$$;
revoke execute on function public.cc_is_bookkeeper() from public, anon;
grant execute on function public.cc_is_bookkeeper() to authenticated;

alter table public.cc_expenses
  add column if not exists receipt_path text
    check (receipt_path is null or receipt_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[A-Za-z0-9._-]{1,120}$'),
  add column if not exists source text not null default 'manual'
    check (source in ('manual', 'receipt', 'email')),
  add column if not exists logged_by uuid default auth.uid(),
  add column if not exists checked boolean not null default true,
  add column if not exists ai_reading jsonb
    check (ai_reading is null or (jsonb_typeof(ai_reading) = 'object' and pg_column_size(ai_reading) <= 20000));
create index if not exists cc_expenses_unchecked_idx on public.cc_expenses (spent_on desc) where not checked;

drop policy if exists cc_expenses_bookkeeper_read on public.cc_expenses;
create policy cc_expenses_bookkeeper_read on public.cc_expenses
  for select to authenticated using (public.cc_is_bookkeeper());
drop policy if exists cc_expenses_bookkeeper_add on public.cc_expenses;
create policy cc_expenses_bookkeeper_add on public.cc_expenses
  for insert to authenticated
  with check (public.cc_is_bookkeeper() and checked = false and logged_by = (select auth.uid()));
drop policy if exists cc_expenses_bookkeeper_fix on public.cc_expenses;
create policy cc_expenses_bookkeeper_fix on public.cc_expenses
  for update to authenticated
  using (public.cc_is_bookkeeper() and checked = false)
  with check (public.cc_is_bookkeeper() and checked = false);
-- No bookkeeper delete policy: only owners (cc_expenses_admin_all) can delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

drop policy if exists "expense receipts read" on storage.objects;
create policy "expense receipts read" on storage.objects for select to authenticated
  using (bucket_id = 'expense-receipts' and (public.is_persen_admin() or public.cc_is_bookkeeper()));
drop policy if exists "expense receipts add" on storage.objects;
create policy "expense receipts add" on storage.objects for insert to authenticated
  with check (bucket_id = 'expense-receipts' and (public.is_persen_admin() or public.cc_is_bookkeeper()));
drop policy if exists "expense receipts remove" on storage.objects;
create policy "expense receipts remove" on storage.objects for delete to authenticated
  using (bucket_id = 'expense-receipts' and public.is_persen_admin());

commit;
