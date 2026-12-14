-- Command Center: link an expense (blanks, transfers, ...) to the orders it was used for, with how many
-- and how much, so each order shows its real cost and profit. Owner approved Dec 14, 2026.
-- Additive only: one new table. Existing expenses and orders are not changed.
-- Rollback: drop table public.cc_expense_links;
create table if not exists public.cc_expense_links (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.cc_expenses(id) on delete cascade,
  order_kind text not null check (order_kind in ('invoice','website','manual','regorder','christmas','register')),
  order_ref text not null check (char_length(order_ref) between 1 and 80),
  order_label text not null default '' check (char_length(order_label) <= 200),
  item_type text not null check (item_type in ('blanks','transfers','supplies','shipping','other')),
  quantity integer not null default 0 check (quantity between 0 and 100000),
  cost numeric(12,2) not null check (cost >= 0 and cost <= 100000),
  created_at timestamptz not null default now()
);
create index if not exists cc_expense_links_expense on public.cc_expense_links (expense_id);
create index if not exists cc_expense_links_order on public.cc_expense_links (order_kind, order_ref);
alter table public.cc_expense_links enable row level security;
drop policy if exists "owner manages expense links" on public.cc_expense_links;
create policy "owner manages expense links" on public.cc_expense_links for all to authenticated
  using (public.is_persen_admin()) with check (public.is_persen_admin());
revoke all on public.cc_expense_links from anon;
grant select, insert, update, delete on public.cc_expense_links to authenticated;
