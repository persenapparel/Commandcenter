#!/usr/bin/env bash
# Only creates an ephemeral local PostgreSQL 17 Docker fixture, never hosted.
set -euo pipefail
cd "$(dirname "$0")/../.."
mode="${1:-full}"
if [[ "$mode" != full && "$mode" != --retail-only ]]; then
 echo "Expected --retail-only or no arguments" >&2
 exit 2
fi
if [[ "$mode" == full ]]; then
 node pos/tests/showroom-preorder-backend-static.test.cjs
 node pos/tests/showroom-inquiry-recovery-static.test.cjs
 node pos/tests/showroom-preorder-batch-static.test.cjs
 node pos/tests/showroom-preorder-pos-payment-static.test.cjs
 node pos/tests/showroom-paid-integration-static.test.cjs
fi
command -v docker >/dev/null || { echo "Docker unavailable; SQL tests not run" >&2; exit 1; }
# Do not accept an external database URL, remote Docker context or image override.
[[ "$(docker context show)" == "default" && -z "${DOCKER_HOST:-}" && -z "${DOCKER_CONTEXT:-}" ]] || {
 echo "Use local default Docker context only" >&2; exit 1;
}
docker image inspect postgres:17 >/dev/null 2>&1 || {
 echo "Local postgres:17 image required; runner will not pull it" >&2; exit 1;
}
tmp="$(mktemp -d)"
cid=""
cleanup(){ if [[ -n "$cid" ]]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf "$tmp"; }
trap cleanup EXIT
cid="$(docker run -d --rm --network none --mount "type=bind,source=$PWD,target=/repo,readonly" \
 -e POSTGRES_DB=pos_test -e POSTGRES_PASSWORD=pos_test_password postgres:17)"
ready=0
for _ in {1..60}; do
 if docker exec "$cid" pg_isready -h 127.0.0.1 -U postgres -d pos_test >/dev/null 2>&1; then ready=1; break; fi
 sleep 1
done
[[ "$ready" == 1 ]] || { echo "Disposable PostgreSQL startup failed" >&2; exit 1; }
psql_local(){ docker exec -i -w /repo "$cid" psql -X -U postgres -d pos_test -v ON_ERROR_STOP=1 "$@"; }
# Exact dependency order from existing POS development checks.
for f in pos/sql-integration-bootstrap.sql inventory/inventory-hub-2026.sql \
 pos/pos-schema-review.sql pos/STAGING-DISPLAY-PAIRING.sql pos/square-live-cart-staging.sql \
 pos/pos-customer-answers-v2.sql pos/pos-customer-answers-tests.sql pos/sql-integration-test.sql \
 pos/epson-t20iv-staging.sql pos/tests/epson-staging-schema-test.sql; do psql_local -f "$f"; done
psql_local -c 'create role service_role nologin'
for f in pos/sql/staging_staff_shift_auth_draft.sql pos/sql/staging_checkout_handoff_bridge_draft.sql \
 pos/sql/staging_staff_authorized_begin_draft.sql pos/tests/staging-handoff-bridge-sql-test.sql \
 pos/sql/staging_staff_shift_checkout_followup_draft.sql pos/sql/staging_staff_cash_finish_draft.sql \
 pos/sql/staging_owner_badge_enrollment_draft.sql pos/tests/staging-owner-self-enrollment-sql-test.sql \
 pos/tests/staging-staff-authorized-begin-sql-test.sql pos/tests/staging-register-scoped-resume-sql-test.sql; do psql_local -f "$f"; done
if [[ "$mode" == --retail-only ]]; then
 # The live Command Center already protects its shared inventory table.
 psql_local -c 'alter table public.stock_items enable row level security'
 psql_local -f pos/sql/retail-production-guest-grants.sql
 psql_local -c "do \$\$
  begin
   if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public' and p.proname in ('pos_customer_cart_preview','pos_customer_view',
       'pos_set_customer_progress','pos_submit_customer','pos_issue_display_pairing')
       and (has_function_privilege('anon',p.oid,'EXECUTE') or has_function_privilege('authenticated',p.oid,'EXECUTE')))
   then raise exception 'Legacy checkout remains callable'; end if;
  end \$\$;"
 blockers="$(psql_local -At -f pos/sql/retail-release-preflight.sql)"
 if [[ -n "$blockers" ]]; then
  printf '%s\n' "$blockers" >&2
  exit 1
 fi
 echo "PASS: retail schema and checkout grants are complete without preorder migrations"
 exit 0
