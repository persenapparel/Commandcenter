-- REVIEW ONLY: private adapter for existing POS cash/Venmo evidence.
-- Requires the two showroom drafts and existing owner-verified external
-- payment schema. No trigger, public endpoint, or production deployment.
begin;

create table pos_internal.showroom_pos_payment_bindings(
 checkout_id uuid primary key references public.pos_checkouts(id),
 channel text not null default 'pos' check(channel='pos'),
 request_id uuid not null unique,
 register_id uuid not null references public.pos_registers(id),
 owner_id uuid not null references auth.users(id),
 staff_id uuid not null references public.pos_staff_credentials(id),
 shift_id uuid not null references public.pos_staff_shifts(id),
 items jsonb not null,
 bound_at timestamptz not null default now(),
 foreign key(channel,request_id) references pos_internal.showroom_preorder_batches(channel,request_id)
);
alter table pos_internal.showroom_pos_payment_bindings enable row level security;
revoke all on pos_internal.showroom_pos_payment_bindings from public,anon,authenticated,service_role;

-- Server-generated items exclusively for a dedicated preorder checkout.
-- NULL stock_id is essential: existing POS cash and owner Venmo procedures
-- decrement stock_items only for non-null stock_id. Shipping is a separate
-- nonstock line in the existing POS receipt format. Tax config remains gated.
create function pos_internal.showroom_pos_checkout_items(p_request uuid)
 returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_batch pos_internal.showroom_preorder_batches%rowtype; v_items jsonb; v_count integer;
begin
 select * into v_batch from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=p_request for update;
 if not found or v_batch.state<>'held' or v_batch.expires_at<=clock_timestamp()
 then raise exception 'Preorder hold unavailable'; end if;
 select jsonb_agg(jsonb_build_object('stock_id',null,'preorder_variant_id',a.canonical_variant_id,
 'name',case when a.family='hoodie' then 'Christmas Hoodie (preorder)' else 'Christmas Crewneck (preorder)' end,
 'sku','','color',a.color,'size',a.size,'qty',(j->>'qty')::integer,'unit_cents',4500,
 'service','Apparel','taxable',false) order by a.canonical_variant_id),count(*)
 into v_items,v_count from jsonb_array_elements(v_batch.items) j
 join pos_internal.showroom_incoming_allocations a on a.canonical_variant_id=(j->>'variant_id')::uuid
 join pos_internal.showroom_incoming_reservations r on r.allocation_id=a.id
 and r.channel='pos' and r.request_id=p_request and r.released_at is null and r.qty=(j->>'qty')::integer;
 if v_count<>jsonb_array_length(v_batch.items) then raise exception 'Reservation ledger inconsistent'; end if;
 if v_batch.shipping_cents>0 then
  v_items:=v_items||jsonb_build_array(jsonb_build_object('stock_id',null,'name','Preorder shipping',
  'sku','','color','','size','','qty',1,'unit_cents',v_batch.shipping_cents,'service','Other','taxable',false));
 end if;
 return v_items;
end $$;
revoke all on function pos_internal.showroom_pos_checkout_items(uuid) from public,anon,authenticated,service_role;

-- Bind BEFORE payment to the exact canonical checkout produced by a future
-- trusted preorder checkout creator. An arbitrary previously paid retail
-- sale, client-supplied prices, or mixed physical-stock cart cannot bind.
create function pos_internal.showroom_bind_pos_checkout(
 p_shift_id uuid,p_shift_secret text,p_request uuid,p_checkout uuid
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_c public.pos_checkouts%rowtype; v_batch pos_internal.showroom_preorder_batches%rowtype;
 v_staff uuid; v_owner uuid; v_items jsonb; v_existing pos_internal.showroom_pos_payment_bindings%rowtype;
 v_register uuid; v_event uuid;
begin
 select register_id,event_id into v_register,v_event from public.pos_checkouts where id=p_checkout;
 if not found then raise exception 'Preorder checkout unavailable'; end if;
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,v_register,v_event) s;
 select * into v_c from public.pos_checkouts where id=p_checkout and register_id=v_register and owner_id=v_owner
 and event_id is not distinct from v_event for update;
 if not found or v_c.status<>'awaiting_customer'
 or exists(select 1 from public.pos_sales where checkout_id=p_checkout)
 then raise exception 'Preorder checkout unavailable'; end if;
 v_items:=pos_internal.showroom_pos_checkout_items(p_request);
 select * into strict v_batch from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=p_request;
 if v_c.items is distinct from v_items or v_c.total_cents is distinct from v_batch.total_cents
 or v_c.subtotal_cents is distinct from v_batch.total_cents
 or v_c.discount_cents<>0 or v_c.tax_cents<>0 or v_c.discount_bps<>0 or v_c.tax_milli<>0
 then raise exception 'Preorder checkout details changed'; end if;
 insert into pos_internal.showroom_pos_payment_bindings(checkout_id,request_id,register_id,owner_id,staff_id,shift_id,items)
 values(p_checkout,p_request,v_register,v_owner,v_staff,p_shift_id,v_items)
 on conflict(checkout_id) do nothing;
 select * into strict v_existing from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if v_existing.request_id is distinct from p_request or v_existing.shift_id is distinct from p_shift_id
 or v_existing.staff_id is distinct from v_staff or v_existing.owner_id is distinct from v_owner
 or v_existing.register_id is distinct from v_register or v_existing.items is distinct from v_items
 then raise exception 'Preorder checkout binding conflict'; end if;
 return true;
