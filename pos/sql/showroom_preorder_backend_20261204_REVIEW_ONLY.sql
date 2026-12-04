-- REVIEW ONLY / STAGING DRAFT. Do not execute against hosted or live databases.
-- Uses existing POS shift/credential/register/grant and event schema.
-- Paid path intentionally absent until both channels share verified allocations,
-- the existing tender workflows are adapted, and owner release review passes.
begin;
create schema if not exists pos_internal;
create table pos_internal.showroom_preorder_inquiries (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references auth.users(id),
 register_id uuid not null references public.pos_registers(id),
 staff_id uuid not null references public.pos_staff_credentials(id),
 event_id uuid references public.pos_events(id),
 request_id uuid not null,
 payload jsonb not null,
 created_at timestamptz not null default now(),
 unique(register_id,staff_id,request_id)
);
alter table pos_internal.showroom_preorder_inquiries enable row level security;
revoke all on pos_internal.showroom_preorder_inquiries from public,anon,authenticated,service_role;

-- Incoming quantities are never seeded from planning totals or stock_items.
-- A trusted, separately reviewed owner allocation workflow must populate
-- actual verified variant identities and evidence; no client write grants.
create table pos_internal.showroom_incoming_allocations (
 id uuid primary key default gen_random_uuid(),
 family text not null check(family in ('hoodie','crewneck')),
 color text not null check(length(btrim(color)) between 1 and 50),
 size text not null check(length(btrim(size)) between 1 and 25),
 verified_quantity integer not null check(verified_quantity>0),
 reserved_quantity integer not null default 0 check(reserved_quantity>=0 and reserved_quantity<=verified_quantity),
 verified_by uuid not null references auth.users(id),
 verified_at timestamptz not null,
 evidence_ref text not null check(length(btrim(evidence_ref)) between 1 and 200),
 unique(family,color,size)
);
alter table pos_internal.showroom_incoming_allocations enable row level security;
revoke all on pos_internal.showroom_incoming_allocations from public,anon,authenticated,service_role;

-- A single future shared ledger for online/POS adapters. No public or service
-- role access; do not enable either paid channel before atomic adapters exist.
create table pos_internal.showroom_incoming_reservations (
 id uuid primary key default gen_random_uuid(),
 allocation_id uuid not null references pos_internal.showroom_incoming_allocations(id),
 channel text not null check(channel in ('online','pos')),
 request_id uuid not null,
 qty integer not null check(qty between 1 and 88),
 released_at timestamptz,
 created_at timestamptz not null default now(),
 unique(channel,request_id,allocation_id)
);
alter table pos_internal.showroom_incoming_reservations enable row level security;
revoke all on pos_internal.showroom_incoming_reservations from public,anon,authenticated,service_role;

-- Internal primitive ONLY. A future trusted transaction must reserve all lines
-- in sorted allocation-id order, persist order + verified tender atomically
-- (or use a reviewed hold lifecycle); never invoke from guest/client directly.
create function pos_internal.showroom_reserve_incoming(
 p_allocation uuid,p_channel text,p_request uuid,p_qty integer
) returns uuid language plpgsql security invoker set search_path='' as $$
declare v_existing pos_internal.showroom_incoming_reservations%rowtype; v_id uuid;
begin
 if p_allocation is null or p_request is null or p_channel is null
 or p_channel not in ('online','pos') or p_qty is null or p_qty not between 1 and 88
 then raise exception 'Invalid reservation'; end if;
 perform 1 from pos_internal.showroom_incoming_allocations
 where id=p_allocation for update;
 if not found then raise exception 'No verified incoming allocation'; end if;
 select * into v_existing from pos_internal.showroom_incoming_reservations
 where allocation_id=p_allocation and channel=p_channel and request_id=p_request;
 if found then
  if v_existing.released_at is not null then raise exception 'Reservation already released'; end if;
  if v_existing.qty<>p_qty then raise exception 'Reservation request conflict'; end if;
  return v_existing.id;
 end if;
 -- Update the shared row, rather than relying on a sum from a potentially
 -- stale transaction snapshot. Competing writers serialize or must retry.
 update pos_internal.showroom_incoming_allocations
 set reserved_quantity=reserved_quantity+p_qty
 where id=p_allocation and reserved_quantity<=verified_quantity-p_qty;
 if not found then raise exception 'Incoming allocation exceeded'; end if;
 insert into pos_internal.showroom_incoming_reservations(allocation_id,channel,request_id,qty)
 values(p_allocation,p_channel,p_request,p_qty) returning id into v_id;
 return v_id;
