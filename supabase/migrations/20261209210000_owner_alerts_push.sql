-- POS / Christmas shop project. Phone alerts through the free ntfy app.
-- The channel ("topic") name is random and kept in the vault; anyone who knew it could read the
-- alerts, so alerts carry no customer phone numbers or emails. Rollback: drop function public.owner_alert_push_topic();
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'owner_alert_push_topic') then
    perform vault.create_secret('persen-orders-' || encode(extensions.gen_random_bytes(10), 'hex'), 'owner_alert_push_topic', 'ntfy topic for owner order alerts');
  end if;
end $$;
create or replace function public.owner_alert_push_topic()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'owner_alert_push_topic' limit 1;
$$;
revoke all on function public.owner_alert_push_topic() from public, anon, authenticated;
grant execute on function public.owner_alert_push_topic() to service_role;
