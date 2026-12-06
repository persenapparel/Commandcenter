#!/usr/bin/env bash
# Emit the one-time retail transaction. Existing Command Center inventory
# tables and policies are prerequisites and are not replaced.
set -euo pipefail
cd "$(dirname "$0")/../.."
cat <<'SQL'
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regclass('public.pos_registers') is not null
     or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public' and left(p.proname,4)='pos_') then
    raise exception 'Retail setup requires a database without previous POS tables or functions';
  end if;
  if not exists(select 1 from pg_class where oid=to_regclass('public.stock_items') and relrowsecurity)
     or to_regclass('public.inventory_event_profiles') is null
     or to_regprocedure('public.is_persen_admin()') is null then
    raise exception 'Required Command Center inventory or owner authorization is unavailable';
  end if;
end $$;
SQL
for path in \
  pos/pos-schema-review.sql \
  pos/STAGING-DISPLAY-PAIRING.sql \
  pos/square-live-cart-staging.sql \
  pos/pos-customer-answers-v2.sql \
  pos/epson-t20iv-staging.sql \
  pos/sql/staging_staff_shift_auth_draft.sql \
  pos/sql/staging_checkout_handoff_bridge_draft.sql \
  pos/sql/staging_staff_authorized_begin_draft.sql \
  pos/sql/staging_staff_shift_checkout_followup_draft.sql \
  pos/sql/staging_staff_cash_finish_draft.sql \
  pos/sql/staging_owner_badge_enrollment_draft.sql \
  pos/sql/retail-production-guest-grants.sql; do
  printf '\n-- %s\n' "$path"
  cat "$path"
  printf '\n'
done
cat <<'SQL'
do $$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and left(p.proname,4)='pos_'
      and has_function_privilege('anon',p.oid,'EXECUTE'))
  then raise exception 'Anonymous POS execution remains enabled'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('pos_customer_cart_preview','pos_customer_view',
      'pos_set_customer_progress','pos_submit_customer','pos_submit_customer_v2','pos_issue_display_pairing')
      and has_function_privilege('authenticated',p.oid,'EXECUTE'))
  then raise exception 'Legacy checkout remains callable'; end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('pos_handoff_guest_view','pos_handoff_guest_submit')
      and (has_function_privilege('authenticated',p.oid,'EXECUTE')
        or not has_function_privilege('service_role',p.oid,'EXECUTE')))
  then raise exception 'Guest RPC permissions do not match the isolated checkout policy'; end if;
end $$;
commit;
SQL
