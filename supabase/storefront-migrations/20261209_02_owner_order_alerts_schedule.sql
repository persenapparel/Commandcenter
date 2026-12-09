-- Storefront project (icxeuhkqxxhdkfdappio). Runs the owner-order-alerts checker every 2 minutes.
-- Run ONLY after the owner-order-alerts edge function is deployed.
-- The secret is generated inside the database and never printed.
-- Pause:    select cron.unschedule('owner-order-alerts');
-- Rollback: pause, then delete from vault.secrets where name = 'owner_alert_worker_secret';
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'owner_alert_worker_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'owner_alert_worker_secret',
      'Shared by pg_cron and the owner-order-alerts edge function');
  end if;
end $$;

select cron.schedule('owner-order-alerts', '*/2 * * * *', $job$
  select net.http_post(
    url := 'https://icxeuhkqxxhdkfdappio.supabase.co/functions/v1/owner-order-alerts',
    headers := jsonb_build_object('content-type', 'application/json',
      'x-owner-alert-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'owner_alert_worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000);
$job$);