end $$;
revoke all on function pos_internal.showroom_reserve_incoming(uuid,text,uuid,integer)
 from public,anon,authenticated,service_role;

-- Internal authenticated staff guard, following existing POS SQL. Require
-- current credential version and explicit register scope. A valid shift is
-- issued by the existing badge+PIN RPC. No credentials are persisted here.
create function pos_internal.showroom_staff_scope(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_event uuid
) returns table(staff_id uuid,owner_id uuid)
 language plpgsql security invoker set search_path='' as $$
declare v_uid uuid:=auth.uid(); v_staff public.pos_staff_credentials%rowtype; v_reg public.pos_registers%rowtype;
begin
 if v_uid is null or p_shift_secret is null or p_shift_secret !~ '^[a-f0-9]{64}$'
 or p_register is null then raise exception 'Employee authorization denied'; end if;
 select c.* into v_staff from public.pos_staff_shifts s
 join public.pos_staff_credentials c on c.id=s.staff_id
 where s.id=p_shift_id and s.auth_user_id=v_uid and c.auth_user_id=v_uid
 and s.revoked_at is null and s.expires_at>now() and c.enabled
 and c.credential_version=s.credential_version
 and s.secret_digest=extensions.digest(p_shift_secret,'sha256')
 and c.staff_role in ('owner','cashier')
 for update of s,c;
 if not found then raise exception 'Employee authorization denied'; end if;
 select * into v_reg from public.pos_registers where id=p_register and active for update;
 if not found then raise exception 'Employee authorization denied'; end if;
 -- Require explicit grant even for owner, matching staff cash authorization.
 perform 1 from public.pos_staff_register_grants g
 where g.register_id=v_reg.id and g.owner_id=v_reg.owner_id
 and g.staff_id=v_staff.id and g.active for update;
 if not found then raise exception 'Employee authorization denied'; end if;
 if p_event is not null and not exists(select 1 from public.pos_events e
 where e.id=p_event and e.owner_id=v_reg.owner_id and e.status='open')
 then raise exception 'Choose an open event'; end if;
 return query select v_staff.id,v_reg.owner_id;
end $$;
revoke all on function pos_internal.showroom_staff_scope(uuid,text,uuid,uuid)
 from public,anon,authenticated,service_role;

-- Readiness is intentionally unconditional false; no client can enable paid
-- checkout merely by adding stock or manipulating a flag.
create function public.pos_showroom_preorder_status(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_event uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 perform 1 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,p_event);
 return jsonb_build_object('paid_enabled',false,'inquiry_enabled',true,
 'reason','Incoming allocations and shared checkout not verified',
 'unit_cents',4500,'shipping_cents',895,'free_shipping_at_cents',10000,
 'pickup_cents',0,'planning_totals',jsonb_build_object('hoodie',38,'crewneck',50),
 'verified_variants',jsonb_build_array());
