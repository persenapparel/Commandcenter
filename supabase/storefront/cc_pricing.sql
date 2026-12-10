-- Storefront project (icxeuh…). Owner-only storage for the Command Center Pricing page.
-- Two rows: 'settings' (garments, Ninja DTF rates, India supplier, profit targets) and
-- 'job_costs' ({invoice id: what the job cost}). Customers and the public cannot read or write it.
-- Rollback: drop table if exists public.cc_pricing;  (the page then falls back to saving in the browser)
create table if not exists public.cc_pricing (
  key text primary key check (key in ('settings','job_costs')),
  value jsonb not null default '{}'::jsonb check (pg_column_size(value) <= 500000),
  updated_at timestamptz not null default now()
);
alter table public.cc_pricing enable row level security;
revoke all on public.cc_pricing from public, anon;
drop policy if exists cc_pricing_admin_all on public.cc_pricing;
create policy cc_pricing_admin_all on public.cc_pricing
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
grant select, insert, update on public.cc_pricing to authenticated;