fi
for f in \
 pos/sql/showroom_preorder_backend_20261204_REVIEW_ONLY.sql pos/tests/showroom-preorder-backend-sql-test.sql \
 pos/sql/showroom_inquiry_recovery_20261204_REVIEW_ONLY.sql pos/tests/showroom-inquiry-recovery-sql-test.sql \
 pos/sql/showroom_preorder_batch_20261204_REVIEW_ONLY.sql pos/tests/showroom-preorder-batch-sql-test.sql \
 pos/sql/staging_owner_verified_external_payments_20261118.sql \
 pos/sql/showroom_preorder_pos_payment_20261204_REVIEW_ONLY.sql \
 pos/sql/showroom_paid_settlement_guard_20261204_REVIEW_ONLY.sql \
 pos/sql/showroom_paid_order_sync_ack_20261204_REVIEW_ONLY.sql \
 pos/sql/showroom_paid_receipt_projection_20261204_REVIEW_ONLY.sql pos/tests/showroom-preorder-pos-payment-sql-test.sql; do psql_local -f "$f"; done
psql_local -f pos/sql/showroom_unbound_hold_expiry_20261205_REVIEW_ONLY.sql
psql_local -f pos/tests/showroom-unbound-hold-expiry-sql-test.sql
# Two independent sessions race for the one remaining FAKE incoming unit.
# All data stays inside the throwaway container; no stock_items mutation.
psql_local -c "insert into pos_internal.showroom_incoming_allocations(canonical_variant_id,family,color,size,verified_quantity,verified_by,verified_at,evidence_ref) values('eeeeeeee-1111-4111-8111-eeeeeeeeeeee','hoodie','RACE TEST','RACE TEST',1,'11111111-1111-4111-8111-111111111111',now(),'CI ONLY')"
race(){ psql_local -c "select pos_internal.showroom_reserve_batch('$1','$2','[{\"variant_id\":\"eeeeeeee-1111-4111-8111-eeeeeeeeeeee\",\"qty\":1}]'::jsonb,'pickup')"; }
race online 11111111-aaaa-4aaa-8aaa-111111111111 >"$tmp/online" 2>&1 & a=$!
race pos 22222222-bbbb-4bbb-8bbb-222222222222 >"$tmp/pos" 2>&1 & b=$!
ra=0; rb=0; wait "$a" || ra=$?; wait "$b" || rb=$?
if [[ "$ra" == 0 && "$rb" != 0 ]]; then grep -q 'Incoming allocation exceeded' "$tmp/pos"
elif [[ "$rb" == 0 && "$ra" != 0 ]]; then grep -q 'Incoming allocation exceeded' "$tmp/online"
else cat "$tmp/online" "$tmp/pos"; echo "Expected exactly one reservation winner" >&2; exit 1; fi
[[ "$(psql_local -Atc "select reserved_quantity from pos_internal.showroom_incoming_allocations where canonical_variant_id='eeeeeeee-1111-4111-8111-eeeeeeeeeeee'")" == 1 ]]
[[ "$(psql_local -Atc "select count(*) from pos_internal.showroom_preorder_batches where request_id in ('11111111-aaaa-4aaa-8aaa-111111111111','22222222-bbbb-4bbb-8bbb-222222222222')")" == 1 ]]
echo "PASS: one shared incoming unit, exactly one winning channel"

# Two independent cleanup workers race for ONE abandoned fake POS hold.
# Exactly one may release the allocation; neither can create a sale.
psql_local -c "insert into pos_internal.showroom_incoming_allocations(canonical_variant_id,family,color,size,verified_quantity,verified_by,verified_at,evidence_ref) values('eeeeeeee-2222-4222-8222-eeeeeeeeeeee','crewneck','EXPIRY RACE','TEST M',1,'11111111-1111-4111-8111-111111111111',now(),'CI ONLY')"
psql_local -c "select pos_internal.showroom_reserve_batch('pos','33333333-cccc-4ccc-8ccc-333333333333','[{\"variant_id\":\"eeeeeeee-2222-4222-8222-eeeeeeeeeeee\",\"qty\":1}]'::jsonb,'pickup')"
psql_local -c "update pos_internal.showroom_preorder_batches set expires_at=clock_timestamp()-interval '1 second' where channel='pos' and request_id='33333333-cccc-4ccc-8ccc-333333333333'"
expire_one(){ psql_local -Atc 'select pos_internal.showroom_expire_one_unbound_pos_hold()'; }
expire_one >"$tmp/expiry1" 2>&1 & ea=$!
expire_one >"$tmp/expiry2" 2>&1 & eb=$!
wait "$ea"; wait "$eb"
[[ "$(cat "$tmp/expiry1" "$tmp/expiry2" | sort | tr -d '\n')" == ft ]]
[[ "$(psql_local -Atc "select reserved_quantity from pos_internal.showroom_incoming_allocations where canonical_variant_id='eeeeeeee-2222-4222-8222-eeeeeeeeeeee'")" == 0 ]]
[[ "$(psql_local -Atc "select state from pos_internal.showroom_preorder_batches where channel='pos' and request_id='33333333-cccc-4ccc-8ccc-333333333333'")" == expired ]]
echo "PASS: competing cleanup workers release one abandoned hold exactly once"