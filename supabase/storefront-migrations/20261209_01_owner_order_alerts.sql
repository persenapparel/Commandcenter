-- Storefront project (icxeuhkqxxhdkfdappio). New-order email alerts for the owner.
-- Adds ONE new table and ONE check function. Existing tables, triggers and policies are not changed,
-- so saving a quote or an order cannot be slowed down or blocked by this.
-- Rollback: drop function public.owner_alert_check_secret(text); drop table public.owner_order_alerts;
begin;

create table if not exists public.owner_order_alerts (
  source      text        not null check (source in ('quote','order')),
  source_id   uuid        not null,
  status      text        not null check (status in ('existing','sending','sent','failed')),
  attempts    integer     not null default 0 check (attempts between 0 and 20),
  last_error  text,
  provider_id text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  primary key (source, source_id)
);
comment on table public.owner_order_alerts is 'One row per quote/order the owner was emailed about. No link to the order tables on purpose.';

alter table public.owner_order_alerts enable row level security;
revoke all on public.owner_order_alerts from anon, authenticated;
grant select on public.owner_order_alerts to authenticated;
drop policy if exists owner_order_alerts_admin_read on public.owner_order_alerts;
create policy owner_order_alerts_admin_read on public.owner_order_alerts
  for select to authenticated using (public.is_persen_admin());

-- Everything already received is marked "existing" so the owner is not emailed about old orders.
insert into public.owner_order_alerts (source, source_id, status)
  select 'quote', id, 'existing' from public.quote_requests
  on conflict do nothing;
insert into public.owner_order_alerts (source, source_id, status)
  select 'order', id, 'existing' from public.customer_orders
  on conflict do nothing;

-- Lets the email checker confirm the scheduler's secret without the secret ever leaving the database.
create or replace function public.owner_alert_check_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_secret) >= 32 and exists (
    select 1 from vault.decrypted_secrets
    where name = 'owner_alert_worker_secret' and decrypted_secret = p_secret), false);
$$;
revoke all on function public.owner_alert_check_secret(text) from public, anon, authenticated;
grant execute on function public.owner_alert_check_secret(text) to service_role;

commit;
