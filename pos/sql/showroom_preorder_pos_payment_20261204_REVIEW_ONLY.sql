-- REVIEW ONLY: private adapter for existing POS cash/Venmo evidence.
-- Requires the two showroom drafts and existing owner-verified external
-- payment schema. No trigger, public endpoint, or production deployment.
begin;

-- Private order staging; never an inquiry or paid order by itself. Customer
-- fields are normalized once, frozen to the exact POS request and not exposed.
create table pos_internal.showroom_pos_order_details(
 request_id uuid primary key,
 channel text not null default 'pos' check(channel='pos'),
 owner_id uuid not null references auth.users(id),
 register_id uuid not null references public.pos_registers(id),
 staff_id uuid not null references public.pos_staff_credentials(id),
 shift_id uuid not null references public.pos_staff_shifts(id),
 event_id uuid references public.pos_events(id),
 payload jsonb not null,
 created_at timestamptz not null default now(),
 foreign key(channel,request_id) references pos_internal.showroom_preorder_batches(channel,request_id)
);
alter table pos_internal.showroom_pos_order_details enable row level security;
revoke all on pos_internal.showroom_pos_order_details from public,anon,authenticated,service_role;

-- Transactional integration outbox. Not a Command Center order until an
-- authorized cross-project consumer validates and records this exact sale.
create table pos_internal.showroom_paid_order_outbox(
 request_id uuid primary key references pos_internal.showroom_pos_order_details(request_id),
 sale_id uuid not null unique references public.pos_sales(id),
 payload jsonb not null,
 created_at timestamptz not null default now()
);
alter table pos_internal.showroom_paid_order_outbox enable row level security;
revoke all on pos_internal.showroom_paid_order_outbox from public,anon,authenticated,service_role;

create function pos_internal.showroom_stage_pos_order(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_request uuid,p_event uuid,p_details jsonb
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_batch pos_internal.showroom_preorder_batches%rowtype;
 v_old pos_internal.showroom_pos_order_details%rowtype; v_payload jsonb; v_address jsonb;
 v_name text; v_email text; v_phone text; v_street text; v_city text; v_state text; v_zip text; v_country text;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,p_event) s;
 select * into v_batch from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=p_request for update;
 if not found or v_batch.state<>'held' or v_batch.expires_at<=clock_timestamp()
 then raise exception 'Preorder hold unavailable'; end if;
 if jsonb_typeof(p_details) is distinct from 'object' or pg_column_size(p_details)>4000
 then raise exception 'Invalid order details'; end if;
 if exists(select 1 from jsonb_each(p_details) d where
 d.key not in ('name','email','phone','street','city','state','zip','country')
 or jsonb_typeof(d.value) not in ('string','null'))
 then raise exception 'Invalid order details'; end if;
 v_name:=btrim(coalesce(p_details->>'name',''));v_email:=lower(btrim(coalesce(p_details->>'email','')));
 v_phone:=btrim(coalesce(p_details->>'phone',''));
 if length(v_name) not between 2 and 120 or v_name ~ '[[:cntrl:]]'
 or length(v_email) not between 3 and 254 or v_email ~ '[[:cntrl:]]'
 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
 or length(v_phone)>32 or v_phone !~ '^[+0-9 ().-]+$'
 or length(regexp_replace(v_phone,'[^0-9]','','g')) not between 10 and 15
 then raise exception 'Valid customer name, email and phone required'; end if;
 v_phone:=regexp_replace(v_phone,'[^0-9]','','g');
 v_street:=btrim(coalesce(p_details->>'street',''));v_city:=btrim(coalesce(p_details->>'city',''));
 v_state:=upper(btrim(coalesce(p_details->>'state','')));v_zip:=btrim(coalesce(p_details->>'zip',''));
 v_country:=upper(btrim(coalesce(p_details->>'country','')));
 if v_batch.fulfillment='shipping' then
  if length(v_street) not between 5 and 200 or length(v_city) not between 2 and 100
  or v_street ~ '[[:cntrl:]]' or v_city ~ '[[:cntrl:]]'
  or v_state not in ('AL','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC')
  or v_zip !~ '^[0-9]{5}(-[0-9]{4})?$' or v_country<>'US'
  then raise exception 'Valid US shipping address required'; end if;
  v_address:=jsonb_build_object('street',v_street,'city',v_city,'state',v_state,'zip',v_zip,'country',v_country);
 else
  if v_street<>'' or v_city<>'' or v_state<>'' or v_zip<>'' or v_country<>''
  then raise exception 'Pickup does not require a shipping address'; end if;
  v_address:=null;
 end if;
 v_payload:=jsonb_build_object('name',v_name,'email',v_email,'phone',v_phone,
 'fulfillment',v_batch.fulfillment,'address',v_address);
 insert into pos_internal.showroom_pos_order_details(request_id,owner_id,register_id,staff_id,shift_id,event_id,payload)
 values(p_request,v_owner,p_register,v_staff,p_shift_id,p_event,v_payload)
 on conflict(request_id) do nothing;
 select * into strict v_old from pos_internal.showroom_pos_order_details where request_id=p_request;
 if v_old.owner_id is distinct from v_owner or v_old.register_id is distinct from p_register
 or v_old.staff_id is distinct from v_staff or v_old.shift_id is distinct from p_shift_id
 or v_old.event_id is distinct from p_event or v_old.payload is distinct from v_payload
 then raise exception 'Preorder order details conflict'; end if;
 return true;
