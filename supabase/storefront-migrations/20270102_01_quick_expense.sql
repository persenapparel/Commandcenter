-- Quick expense logging (Jan 2, 2027). NOT APPLIED ANYWHERE. Needs the owner's approval first.
-- Target: the STOREFRONT Supabase project (icxeuh…), where cc_expenses lives. Needs 20261220_01_receipt_snap.sql
-- (already live since Dec 20).
--
-- What it adds (additive only; nothing existing is dropped, renamed or rewritten):
--   1. cc_expenses.tax: the sales tax on the receipt (part of the total, never more than it). Optional.
--   2. cc_expenses.paid_with: how it was paid (card, cash, Venmo, ...). Optional. A kind only: never a card number.
--   3. cc_expenses.receipt_hash: a fingerprint (SHA-256) of the receipt photo, so the same photo snapped twice
--      is caught before it is read or saved again. Plus an index to look it up.
--   4. A bookkeeper may delete a receipt photo she uploaded herself only while no expense uses it (a snap she
--      cancelled). Photos that belong to a saved expense still can only be deleted by the owner.
--
-- Rollback: supabase/storefront-migrations/20270102_01_quick_expense_ROLLBACK.sql
-- Test: tests/sql/quick_expense_test.sql (local PostgreSQL, no live data).

begin;

alter table public.cc_expenses
  add column if not exists tax numeric(10,2)
    check (tax is null or (tax >= 0 and tax <= amount)),
  add column if not exists paid_with text
    check (paid_with is null or paid_with in ('card','cash','venmo','paypal','cashapp','zelle','check','bank','other')),
  add column if not exists receipt_hash text
    check (receipt_hash is null or receipt_hash ~ '^[0-9a-f]{64}$');
create index if not exists cc_expenses_receipt_hash_idx on public.cc_expenses (receipt_hash) where receipt_hash is not null;

drop policy if exists "expense receipts drop unsaved" on storage.objects;
create policy "expense receipts drop unsaved" on storage.objects for delete to authenticated
  using (
    bucket_id = 'expense-receipts'
    and public.cc_is_bookkeeper()
    and name like ((select auth.uid())::text || '/%')
    and not exists (select 1 from public.cc_expenses e where e.receipt_path = objects.name)
  );

commit;
