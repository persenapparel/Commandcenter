-- REVIEW ONLY. POS source DB, after the paid order acknowledgment migration.
-- Trusted server receipt reader only. Never callable by guest, cashier, or public API.
-- No payment, reservation, order, print, or email side effect.
begin;
create function pos_internal.showroom_acknowledged_receipt(p_request uuid)
returns table(order_id uuid,order_number text,receipt_id text,created_at timestamptz,payload jsonb)
language sql stable security invoker set search_path='' as $$
 select a.command_order_id,
        'CP-'||upper(a.command_order_id::text),
        'CPR-'||upper(o.sale_id::text),
        o.created_at,o.payload
 from pos_internal.showroom_paid_order_outbox o
 join pos_internal.showroom_paid_order_sync_ack a on a.request_id=o.request_id and a.sale_id=o.sale_id
 join pos_internal.showroom_preorder_batches b on b.channel='pos' and b.request_id=o.request_id
  and b.state='paid' and b.pos_sale_id=o.sale_id
 where o.request_id=p_request
  and a.payload_sha256=encode(sha256(convert_to(o.payload::text,'UTF8')),'hex')
  and o.payload->>'schema_version'='1' and o.payload->>'channel'='pos'
  and o.payload->>'request_id'=o.request_id::text and o.payload->>'sale_id'=o.sale_id::text
  and b.total_cents>0 and b.total_cents::text=o.payload->>'total_cents'
  and b.total_cents::text=o.payload->>'paid_cents'
  and b.paid_method in ('cash','venmo') and b.paid_method=o.payload->>'method'
$$;
revoke all on function pos_internal.showroom_acknowledged_receipt(uuid) from public,anon,authenticated,service_role;
commit;
