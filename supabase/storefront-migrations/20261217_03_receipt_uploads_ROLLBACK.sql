-- Rollback for 20261217_03_receipt_uploads.sql. Removes the receipt columns and the storage policies.
-- The bucket is kept (it may hold receipt files); delete it from the Supabase dashboard if it should go.
begin;
drop policy if exists expense_receipts_owner_read   on storage.objects;
drop policy if exists expense_receipts_owner_insert on storage.objects;
drop policy if exists expense_receipts_owner_update on storage.objects;
drop policy if exists expense_receipts_owner_delete on storage.objects;
drop index if exists public.cc_expenses_receipt_ref;
alter table public.cc_expenses drop constraint if exists cc_expenses_receipt_ref_len;
alter table public.cc_expenses drop constraint if exists cc_expenses_receipt_path_ok;
alter table public.cc_expenses drop constraint if exists cc_expenses_source_ok;
alter table public.cc_expenses drop column if exists needs_review;
alter table public.cc_expenses drop column if exists source;
alter table public.cc_expenses drop column if exists receipt_path;
alter table public.cc_expenses drop column if exists receipt_ref;
commit;
