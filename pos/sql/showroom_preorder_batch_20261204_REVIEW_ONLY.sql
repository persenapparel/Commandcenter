-- REVIEW ONLY: apply after showroom_preorder_backend_20261204_REVIEW_ONLY.sql
-- to disposable fixtures only. No production or hosted DB changes.
begin;

-- Canonical mapping must be verified by owner against the online catalog.
-- No stock_items FK: POS and holiday store may use distinct projects.
alter table pos_internal.showroom_incoming_allocations
 add column canonical_variant_id uuid unique;
create unique index showroom_incoming_normalized_variant
 on pos_internal.showroom_incoming_allocations(family,lower(btrim(color)),lower(btrim(size)));

-- A singleton lock serializes allocation verification across the entire
-- shipment, not merely across one variant. No client write permissions.
create table pos_internal.showroom_shipment_guard (
 singleton boolean primary key default true check(singleton)
);
insert into pos_internal.showroom_shipment_guard(singleton) values(true);
alter table pos_internal.showroom_shipment_guard enable row level security;
revoke all on pos_internal.showroom_shipment_guard from public,anon,authenticated,service_role;

-- Privileged owner verification workflow. No capacity is seeded and this
-- cannot enable payment. Requires existing owner badge/PIN-derived shift.
create function public.pos_showroom_owner_verify_allocation(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_variant uuid,
 p_family text,p_color text,p_size text,p_quantity integer,p_evidence text
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_id uuid; v_limit integer; v_other bigint;
 v_old pos_internal.showroom_incoming_allocations%rowtype;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,null) s;
 if auth.uid() is distinct from v_owner or not coalesce(public.is_persen_admin(),false)
 or not exists(select 1 from public.pos_staff_credentials c where c.id=v_staff and c.staff_role='owner')
 then raise exception 'Owner authorization required'; end if;
 p_color:=btrim(coalesce(p_color,''));p_size:=btrim(coalesce(p_size,''));p_evidence:=btrim(coalesce(p_evidence,''));
 if p_variant is null or p_family is null or p_family not in ('hoodie','crewneck')
 or p_quantity is null or p_quantity<1
 or length(p_color) not between 1 and 50 or length(p_size) not between 1 and 25
 or length(p_evidence) not between 1 and 200
 or p_color ~ '[[:cntrl:]]' or p_size ~ '[[:cntrl:]]' or p_evidence ~ '[[:cntrl:]]'
 then raise exception 'Invalid verified allocation'; end if;
 v_limit:=case when p_family='hoodie' then 38 else 50 end;
 -- Serialize family total changes. Updating (rather than just locking) the
 -- singleton makes stale repeatable-read writers retry instead of overallocate.
 update pos_internal.showroom_shipment_guard set singleton=true where singleton;
 if not found then raise exception 'Shipment guard unavailable'; end if;
 select * into v_old from pos_internal.showroom_incoming_allocations
 where canonical_variant_id=p_variant for update;
 if found and (v_old.family is distinct from p_family
 or lower(btrim(v_old.color)) is distinct from lower(p_color)
 or lower(btrim(v_old.size)) is distinct from lower(p_size))
 then raise exception 'Canonical variant identity cannot change'; end if;
 select coalesce(sum(verified_quantity),0) into v_other
 from pos_internal.showroom_incoming_allocations
 where family=p_family and canonical_variant_id is distinct from p_variant;
 if v_other+p_quantity>v_limit then raise exception 'Verified shipment total exceeded'; end if;
 if v_old.id is not null then
  if p_quantity<v_old.reserved_quantity then raise exception 'Cannot reduce below reserved quantity'; end if;
  update pos_internal.showroom_incoming_allocations
   set verified_quantity=p_quantity,verified_by=v_owner,verified_at=now(),evidence_ref=p_evidence
   where id=v_old.id returning id into v_id;
 else
  insert into pos_internal.showroom_incoming_allocations(canonical_variant_id,family,color,size,
   verified_quantity,verified_by,verified_at,evidence_ref)
  values(p_variant,p_family,p_color,p_size,p_quantity,v_owner,now(),p_evidence) returning id into v_id;
 end if;
 return v_id;
