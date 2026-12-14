-- Command Center Orders: priority (normal / high / rush), needed-by date, outsourced flag and note,
-- when the order entered its current step (for estimated ready dates), work progress (pieces done,
-- checklist steps) and notes / customer updates. One row per order, any kind.
-- Exact expenses: cc_expense_items holds what is on a receipt (name, type, how many, cost each);
-- cc_expense_links rows can point at the item they come from.
-- Also lets cc_pricing hold a 'production' row (turnaround days per step, in-house vs outsourced).
-- Additive only: existing orders, invoices, expenses and settings are not changed.
-- Rollback:
--   alter table public.cc_expense_links drop column if exists item_id;
--   drop table public.cc_expense_items;
--   drop table public.cc_order_meta;
--   delete from public.cc_pricing where key = 'production';
--   alter table public.cc_pricing drop constraint cc_pricing_key_check;
--   alter table public.cc_pricing add constraint cc_pricing_key_check check (key in ('settings','job_costs','finance'));
create table if not exists public.cc_order_meta (
  order_kind text not null check (order_kind in ('invoice','website','manual','regorder','christmas','register')),
  order_ref text not null check (char_length(order_ref) between 1 and 80),
  priority text not null default 'normal' check (priority in ('normal','high','rush')),
  needed_by date,
  outsourced boolean not null default false,
  outsource_note text check (outsource_note is null or char_length(outsource_note) <= 200),
  stage text check (stage is null or stage in ('new','making','ready','done','cancelled')),
  stage_at timestamptz,
  progress jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object' and pg_column_size(progress) <= 100000),
  notes jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array' and pg_column_size(notes) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (order_kind, order_ref)
);
alter table public.cc_order_meta enable row level security;
drop policy if exists "owner manages order meta" on public.cc_order_meta;
create policy "owner manages order meta" on public.cc_order_meta for all to authenticated
  using (public.is_persen_admin()) with check (public.is_persen_admin());
revoke all on public.cc_order_meta from anon;
grant select, insert, update, delete on public.cc_order_meta to authenticated;

alter table public.cc_pricing drop constraint if exists cc_pricing_key_check;
alter table public.cc_pricing add constraint cc_pricing_key_check
  check (key in ('settings','job_costs','finance','production'));

create table if not exists public.cc_expense_items (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references public.cc_expenses(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  item_type text not null check (item_type in ('blanks','transfers','supplies','shipping','other')),
  quantity integer not null check (quantity between 1 and 100000),
  unit_cost numeric(12,4) not null check (unit_cost >= 0 and unit_cost <= 100000),
  sort integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists cc_expense_items_expense on public.cc_expense_items (expense_id);
alter table public.cc_expense_items enable row level security;
drop policy if exists "owner manages expense items" on public.cc_expense_items;
create policy "owner manages expense items" on public.cc_expense_items for all to authenticated
  using (public.is_persen_admin()) with check (public.is_persen_admin());
revoke all on public.cc_expense_items from anon;
grant select, insert, update, delete on public.cc_expense_items to authenticated;

alter table public.cc_expense_links add column if not exists item_id uuid references public.cc_expense_items(id) on delete cascade;
create index if not exists cc_expense_links_item on public.cc_expense_links (item_id);
