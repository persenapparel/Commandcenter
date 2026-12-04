-- REVIEW ONLY: apply in the Command Center destination database, NOT the POS database.
-- Incoming-backed orders are intentionally distinct from physical-stock holiday orders.
-- No public endpoint or worker-role grants are installed here.
begin;
create table holiday_shop.incoming_preorder_source_scope(
 source_id uuid not null,
 source_owner_id uuid not null,
 source_register_id uuid not null,
 command_owner_id uuid not null,
 primary key(source_id,source_owner_id,source_register_id)
);
alter table holiday_shop.incoming_preorder_source_scope enable row level security;
revoke all on holiday_shop.incoming_preorder_source_scope from public,anon,authenticated,service_role;

create table holiday_shop.incoming_preorder_orders(
 id uuid primary key default gen_random_uuid(),
 source_id uuid not null,
 source_request_id uuid not null,
 source_sale_id uuid not null,
 source_checkout_id uuid not null,
 source_owner_id uuid not null,
 source_register_id uuid not null,
 command_owner_id uuid not null,
 source_payload jsonb not null,
 subtotal_cents integer not null check(subtotal_cents>0),
 shipping_cents integer not null check(shipping_cents in (0,895)),
 total_cents integer not null check(total_cents=subtotal_cents+shipping_cents),
 paid_cents integer not null check(paid_cents=total_cents),
 method text not null check(method in ('cash','venmo')),
 fulfillment text not null check(fulfillment in ('pickup','shipping')),
 order_kind text not null default 'christmas_preorder' check(order_kind='christmas_preorder'),
 fulfillment_status text not null default 'reserved_incoming' check(fulfillment_status='reserved_incoming'),
 created_at timestamptz not null default clock_timestamp(),
 unique(source_id,source_request_id),
 unique(source_id,source_sale_id),
 unique(source_id,source_checkout_id),
 foreign key(source_id,source_owner_id,source_register_id)
 references holiday_shop.incoming_preorder_source_scope(source_id,source_owner_id,source_register_id)
);
alter table holiday_shop.incoming_preorder_orders enable row level security;
revoke all on holiday_shop.incoming_preorder_orders from public,anon,authenticated,service_role;

-- Called only by a trusted worker reading the private, paid-only source outbox.
-- A method string or JSON received from a customer is NOT payment verification.
-- Owner/register scope is explicitly provisioned after cross-project identity review.
create function holiday_shop.import_incoming_preorder(p_source uuid,p_request uuid,p_sale uuid,p_payload jsonb)
returns uuid language plpgsql security invoker set search_path='' as $$
declare
 v_scope holiday_shop.incoming_preorder_source_scope%rowtype;
 v_order holiday_shop.incoming_preorder_orders%rowtype;
 v_checkout uuid; v_owner uuid; v_register uuid;
 v_subtotal integer; v_shipping integer; v_total integer; v_paid integer;
 v_method text; v_fulfillment text; v_units bigint; v_lines jsonb;
