-- POS / Christmas shop project (naaqcspvbntzdtwuchrr). Owner texts + emails for new orders.
-- Adds one log table and three owner-only functions. The Christmas checkout, its tables,
-- triggers and its existing emails are NOT changed: these functions only read orders.
-- Rollback: select cron.unschedule('owner-alerts'); drop function public.owner_alerts_recent_christmas();
--   drop function public.owner_alert_check_secret(text); drop function public.owner_alert_storefront_token();
--   drop table public.owner_alerts_log;
create table if not exists public.owner_alerts_log (
  source      text        not null check (source in ('christmas','quote','order')),
  source_id   uuid        not null,
  status      text        not null check (status in ('existing','sending','sent','failed')),
  attempts    integer     not null default 0 check (attempts between 0 and 20),
  last_error  text,
  provider_id text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  primary key (source, source_id)
);
alter table public.owner_alerts_log enable row level security;
revoke all on public.owner_alerts_log from anon, authenticated;
grant all on public.owner_alerts_log to service_role;

-- Christmas orders that existed before today's install are not texted.
insert into public.owner_alerts_log (source, source_id, status)
  select 'christmas', id, 'existing' from holiday_shop.orders
  on conflict do nothing;

create or replace function public.owner_alerts_recent_christmas()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', o.id, 'name', o.contact_name, 'phone', o.phone, 'total', o.total, 'method', o.method,
    'fulfillment', o.fulfillment, 'status', o.status, 'created_at', o.created_at,
    'items', (select coalesce(string_agg(l.name || ' ' || coalesce(l.size,'') || ' x' || l.qty, ', '), '')
              from holiday_shop.lines l where l.order_id = o.id))
    order by o.created_at), '[]'::jsonb)
  from holiday_shop.orders o
  where o.created_at > now() - interval '72 hours';
$$;

create or replace function public.owner_alert_check_secret(p_secret text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(length(p_secret) >= 32 and exists (
    select 1 from vault.decrypted_secrets
    where name = 'owner_alert_worker_secret' and decrypted_secret = p_secret), false);
$$;

create or replace function public.owner_alert_storefront_token()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'owner_alert_storefront_token' limit 1;
$$;

revoke all on function public.owner_alerts_recent_christmas() from public, anon, authenticated;
revoke all on function public.owner_alert_check_secret(text) from public, anon, authenticated;
revoke all on function public.owner_alert_storefront_token() from public, anon, authenticated;
grant execute on function public.owner_alerts_recent_christmas() to service_role;
grant execute on function public.owner_alert_check_secret(text) to service_role;
grant execute on function public.owner_alert_storefront_token() to service_role;