end $$;
revoke all on function pos_internal.showroom_bind_pos_checkout(uuid,text,uuid,uuid)
 from public,anon,authenticated,service_role;

-- Read ONLY authoritative existing POS sale/approval records. Call in the
-- SAME transaction as authorized cash or owner Venmo recording. This is
-- NOT an exposed payment endpoint and is not yet wired into settlement.
-- Existing payment RPCs must be guarded against direct bypass before launch.
create function pos_internal.showroom_finalize_pos_payment(p_checkout uuid)
 returns uuid language plpgsql security invoker set search_path='' as $$
declare v_binding pos_internal.showroom_pos_payment_bindings%rowtype;
 v_c public.pos_checkouts%rowtype; v_sale public.pos_sales%rowtype;
 v_batch pos_internal.showroom_preorder_batches%rowtype;
begin
 select * into v_binding from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if not found then raise exception 'Preorder payment binding unavailable'; end if;
 select * into v_c from public.pos_checkouts where id=p_checkout and owner_id=v_binding.owner_id
 and register_id=v_binding.register_id for update;
 if not found or v_c.status<>'completed' then raise exception 'Verified sale unavailable'; end if;
 select * into strict v_batch from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=v_binding.request_id for update;
 select * into v_sale from public.pos_sales where checkout_id=p_checkout and owner_id=v_binding.owner_id for update;
 if not found or v_sale.created_at<v_binding.bound_at or v_sale.event_id is distinct from v_c.event_id
 or v_c.items is distinct from v_binding.items or v_sale.snapshot->'items' is distinct from v_binding.items
 or v_c.total_cents is distinct from v_batch.total_cents or v_sale.total_cents is distinct from v_batch.total_cents
 or v_sale.subtotal_cents is distinct from v_batch.total_cents
 or v_c.discount_cents<>0 or v_c.tax_cents<>0 or v_sale.discount_cents<>0 or v_sale.tax_cents<>0
 or v_sale.tendered_cents::bigint-v_sale.change_cents is distinct from v_batch.total_cents::bigint
 then raise exception 'Full verified sale unavailable'; end if;
 if v_batch.state='paid' then
  if v_batch.pos_sale_id is distinct from v_sale.id or v_batch.paid_method is distinct from v_sale.payment_method
  then raise exception 'Preorder payment replay conflict'; end if;
  return v_sale.id;
 end if;
 if v_batch.state<>'held' or v_batch.expires_at<=clock_timestamp()
 then raise exception 'Preorder hold no longer active'; end if;
 if not exists(select 1 from public.pos_checkout_handoffs h
 where h.checkout_id=p_checkout and h.register_id=v_binding.register_id
 and h.shift_id=v_binding.shift_id and h.phase='cashier')
 then raise exception 'Original cashier handoff unavailable'; end if;
 if v_sale.payment_method='cash' and v_c.payment_preference='cash' then
  null;
 elsif v_sale.payment_method='venmo' and v_c.payment_preference='venmo_info'
 and v_sale.change_cents=0 and exists(select 1 from public.pos_external_payment_approvals a
 where a.checkout_id=p_checkout and a.sale_id=v_sale.id and a.owner_id=v_binding.owner_id
 and a.approved_by=v_binding.owner_id and a.method='venmo' and a.total_cents=v_batch.total_cents) then
  null;
 else raise exception 'Cash or owner-verified Venmo required'; end if;
 perform pos_internal.showroom_require_full_payment('pos',v_binding.request_id,v_sale.payment_method,
 (v_sale.tendered_cents::bigint-v_sale.change_cents)::integer);
 update pos_internal.showroom_preorder_batches
 set state='paid',paid_at=clock_timestamp(),paid_method=v_sale.payment_method,pos_sale_id=v_sale.id
 where channel='pos' and request_id=v_binding.request_id and state='held';
 if not found then raise exception 'Preorder payment state changed'; end if;
 return v_sale.id;
end $$;
revoke all on function pos_internal.showroom_finalize_pos_payment(uuid)
 from public,anon,authenticated,service_role;
commit;