begin
 if p_source is null or p_request is null or p_sale is null
 or jsonb_typeof(p_payload) is distinct from 'object'
 or pg_column_size(p_payload)>64000
 or p_payload->>'schema_version' is distinct from '1'
 or p_payload->>'channel' is distinct from 'pos'
 or p_payload->>'request_id' is distinct from p_request::text
 or p_payload->>'sale_id' is distinct from p_sale::text
 then raise exception 'Invalid incoming preorder source'; end if;
 v_checkout:=(p_payload->>'checkout_id')::uuid;
 v_owner:=(p_payload->>'owner_id')::uuid;
 v_register:=(p_payload->>'register_id')::uuid;
 select * into v_scope from holiday_shop.incoming_preorder_source_scope
 where source_id=p_source and source_owner_id=v_owner and source_register_id=v_register for share;
 if not found or not exists(select 1 from public.admin_users where user_id=v_scope.command_owner_id)
 then raise exception 'Unmapped incoming preorder source'; end if;
 if v_checkout is null or jsonb_typeof(p_payload->'customer') is distinct from 'object'
 or coalesce(p_payload->'customer'->>'name','')=''
 or coalesce(p_payload->'customer'->>'email','')=''
 or coalesce(p_payload->'customer'->>'phone','')=''
 or jsonb_typeof(p_payload->'items') is distinct from 'array'
 or jsonb_typeof(p_payload->'pos_items') is distinct from 'array'
 then raise exception 'Incomplete incoming preorder'; end if;
 v_lines:=p_payload->'items';
 if jsonb_array_length(v_lines) not between 1 and 88 or exists(
 select 1 from jsonb_array_elements(v_lines) j
 where jsonb_typeof(j) is distinct from 'object'
 or coalesce(j->>'variant_id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 or jsonb_typeof(j->'qty') is distinct from 'number'
 or coalesce(j->>'qty','') !~ '^[1-9][0-9]?$'
 ) then raise exception 'Invalid incoming preorder lines'; end if;
 if (select count(distinct j->>'variant_id') from jsonb_array_elements(v_lines) j)<>jsonb_array_length(v_lines)
 then raise exception 'Duplicate incoming preorder variant'; end if;
 select sum((j->>'qty')::integer) into v_units from jsonb_array_elements(v_lines) j;
 if v_units not between 1 and 88 then raise exception 'Invalid incoming preorder quantity'; end if;
 if exists(select 1 from unnest(array['subtotal_cents','shipping_cents','total_cents','paid_cents']) k
 where jsonb_typeof(p_payload->k) is distinct from 'number'
 or coalesce(p_payload->>k,'') !~ '^[0-9]{1,9}$')
 then raise exception 'Invalid incoming preorder totals'; end if;
 v_subtotal:=(p_payload->>'subtotal_cents')::integer;
 v_shipping:=(p_payload->>'shipping_cents')::integer;
 v_total:=(p_payload->>'total_cents')::integer;
 v_paid:=(p_payload->>'paid_cents')::integer;
 v_method:=p_payload->>'method'; v_fulfillment:=p_payload->>'fulfillment';
 if v_method is null or v_method not in ('cash','venmo')
 or v_fulfillment is null or v_fulfillment not in ('pickup','shipping')
 or p_payload->'customer'->>'fulfillment' is distinct from v_fulfillment
 or v_subtotal<>v_units*4500
 or v_shipping<>(case when v_fulfillment='pickup' or v_subtotal>=10000 then 0 else 895 end)
 or v_total<>v_subtotal+v_shipping or v_paid<>v_total
 then raise exception 'Full incoming preorder payment required'; end if;
 -- Validate canonical nonstock receipt lines against the reservation items.
 if exists(select 1 from jsonb_array_elements(p_payload->'pos_items') j
 where jsonb_typeof(j) is distinct from 'object'
 or j->'stock_id' is distinct from 'null'::jsonb)
 or jsonb_array_length(p_payload->'pos_items')<>jsonb_array_length(v_lines)+(case when v_shipping>0 then 1 else 0 end)
 or exists(select 1 from jsonb_array_elements(v_lines) v where
 (select count(*) from jsonb_array_elements(p_payload->'pos_items') j
 where j->>'preorder_variant_id'=v->>'variant_id'
 and j->'qty'=v->'qty' and j->'unit_cents'='4500'::jsonb
 and j->>'name' in ('Christmas Hoodie (preorder)','Christmas Crewneck (preorder)')
 and coalesce(j->>'color','')<>'' and coalesce(j->>'size','')<>'')<>1)
 or (v_shipping>0 and (select count(*) from jsonb_array_elements(p_payload->'pos_items') j
 where not (j ? 'preorder_variant_id') and j->>'name'='Preorder shipping'
 and j->'qty'='1'::jsonb and j->'unit_cents'=to_jsonb(v_shipping))<>1)
 then raise exception 'Invalid incoming preorder receipt lines'; end if;
 insert into holiday_shop.incoming_preorder_orders(source_id,source_request_id,source_sale_id,source_checkout_id,
 source_owner_id,source_register_id,command_owner_id,source_payload,subtotal_cents,shipping_cents,total_cents,paid_cents,method,fulfillment)
 values(p_source,p_request,p_sale,v_checkout,v_owner,v_register,v_scope.command_owner_id,
 p_payload,v_subtotal,v_shipping,v_total,v_paid,v_method,v_fulfillment)
 on conflict(source_id,source_request_id) do nothing;
 select * into strict v_order from holiday_shop.incoming_preorder_orders
 where source_id=p_source and source_request_id=p_request;
 if v_order.source_sale_id is distinct from p_sale or v_order.source_checkout_id is distinct from v_checkout
 or v_order.command_owner_id is distinct from v_scope.command_owner_id
 or v_order.source_payload is distinct from p_payload
 then raise exception 'Incoming preorder replay conflict'; end if;
 return v_order.id;
end $$;
revoke all on function holiday_shop.import_incoming_preorder(uuid,uuid,uuid,jsonb) from public,anon,authenticated,service_role;

-- Read back the committed destination before the source acknowledgment.
create function holiday_shop.read_imported_incoming_preorder(p_source uuid,p_request uuid)
returns table(order_id uuid,request_id uuid,sale_id uuid,payload jsonb)
language sql stable security invoker set search_path='' as $$
 select id,source_request_id,source_sale_id,source_payload
 from holiday_shop.incoming_preorder_orders
 where source_id=p_source and source_request_id=p_request
$$;
revoke all on function holiday_shop.read_imported_incoming_preorder(uuid,uuid) from public,anon,authenticated,service_role;

-- Separate owner-scoped order feed for the seasonal tracker; no legacy
-- holiday_manage actions, physical-stock lines, or duplicate sales metrics.
-- A future authenticated server adapter must derive p_owner from verified identity.
create function holiday_shop.owner_incoming_preorders(p_owner uuid,p_limit integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if p_owner is null or p_limit is null or p_limit not between 1 and 100
 or not exists(select 1 from public.admin_users where user_id=p_owner)
 then raise exception 'Owner authorization required'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(q) order by q.created_at desc,q.id),'[]'::jsonb)
 from (select id,source_request_id,source_sale_id,order_kind,fulfillment_status,
 subtotal_cents,shipping_cents,total_cents,paid_cents,method,fulfillment,created_at,
 source_payload->'customer' as customer,source_payload->'pos_items' as items
 from holiday_shop.incoming_preorder_orders where command_owner_id=p_owner
 order by created_at desc,id limit p_limit) q);
end $$;
revoke all on function holiday_shop.owner_incoming_preorders(uuid,integer) from public,anon,authenticated,service_role;
commit;
