-- Command Center Orders: priority (normal / high / rush), needed-by date, outsourced flag and note,
-- and when the order entered its current step (for estimated ready dates). One row per order, any kind.
-- Also lets cc_pricing hold a 'production' row (turnaround days per step, in-house vs outsourced).
-- Additive only: existing orders, invoices and settings are not changed.
-- Rollback:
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