end $$;
revoke all on function public.pos_showroom_owner_verify_allocation(uuid,text,uuid,uuid,text,text,text,integer,text)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_owner_verify_allocation(uuid,text,uuid,uuid,text,text,text,integer,text) to authenticated;

-- Internal batch idempotency: exact normalized cart, channel and request.
-- NO public paid endpoint, no tender or order writes, no physical stock writes.
create table pos_internal.showroom_preorder_batches(
 channel text not null check(channel in ('online','pos')),
 request_id uuid not null,
 items jsonb not null,
 fulfillment text not null check(fulfillment in ('pickup','shipping')),
 subtotal_cents integer not null check(subtotal_cents>0),
 shipping_cents integer not null check(shipping_cents in (0,895)),
 total_cents integer not null check(total_cents=subtotal_cents+shipping_cents),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (clock_timestamp()+interval '15 minutes'),
 state text not null default 'held' check(state in ('held','expired','cancelled','paid')),
 released_at timestamptz,
 paid_at timestamptz,
 paid_method text check(paid_method in ('cash','venmo')),
 pos_sale_id uuid unique references public.pos_sales(id),
 check((state='held' and released_at is null and paid_at is null and paid_method is null and pos_sale_id is null)
 or (state in ('expired','cancelled') and released_at is not null and paid_at is null and paid_method is null and pos_sale_id is null)
 or (state='paid' and channel='pos' and released_at is null and paid_at is not null and paid_method is not null and pos_sale_id is not null)),
 primary key(channel,request_id)
);
alter table pos_internal.showroom_preorder_batches enable row level security;
revoke all on pos_internal.showroom_preorder_batches from public,anon,authenticated,service_role;

