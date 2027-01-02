-- Rollback for 20270102_01_quick_expense.sql. Run only if the owner asks to undo it.
-- Expense rows and receipt photos stay. Only the three new columns (tax, paid with, photo fingerprint),
-- their index, and the bookkeeper's "delete a cancelled snap" rule go. Tax and paid-with values are lost.

begin;

drop policy if exists "expense receipts drop unsaved" on storage.objects;
drop index if exists public.cc_expenses_receipt_hash_idx;
alter table public.cc_expenses
  drop column if exists receipt_hash,
  drop column if exists paid_with,
  drop column if exists tax;

commit;
