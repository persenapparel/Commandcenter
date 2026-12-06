-- Apply to the live POS and the live Command Center projects. Provision the
-- matching pos_live_estimate_destination Vault secret separately in each.
create or replace function public.pos_estimate_destination_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = 'pos_live_estimate_destination'
$$;

revoke all on function public.pos_estimate_destination_key() from public, anon, authenticated;
grant execute on function public.pos_estimate_destination_key() to service_role;
