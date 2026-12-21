-- Rollback for 20261221_01_payment_tips.sql (storefront project).
-- Removes the tip function and the tips table. Payments recorded with a tip stay as ordinary
-- payments; only the tip amounts are lost, so read them first if any were recorded:
--   select * from public.cc_invoice_tips;
-- Nothing else was changed by the migration, so nothing else needs restoring.
begin;
drop function if exists public.cc_record_payment_tip(uuid, numeric, numeric, text, date, text);
drop table if exists public.cc_invoice_tips;
commit;