end $$;
revoke all on function pos_internal.showroom_stage_pos_order(uuid,text,uuid,uuid,uuid,jsonb)
 from public,anon,authenticated,service_role;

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
 if not exists(select 1 from pos_internal.showroom_pos_order_details d
 where d.request_id=p_request and d.owner_id=v_owner and d.register_id=v_register
 and d.staff_id=v_staff and d.shift_id=p_shift_id and d.event_id is not distinct from v_event)
 then raise exception 'Preorder order details unavailable'; end if;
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
 v_order pos_internal.showroom_pos_order_details%rowtype;
begin
 select * into v_binding from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if not found then raise exception 'Preorder payment binding unavailable'; end if;
 select * into v_c from public.pos_checkouts where id=p_checkout and owner_id=v_binding.owner_id
 and register_id=v_binding.register_id for update;
 if not found or v_c.status<>'completed' then raise exception 'Verified sale unavailable'; end if;
 select * into strict v_batch from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=v_binding.request_id for update;
 select * into strict v_order from pos_internal.showroom_pos_order_details
 where request_id=v_binding.request_id and owner_id=v_binding.owner_id and register_id=v_binding.register_id
 and staff_id=v_binding.staff_id and shift_id=v_binding.shift_id and event_id is not distinct from v_c.event_id;
 if lower(btrim(coalesce(v_c.email,''))) is distinct from v_order.payload->>'email'
 or regexp_replace(coalesce(v_c.phone,''),'[^0-9]','','g') is distinct from v_order.payload->>'phone'
 then raise exception 'Preorder contact details changed'; end if;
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
  if not exists(select 1 from pos_internal.showroom_paid_order_outbox o
  where o.request_id=v_binding.request_id and o.sale_id=v_sale.id)
  then raise exception 'Paid preorder outbox evidence missing'; end if;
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
 insert into pos_internal.showroom_paid_order_outbox(request_id,sale_id,payload)
 values(v_binding.request_id,v_sale.id,jsonb_build_object('schema_version',1,'channel','pos',
 'request_id',v_binding.request_id,'sale_id',v_sale.id,'checkout_id',p_checkout,
 'owner_id',v_binding.owner_id,'register_id',v_binding.register_id,'event_id',v_c.event_id,
 'customer',v_order.payload,'fulfillment',v_batch.fulfillment,'items',v_batch.items,
 'pos_items',v_binding.items,'subtotal_cents',v_batch.subtotal_cents,'shipping_cents',v_batch.shipping_cents,
 'total_cents',v_batch.total_cents,'paid_cents',v_batch.total_cents,'method',v_sale.payment_method));
 return v_sale.id;
end $$;
revoke all on function pos_internal.showroom_finalize_pos_payment(uuid)
 from public,anon,authenticated,service_role;
-- Private preflight locks the exact hold before the existing payment routine.
-- Caller must already verify register/employee authority. A future public
-- checkout creator must not expose IDs until all direct settlement paths
-- enforce this transaction; no such public creator exists in this draft.
create function pos_internal.showroom_lock_pos_payment_hold(p_checkout uuid,p_method text)
 returns integer language plpgsql security invoker set search_path='' as $$
declare v_binding pos_internal.showroom_pos_payment_bindings%rowtype;
 v_c public.pos_checkouts%rowtype; v_batch pos_internal.showroom_preorder_batches%rowtype;
 v_order pos_internal.showroom_pos_order_details%rowtype;
begin
 if p_method is null or p_method not in ('cash','venmo') then raise exception 'Invalid preorder payment method'; end if;
 select * into v_binding from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if not found then raise exception 'Preorder payment binding unavailable'; end if;
 perform 1 from public.pos_registers where id=v_binding.register_id and owner_id=v_binding.owner_id and active for update;
 if not found then raise exception 'Register unavailable'; end if;
 select * into v_c from public.pos_checkouts where id=p_checkout and register_id=v_binding.register_id
 and owner_id=v_binding.owner_id for update;
 if not found or v_c.status<>'contact_received'
 or v_c.payment_preference is distinct from (case when p_method='cash' then 'cash' else 'venmo_info' end)
 or v_c.items is distinct from v_binding.items
 then raise exception 'Preorder checkout unavailable'; end if;
 select * into strict v_batch from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=v_binding.request_id for update;
 if v_batch.state<>'held' or v_batch.expires_at<=clock_timestamp()
 then raise exception 'Preorder hold no longer active'; end if;
 select * into strict v_order from pos_internal.showroom_pos_order_details
 where request_id=v_binding.request_id and owner_id=v_binding.owner_id and register_id=v_binding.register_id
 and staff_id=v_binding.staff_id and shift_id=v_binding.shift_id and event_id is not distinct from v_c.event_id;
 if lower(btrim(coalesce(v_c.email,''))) is distinct from v_order.payload->>'email'
 or regexp_replace(coalesce(v_c.phone,''),'[^0-9]','','g') is distinct from v_order.payload->>'phone'
 then raise exception 'Preorder contact details changed'; end if;
 if v_c.total_cents is distinct from v_batch.total_cents or v_c.subtotal_cents is distinct from v_batch.total_cents
 or v_c.discount_cents<>0 or v_c.tax_cents<>0 or v_c.discount_bps<>0 or v_c.tax_milli<>0
 then raise exception 'Preorder checkout details changed'; end if;
 return v_batch.total_cents;
