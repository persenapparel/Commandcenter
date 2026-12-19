-- Undo 20261219_01_tax_page.sql. Run only if nothing needs the new kinds: expenses saved as ink, packaging,
-- samples or mileage must be changed to another kind first, or the category check below will fail.
begin;
drop table if exists public.cc_sale_exclusions;
alter table public.cc_expenses drop column if exists miles;
alter table public.cc_expenses drop constraint if exists cc_expenses_category_check;
alter table public.cc_expenses add constraint cc_expenses_category_check
  check (category in ('blanks','transfers','supplies','equipment','shipping','fees','other'));
delete from public.cc_pricing where key = 'tax';
alter table public.cc_pricing drop constraint if exists cc_pricing_key_check;
alter table public.cc_pricing add constraint cc_pricing_key_check
  check (key in ('settings','job_costs','finance','production'));
commit;
