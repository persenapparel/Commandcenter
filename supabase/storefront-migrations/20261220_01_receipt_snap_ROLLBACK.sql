-- Rollback for 20261220_01_receipt_snap.sql. Run only if the owner asks to undo it.
-- Receipt photos in the bucket are deleted by the first statement. Download any you want to keep first.
-- If Supabase refuses the direct delete from storage.objects, empty the bucket in the dashboard
-- (Storage → expense-receipts → select all → Delete) and run this file again.
-- Expense rows stay; only the five new columns (receipt link, source, who logged it, checked, AI reading) go.

begin;

delete from storage.objects where bucket_id = 'expense-receipts';
drop policy if exists "expense receipts read" on storage.objects;
drop policy if exists "expense receipts add" on storage.objects;
drop policy if exists "expense receipts remove" on storage.objects;
delete from storage.buckets where id = 'expense-receipts';

drop policy if exists cc_expenses_bookkeeper_read on public.cc_expenses;
drop policy if exists cc_expenses_bookkeeper_add on public.cc_expenses;
drop policy if exists cc_expenses_bookkeeper_fix on public.cc_expenses;
drop index if exists public.cc_expenses_unchecked_idx;
alter table public.cc_expenses
  drop column if exists ai_reading,
  drop column if exists checked,
  drop column if exists logged_by,
  drop column if exists source,
  drop column if exists receipt_path;

drop function if exists public.cc_is_bookkeeper();
drop table if exists public.cc_bookkeepers;

commit;
