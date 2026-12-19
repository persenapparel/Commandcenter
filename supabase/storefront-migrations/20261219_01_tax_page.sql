-- Taxes page (Dec 19, 2026). Additive only; no existing row is changed or removed.
--  1. cc_pricing may hold a 'tax' settings row (rates, income tax set-aside %, Friday split, mileage rate).
--  2. cc_expenses gets more deductible kinds (ink, packaging, samples, mileage) and an optional miles column.
--  3. cc_sale_exclusions: sales the owner leaves out of totals (failed payment, refunded, cancelled, test),
--     each with a required reason. The sale itself is never touched; deleting the row counts it again.
-- Rollback: 20261219_01_tax_page_ROLLBACK.sql
begin;

alter table public.cc_pricing drop constraint if exists cc_pricing_key_check;
alter table public.cc_pricing add constraint cc_pricing_key_check
  check (key in ('settings','job_costs','finance','production','tax'));

alter table public.cc_expenses drop constraint if exists cc_expenses_category_check;
alter table public.cc_expenses add constraint cc_expenses_category_check
  check (category in ('blanks','transfers','ink','supplies','packaging','equipment','shipping','fees','samples','mileage','other'));
alter table public.cc_expenses add column if not exists miles numeric(8,1)
  check (miles is null or (miles > 0 and miles <= 10000));

create table if not exists public.cc_sale_exclusions (
  id uuid primary key default gen_random_uuid(),
  sale_key text not null unique
    check (char_length(sale_key) between 4 and 200 and sale_key ~ '^(christmas|register|website|invoice|manual):[A-Za-z0-9@:._-]+$'),
  reason text not null check (reason in ('failed_payment','refunded','cancelled','test','other')),
  note text check (note is null or char_length(note) <= 300),
  amount numeric(10,2) check (amount is null or (amount >= 0 and amount <= 1000000)),
  sale_day date,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.cc_sale_exclusions enable row level security;
revoke all on public.cc_sale_exclusions from public, anon;
drop policy if exists cc_sale_exclusions_admin_all on public.cc_sale_exclusions;
create policy cc_sale_exclusions_admin_all on public.cc_sale_exclusions
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
grant select, insert, delete on public.cc_sale_exclusions to authenticated;

commit;
