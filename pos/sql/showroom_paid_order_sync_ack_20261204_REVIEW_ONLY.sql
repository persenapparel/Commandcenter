-- REVIEW ONLY. Private source-side delivery acknowledgment for the existing
-- transactional paid-order outbox. No destination order is created here.
-- A future trusted consumer must first persist and read back the exact order
-- in Command Center using a unique source request/sale key. Never acknowledge
-- a network response alone; no browser, anon, authenticated or service_role API.
begin;
create table pos_internal.showroom_paid_order_sync_ack(
 request_id uuid primary key references pos_internal.showroom_paid_order_outbox(request_id),
 sale_id uuid not null unique references pos_internal.showroom_paid_order_outbox(sale_id),
 command_order_id uuid not null unique,
 payload_sha256 text not null check(payload_sha256 ~ '^[0-9a-f]{64}$'),
 acknowledged_at timestamptz not null default clock_timestamp()
);
alter table pos_internal.showroom_paid_order_sync_ack enable row level security;
revoke all on pos_internal.showroom_paid_order_sync_ack from public,anon,authenticated,service_role;

-- At-least-once delivery; concurrent consumers MUST use the same destination
-- idempotency key. No deletion or mutation of authoritative outbox entries.
create function pos_internal.showroom_pending_paid_orders(p_limit integer)
returns table(request_id uuid,sale_id uuid,payload jsonb)
language plpgsql security invoker set search_path='' as $$
begin
 if p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid delivery batch limit'; end if;
 return query
 select o.request_id,o.sale_id,o.payload from pos_internal.showroom_paid_order_outbox o
 join pos_internal.showroom_preorder_batches b on b.channel='pos' and b.request_id=o.request_id
  and b.state='paid' and b.pos_sale_id=o.sale_id
 where not exists(select 1 from pos_internal.showroom_paid_order_sync_ack a where a.request_id=o.request_id)
 order by o.created_at,o.request_id limit p_limit;
end $$;
revoke all on function pos_internal.showroom_pending_paid_orders(integer) from public,anon,authenticated,service_role;

create function pos_internal.showroom_ack_paid_order(
 p_request uuid,p_sale uuid,p_command_order uuid,p_persisted_source_payload jsonb
) returns uuid language plpgsql security invoker set search_path='' as $$
declare o pos_internal.showroom_paid_order_outbox%rowtype;
 a pos_internal.showroom_paid_order_sync_ack%rowtype; v_hash text;
begin
 if p_request is null or p_sale is null or p_command_order is null
 or jsonb_typeof(p_persisted_source_payload) is distinct from 'object'
 then raise exception 'Invalid paid order acknowledgment'; end if;
 select * into o from pos_internal.showroom_paid_order_outbox
 where request_id=p_request and sale_id=p_sale for update;
 if not found or o.payload is distinct from p_persisted_source_payload
 then raise exception 'Paid order acknowledgment evidence mismatch'; end if;
 if not exists(select 1 from pos_internal.showroom_preorder_batches b
 where b.channel='pos' and b.request_id=p_request and b.state='paid'
 and b.pos_sale_id=p_sale and b.total_cents::text=o.payload->>'paid_cents'
 and b.paid_method=o.payload->>'method')
 then raise exception 'Paid order evidence unavailable'; end if;
 v_hash:=encode(sha256(convert_to(o.payload::text,'UTF8')),'hex');
 insert into pos_internal.showroom_paid_order_sync_ack(request_id,sale_id,command_order_id,payload_sha256)
 values(p_request,p_sale,p_command_order,v_hash) on conflict(request_id) do nothing;
 select * into strict a from pos_internal.showroom_paid_order_sync_ack where request_id=p_request;
 if a.sale_id is distinct from p_sale or a.command_order_id is distinct from p_command_order
 or a.payload_sha256 is distinct from v_hash
 then raise exception 'Paid order acknowledgment conflict'; end if;
 return a.command_order_id;
end $$;
revoke all on function pos_internal.showroom_ack_paid_order(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