-- Call only from a future reviewed trusted transaction for both channels.
-- Locks variants in deterministic order. A shortage rolls back ALL lines.
-- No separate caller-provided price or discount. A private bounded hold is
-- not a paid order. A trusted scheduler must release expired holds before launch.
create function pos_internal.showroom_reserve_batch(
 p_channel text,p_request uuid,p_lines jsonb,p_fulfillment text
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_line record; v_alloc uuid; v_items jsonb; v_units integer;
 v_subtotal integer; v_shipping integer; v_old pos_internal.showroom_preorder_batches%rowtype;
begin
 if p_channel is null or p_channel not in ('online','pos') or p_request is null
 or p_fulfillment is null or p_fulfillment not in ('pickup','shipping')
 or jsonb_typeof(p_lines) is distinct from 'array' or pg_column_size(p_lines)>20000
 then raise exception 'Invalid preorder cart'; end if;
 if jsonb_array_length(p_lines) not between 1 and 88 then raise exception 'Invalid preorder cart'; end if;
 if exists(select 1 from jsonb_array_elements(p_lines) j where jsonb_typeof(j) is distinct from 'object')
 then raise exception 'Invalid preorder line'; end if;
 if exists(select 1 from jsonb_array_elements(p_lines) j where
  jsonb_typeof(j->'variant_id') is distinct from 'string'
  or coalesce(j->>'variant_id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  or jsonb_typeof(j->'qty') is distinct from 'number'
  or coalesce(j->>'qty','') !~ '^[1-9][0-9]?$'
  or exists(select 1 from jsonb_object_keys(j) k(key) where k.key not in ('variant_id','qty')))
 then raise exception 'Invalid preorder line'; end if;
 select jsonb_agg(jsonb_build_object('variant_id',id,'qty',qty) order by id),sum(qty)
 into v_items,v_units from (
 select (j->>'variant_id')::uuid id,sum((j->>'qty')::integer)::integer qty
 from jsonb_array_elements(p_lines) j group by 1) q;
 if v_units not between 1 and 88 then raise exception 'Invalid preorder quantity'; end if;
 v_subtotal:=4500*v_units;
 v_shipping:=case when p_fulfillment='shipping' and v_subtotal<10000 then 895 else 0 end;
 -- One durable batch row makes retry payload conflicts deterministic even
 -- when the new request has a disjoint set of variants.
 insert into pos_internal.showroom_preorder_batches(channel,request_id,items,fulfillment,subtotal_cents,shipping_cents,total_cents)
 values(p_channel,p_request,v_items,p_fulfillment,v_subtotal,v_shipping,v_subtotal+v_shipping)
 on conflict(channel,request_id) do nothing;
 select * into strict v_old from pos_internal.showroom_preorder_batches
 where channel=p_channel and request_id=p_request for update;
 if v_old.items is distinct from v_items or v_old.fulfillment is distinct from p_fulfillment
 then raise exception 'Preorder request conflict'; end if;
 if v_old.state<>'held' or v_old.expires_at<=clock_timestamp()
 then raise exception 'Preorder hold no longer active'; end if;
 for v_line in select a.id,(j->>'qty')::integer qty,(j->>'variant_id')::uuid variant_id
 from jsonb_array_elements(v_items) j left join pos_internal.showroom_incoming_allocations a
 on a.canonical_variant_id=(j->>'variant_id')::uuid order by a.id nulls last loop
  if v_line.id is null then raise exception 'No verified incoming allocation'; end if;
  perform pos_internal.showroom_reserve_incoming(v_line.id,p_channel,p_request,v_line.qty);
 end loop;
 return jsonb_build_object('subtotal_cents',v_subtotal,'shipping_cents',v_shipping,
 'total_cents',v_subtotal+v_shipping,'state','held','expires_at',v_old.expires_at,'paid',false);
end $$;
revoke all on function pos_internal.showroom_reserve_batch(text,uuid,jsonb,text)
 from public,anon,authenticated,service_role;

-- Internal validation only, NOT a payment verifier. Existing authoritative
-- cash/Venmo workflow must independently authenticate tender and bind it to
-- this exact order. No public caller can invoke this or mark a payment paid.
create function pos_internal.showroom_require_full_payment(
 p_channel text,p_request uuid,p_method text,p_verified_cents integer
) returns integer language plpgsql security invoker set search_path='' as $$
declare v_total integer;
begin
 select total_cents into v_total from pos_internal.showroom_preorder_batches
 where channel=p_channel and request_id=p_request and state='held' and expires_at>clock_timestamp() for update;
 if not found or p_method is null or p_method not in ('cash','venmo')
 or p_verified_cents is distinct from v_total
 then raise exception 'Full verified payment required; deposits not accepted'; end if;
 return v_total;
end $$;
revoke all on function pos_internal.showroom_require_full_payment(text,uuid,text,integer)
 from public,anon,authenticated,service_role;
-- Private release path. No public actor can release another channel's hold.
-- Paid state is terminal; the private POS proof adapter owns that transition.
-- Online paid finalization still needs an independently reviewed adapter.
create function pos_internal.showroom_release_batch(
 p_channel text,p_request uuid,p_reason text
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_batch pos_internal.showroom_preorder_batches%rowtype; v_line record;
 v_now timestamptz:=clock_timestamp();
begin
 if p_channel is null or p_channel not in ('online','pos') or p_request is null
 or p_reason is null or p_reason not in ('expired','cancelled') then raise exception 'Invalid release'; end if;
 select * into v_batch from pos_internal.showroom_preorder_batches
 where channel=p_channel and request_id=p_request for update;
 if not found then raise exception 'Preorder hold unavailable'; end if;
 if v_batch.state='paid' then raise exception 'Paid preorder cannot be released'; end if;
 if v_batch.state<>'held' then
  if v_batch.state=p_reason then return true; end if;
  raise exception 'Preorder hold already released';
 end if;
 if p_reason='expired' and v_batch.expires_at>v_now then raise exception 'Preorder hold not expired'; end if;
 for v_line in select id,allocation_id,qty from pos_internal.showroom_incoming_reservations
 where channel=p_channel and request_id=p_request and released_at is null
 order by allocation_id for update loop
  update pos_internal.showroom_incoming_allocations
  set reserved_quantity=reserved_quantity-v_line.qty
  where id=v_line.allocation_id and reserved_quantity>=v_line.qty;
  if not found then raise exception 'Reservation ledger inconsistent'; end if;
  update pos_internal.showroom_incoming_reservations set released_at=v_now where id=v_line.id;
 end loop;
 update pos_internal.showroom_preorder_batches set state=p_reason,released_at=v_now
 where channel=p_channel and request_id=p_request;
 return true;
end $$;
revoke all on function pos_internal.showroom_release_batch(text,uuid,text)
 from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
