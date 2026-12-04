// Static contract assertions only, not a PostgreSQL test.
const fs=require('node:fs'), path=require('node:path');
const files={
  "guard": "pos/sql/showroom_paid_settlement_guard_20261204_REVIEW_ONLY.sql",
  "ack": "pos/sql/showroom_paid_order_sync_ack_20261204_REVIEW_ONLY.sql",
  "fixture": "pos/tests/showroom-preorder-pos-payment-sql-test.sql",
  "runner": "pos/tests/run-showroom-preorder-disposable.sh",
  "payment": "pos/sql/showroom_preorder_pos_payment_20261204_REVIEW_ONLY.sql",
  "batch": "pos/sql/showroom_preorder_batch_20261204_REVIEW_ONLY.sql"
};
const checks=[
  [
    "guard",
    "create constraint trigger showroom_preorder_checkout_guard"
  ],
  [
    "guard",
    "create constraint trigger showroom_preorder_sale_guard"
  ],
  [
    "guard",
    "deferrable initially deferred for each row"
  ],
  [
    "guard",
    "Preorder checkout has no binding"
  ],
  [
    "guard",
    "c.items is distinct from b.items"
  ],
  [
    "guard",
    "s.tendered_cents::bigint-s.change_cents is distinct from h.total_cents::bigint"
  ],
  [
    "guard",
    "h.pos_sale_id is distinct from s.id"
  ],
  [
    "guard",
    "o.sale_id is distinct from s.id"
  ],
  [
    "guard",
    "a.approved_by=b.owner_id"
  ],
  [
    "guard",
    "a.total_cents=h.total_cents"
  ],
  [
    "guard",
    "Preorder settlement must finalize atomically"
  ],
  [
    "guard",
    "from public,anon,authenticated,service_role"
  ],
  [
    "ack",
    "command_order_id uuid not null unique"
  ],
  [
    "ack",
    "o.payload is distinct from p_persisted_source_payload"
  ],
  [
    "ack",
    "b.state='paid'"
  ],
  [
    "ack",
    "b.pos_sale_id=p_sale"
  ],
  [
    "ack",
    "on conflict(request_id) do nothing"
  ],
  [
    "ack",
    "a.command_order_id is distinct from p_command_order"
  ],
  [
    "ack",
    "where not exists(select 1 from pos_internal.showroom_paid_order_sync_ack"
  ],
  [
    "ack",
    "enable row level security"
  ],
  [
    "ack",
    "from public,anon,authenticated,service_role"
  ],
  [
    "fixture",
    "perform public.pos_staff_complete_cash(shift,secret,checkout,amount"
  ],
  [
    "fixture",
    "Legacy Venmo fixture did not exercise settlement"
  ],
  [
    "fixture",
    "Legacy sale rollback failed"
  ],
  [
    "fixture",
    "set constraints public.showroom_preorder_checkout_guard, public.showroom_preorder_sale_guard immediate"
  ],
  [
    "fixture",
    "Acknowledged order returned as pending"
  ],
  [
    "fixture",
    "exception when unique_violation then null"
  ],
  [
    "fixture",
    "perform pos_internal.showroom_reserve_batch('online',online_req"
  ],
  [
    "fixture",
    "perform pos_internal.showroom_release_batch('online',online_req,'cancelled')"
  ],
  [
    "fixture",
    "quantity from public.stock_items where id=physical)<>5"
  ],
  [
    "payment",
    "pos_internal.showroom_finalize_pos_payment(p_checkout)"
  ],
  [
    "payment",
    "public.pos_staff_complete_cash("
  ],
  [
    "payment",
    "public.pos_owner_confirm_external_payment("
  ],
  [
    "batch",
    "where channel=p_channel and request_id=p_request for update"
  ],
  [
    "batch",
    "pos_internal.showroom_reserve_incoming(v_line.id,p_channel,p_request,v_line.qty)"
  ],
  [
    "runner",
    "pos/sql/showroom_paid_settlement_guard_20261204_REVIEW_ONLY.sql"
  ],
  [
    "runner",
    "pos/sql/showroom_paid_order_sync_ack_20261204_REVIEW_ONLY.sql"
  ],
  [
    "runner",
    "--network none"
  ],
  [
    "runner",
    "exactly one winning channel"
  ]
];
function run(data,checks){let count=0;for(const [k,needle] of checks){if(!data[k].includes(needle))throw Error(k+": "+needle);count++}for(const k of ["guard","ack"]){if(/\b(?:update|insert into|delete from)\s+public\.(?:stock_items|pos_sales|pos_checkouts)\b/i.test(data[k]))throw Error(k+": unexpected public table write");count++;if(/\bgrant\s+execute\b/i.test(data[k]))throw Error(k+": new execute grant");count++;}return count}
const root=path.resolve(__dirname,'../..');
const data=Object.fromEntries(Object.entries(files).map(([key,file])=>[key,fs.readFileSync(path.join(root,file),'utf8')]));
console.log('PASS: '+run(data,checks)+' static paid-integration assertions');
