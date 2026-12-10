-- Money page (Dec 11): an owner-only expense log, and a 'finance' settings row for how money is split.
-- Additive only: one new table; the cc_pricing key check is widened to also allow 'finance'.
-- No existing row is changed or removed.
-- Rollback (in this order):
--   delete from public.cc_pricing where key = 'finance';
--   alter table public.cc_pricing drop constraint cc_pricing_key_check;
--   alter table public.cc_pricing add constraint cc_pricing_key_check check (key in ('settings','job_costs'));
--   drop table if exists public.cc_expenses;

create table if not exists public.cc_expenses (
  id uuid primary key default gen_random_uuid(),
  spent_on date not null default current_date,
  amount numeric(10,2) not null check (amount > 0 and amount <= 100000),
  category text not null default 'other'
    check (category in ('blanks','transfers','supplies','equipment','shipping','fees','other')),
  vendor text check (vendor is null or char_length(vendor) <= 120),
  note text check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists cc_expenses_spent_on_idx on public.cc_expenses (spent_on desc);

alter table public.cc_expenses enable row level security;
revoke all on public.cc_expenses from public, anon;
drop policy if exists cc_expenses_admin_all on public.cc_expenses;
create policy cc_expenses_admin_all on public.cc_expenses
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
grant select, insert, update, delete on public.cc_expenses to authenticated;

alter table public.cc_pricing drop constraint if exists cc_pricing_key_check;
alter table public.cc_pricing add constraint cc_pricing_key_check
  check (key in ('settings','job_costs','finance'));