end $$;
revoke all on function pos_internal.showroom_lock_pos_payment_hold(uuid,text) from public,anon,authenticated,service_role;

-- Existing cash workflow owns drawer accounting and actual sale creation.
-- This wrapper holds incoming reservations and finalizes the verified sale
-- atomically; no separate client-paid flag. Over-tender is allowed only
-- through existing counted change rules; net payment must equal full total.
create function pos_internal.showroom_settle_pos_cash(
 p_shift_id uuid,p_shift_secret text,p_checkout uuid,p_tender_cents integer,
 p_received_breakdown jsonb,p_change_breakdown jsonb,p_expected_drawer_version integer
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_binding pos_internal.showroom_pos_payment_bindings%rowtype; v_staff uuid; v_owner uuid;
 v_event uuid; v_total integer; v_sale uuid; v_paid uuid;
begin
 select * into v_binding from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if not found or v_binding.shift_id is distinct from p_shift_id
 then raise exception 'Preorder payment binding unavailable'; end if;
 select event_id into v_event from public.pos_checkouts where id=p_checkout;
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,v_binding.register_id,v_event) s;
 if v_staff is distinct from v_binding.staff_id or v_owner is distinct from v_binding.owner_id
 then raise exception 'Employee authorization denied'; end if;
 -- A same-tender replay returns the same authoritative sale, not another
 -- drawer operation. An altered tender or wrong payment method rejects.
 select b.pos_sale_id into v_paid from pos_internal.showroom_preorder_batches b
 where b.channel='pos' and b.request_id=v_binding.request_id and b.state='paid';
 if found then
  if not exists(select 1 from public.pos_sales s where s.id=v_paid and s.checkout_id=p_checkout
  and s.payment_method='cash' and s.tendered_cents=p_tender_cents)
  then raise exception 'Preorder payment replay conflict'; end if;
  return pos_internal.showroom_finalize_pos_payment(p_checkout);
 end if;
 v_total:=pos_internal.showroom_lock_pos_payment_hold(p_checkout,'cash');
 if p_tender_cents is null or p_tender_cents<v_total then raise exception 'Full payment required; deposits not accepted'; end if;
 v_sale:=public.pos_staff_complete_cash(p_shift_id,p_shift_secret,p_checkout,p_tender_cents,
 p_received_breakdown,p_change_breakdown,p_expected_drawer_version);
 if pos_internal.showroom_finalize_pos_payment(p_checkout) is distinct from v_sale
 then raise exception 'Preorder payment evidence mismatch'; end if;
 return v_sale;
end $$;
revoke all on function pos_internal.showroom_settle_pos_cash(uuid,text,uuid,integer,jsonb,jsonb,integer)
 from public,anon,authenticated,service_role;

-- Existing owner RPC owns the badge/PIN challenge, failed-attempt throttling,
-- manual independent transfer verification and approval row. Do not log or
-- persist the badge/PIN here. A failed badge response returns normally so
-- the existing throttle transaction is not rolled back.
create function pos_internal.showroom_settle_pos_venmo(
 p_checkout uuid,p_owner_badge text,p_owner_pin text,p_cashier_confirmed boolean,p_owner_verified boolean
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_binding pos_internal.showroom_pos_payment_bindings%rowtype; v_total integer; v_result jsonb; v_sale uuid;
begin
 select * into v_binding from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if not found or auth.uid() is distinct from v_binding.owner_id or not coalesce(public.is_persen_admin(),false)
 then raise exception 'Owner authorization required'; end if;
 v_total:=pos_internal.showroom_lock_pos_payment_hold(p_checkout,'venmo');
 v_result:=public.pos_owner_confirm_external_payment(p_checkout,p_owner_badge,p_owner_pin,p_cashier_confirmed,p_owner_verified);
 if v_result->>'approved' is distinct from 'true' then return v_result; end if;
 if v_result->>'method' is distinct from 'venmo' then raise exception 'Venmo approval required'; end if;
 v_sale:=pos_internal.showroom_finalize_pos_payment(p_checkout);
 if v_sale is distinct from (v_result->>'saleId')::uuid then raise exception 'Preorder payment evidence mismatch'; end if;
 return v_result;
end $$;
revoke all on function pos_internal.showroom_settle_pos_venmo(uuid,text,text,boolean,boolean)
 from public,anon,authenticated,service_role;
commit;
