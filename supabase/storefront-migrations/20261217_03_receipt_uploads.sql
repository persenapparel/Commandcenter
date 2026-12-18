-- Storefront project (icxeuhkqxxhdkfdappio). Dec 17, 2026.
-- Supply receipts: upload a receipt (Ninja Transfers email or PDF, a photo) on the Money or Orders page,
-- and Command Center splits it across the orders it was bought for.
-- 1. cc_expenses gets four columns: receipt_ref (the store's order number, to catch duplicates),
--    receipt_path (the file in private storage), source (manual, upload, or claude) and needs_review
--    (true when Claude entered it, until the owner taps "Looks right").
-- 2. A private storage bucket expense-receipts. Only the owner (is_persen_admin) can read or write it.
-- Rollback: 20261217_03_receipt_uploads_ROLLBACK.sql
begin;

alter table public.cc_expenses add column if not exists receipt_ref  text;
alter table public.cc_expenses add column if not exists receipt_path text;
alter table public.cc_expenses add column if not exists source       text not null default 'manual';
alter table public.cc_expenses add column if not exists needs_review boolean not null default false;

alter table public.cc_expenses drop constraint if exists cc_expenses_receipt_ref_len;
alter table public.cc_expenses add constraint cc_expenses_receipt_ref_len check (receipt_ref is null or length(receipt_ref) <= 80);
alter table public.cc_expenses drop constraint if exists cc_expenses_receipt_path_ok;
alter table public.cc_expenses add constraint cc_expenses_receipt_path_ok
  check (receipt_path is null or (length(receipt_path) <= 200 and receipt_path ~ '^[0-9]{4}-[0-9]{2}/[A-Za-z0-9-]+\.[a-z0-9]{2,5}$'));
alter table public.cc_expenses drop constraint if exists cc_expenses_source_ok;
alter table public.cc_expenses add constraint cc_expenses_source_ok check (source in ('manual', 'upload', 'claude'));
create index if not exists cc_expenses_receipt_ref on public.cc_expenses(receipt_ref) where receipt_ref is not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp', 'text/plain', 'message/rfc822'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists expense_receipts_owner_read   on storage.objects;
drop policy if exists expense_receipts_owner_insert on storage.objects;
drop policy if exists expense_receipts_owner_update on storage.objects;
drop policy if exists expense_receipts_owner_delete on storage.objects;
create policy expense_receipts_owner_read   on storage.objects for select to authenticated using (bucket_id = 'expense-receipts' and public.is_persen_admin());
create policy expense_receipts_owner_insert on storage.objects for insert to authenticated with check (bucket_id = 'expense-receipts' and public.is_persen_admin());
create policy expense_receipts_owner_update on storage.objects for update to authenticated using (bucket_id = 'expense-receipts' and public.is_persen_admin()) with check (bucket_id = 'expense-receipts' and public.is_persen_admin());
create policy expense_receipts_owner_delete on storage.objects for delete to authenticated using (bucket_id = 'expense-receipts' and public.is_persen_admin());

commit;