end $$;
revoke all on function public.pos_showroom_preorder_status(uuid,text,uuid,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_preorder_status(uuid,text,uuid,uuid) to authenticated;

-- Nonbinding interest only. No stock, sale, payment, order or receipt writes.
-- Client supplies no price, discount, tax, payment method or confirmation.
create function public.pos_showroom_submit_inquiry(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_request_id uuid,
 p_items jsonb,p_fulfillment text,p_name text,p_email text,p_phone text,
 p_event uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_line jsonb; v_family text; v_color text; v_size text;
 v_qty integer; v_units integer:=0; v_hoodies integer:=0; v_crews integer:=0;
 v_items jsonb:='[]'::jsonb; v_subtotal integer; v_shipping integer;
 v_payload jsonb; v_id uuid; v_old jsonb;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,p_event) s;
 if p_request_id is null or jsonb_typeof(p_items) is distinct from 'array'
 or pg_column_size(p_items)>20000 or p_fulfillment is null
 or p_fulfillment not in ('pickup','shipping')
 then raise exception 'Invalid inquiry'; end if;
 if jsonb_array_length(p_items) not between 1 and 88 then raise exception 'Invalid inquiry items'; end if;
 p_name:=btrim(coalesce(p_name,''));p_email:=lower(btrim(coalesce(p_email,'')));p_phone:=btrim(coalesce(p_phone,''));
 if length(p_name) not between 1 and 120 or p_name ~ '[[:cntrl:]]'
 or length(p_email)>254 or length(p_phone)>32 or p_email ~ '[[:cntrl:]]'
 or (p_email<>'' and p_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
 or (p_phone<>'' and (p_phone !~ '^[+0-9 ().-]+$' or length(regexp_replace(p_phone,'[^0-9]','','g')) not between 7 and 15))
 or (p_email='' and p_phone='')
 then raise exception 'Valid customer name and contact required'; end if;
 for v_line in select value from jsonb_array_elements(p_items) loop
  if jsonb_typeof(v_line) is distinct from 'object' then raise exception 'Invalid item'; end if;
  if exists(select 1 from jsonb_object_keys(v_line) as k(key) where k.key not in ('family','color','size','qty'))
  or jsonb_typeof(v_line->'family') is distinct from 'string'
  or jsonb_typeof(v_line->'color') is distinct from 'string'
  or jsonb_typeof(v_line->'size') is distinct from 'string'
  or jsonb_typeof(v_line->'qty') is distinct from 'number'
  or coalesce(v_line->>'qty','') !~ '^[0-9]{1,2}$'
  then raise exception 'Invalid item fields'; end if;
  v_family:=v_line->>'family'; v_color:=btrim(v_line->>'color');v_size:=btrim(v_line->>'size');v_qty:=(v_line->>'qty')::integer;
  if v_family not in ('hoodie','crewneck') or length(v_color) not between 1 and 50
  or length(v_size) not between 1 and 25 or v_color ~ '[[:cntrl:]]' or v_size ~ '[[:cntrl:]]'
  or v_qty not between 1 and 88 then raise exception 'Invalid item'; end if;
  v_units:=v_units+v_qty;
  if v_family='hoodie' then v_hoodies:=v_hoodies+v_qty; else v_crews:=v_crews+v_qty; end if;
  if v_hoodies>38 or v_crews>50 then raise exception 'Inquiry exceeds shipment planning totals'; end if;
  v_items:=v_items||jsonb_build_array(jsonb_build_object('family',v_family,'color',v_color,
  'size',v_size,'qty',v_qty,'unit_cents',4500,'line_cents',4500*v_qty));
 end loop;
 v_subtotal:=4500*v_units;
 v_shipping:=case when p_fulfillment='shipping' and v_subtotal<10000 then 895 else 0 end;
 v_payload:=jsonb_build_object('items',v_items,'fulfillment',p_fulfillment,'name',p_name,
 'email',nullif(p_email,''),'phone',nullif(p_phone,''),'event_id',p_event,
 'subtotal_cents',v_subtotal,'shipping_cents',v_shipping,'estimated_total_cents',v_subtotal+v_shipping);
 insert into pos_internal.showroom_preorder_inquiries(owner_id,register_id,staff_id,event_id,request_id,payload)
 values(v_owner,p_register,v_staff,p_event,p_request_id,v_payload)
 on conflict(register_id,staff_id,request_id) do nothing returning id into v_id;
 if v_id is null then
  select i.id,i.payload into strict v_id,v_old from pos_internal.showroom_preorder_inquiries i
  where i.register_id=p_register and i.staff_id=v_staff and i.request_id=p_request_id and i.owner_id=v_owner;
  if v_old is distinct from v_payload then raise exception 'Inquiry request conflict'; end if;
 end if;
 return jsonb_build_object('inquiry_id',v_id,'status','nonbinding_inquiry','paid',false,
 'reserved',false,'subtotal_cents',v_subtotal,'shipping_cents',v_shipping,
 'estimated_total_cents',v_subtotal+v_shipping);
end $$;
revoke all on function public.pos_showroom_submit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_submit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid) to authenticated;
-- Owner-only, register-scoped inbox for later Command Center bridge.
-- Returns at most 50 rows per request; no client access to the table.
create function public.pos_showroom_owner_inquiries(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_before timestamptz default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_result jsonb;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,null) s;
 if auth.uid() is distinct from v_owner or not coalesce(public.is_persen_admin(),false)
 or not exists(select 1 from public.pos_staff_credentials c where c.id=v_staff and c.staff_role='owner')
 then raise exception 'Owner authorization required'; end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id desc),'[]'::jsonb)
 into v_result from (select i.id,i.created_at,i.payload from pos_internal.showroom_preorder_inquiries i
 where i.owner_id=v_owner and i.register_id=p_register
 and (p_before is null or i.created_at<p_before)
 order by i.created_at desc,i.id desc limit 50) q;
 return v_result;
end $$;
revoke all on function public.pos_showroom_owner_inquiries(uuid,text,uuid,timestamptz)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_owner_inquiries(uuid,text,uuid,timestamptz) to authenticated;
notify pgrst,'reload schema';
commit;
