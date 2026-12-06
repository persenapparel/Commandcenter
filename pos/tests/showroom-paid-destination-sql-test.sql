\set ON_ERROR_STOP on
-- Run only in a fresh, LOCAL disposable showroom_destination_test database.
do $$begin
 if current_database()<>'showroom_destination_test' or to_regnamespace('holiday_shop') is not null
 then raise exception 'Disposable destination database required'; end if;
end$$;
do $$begin
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end$$;
create schema holiday_shop;
create table public.admin_users(user_id uuid primary key);
create table public.stock_items(id uuid primary key,quantity integer not null);
insert into public.stock_items values('00000000-0000-4000-8000-000000000099',12);
\ir ../sql/showroom_paid_destination_20261204_REVIEW_ONLY.sql
begin;
do $test$
declare
 source uuid:='00000000-0000-4000-8000-000000000001';
 owner_source uuid:='00000000-0000-4000-8000-000000000002';
 register_source uuid:='00000000-0000-4000-8000-000000000003';
 owner_command uuid:='00000000-0000-4000-8000-000000000004';
 owner_other uuid:='00000000-0000-4000-8000-000000000005';
 req uuid:='00000000-0000-4000-8000-000000000006';
 sale uuid:='00000000-0000-4000-8000-000000000007';
 checkout uuid:='00000000-0000-4000-8000-000000000008';
 variant uuid:='00000000-0000-4000-8000-000000000009';
 p jsonb; bad jsonb; saved uuid; result record; denied boolean;
begin
 insert into public.admin_users values(owner_command),(owner_other);
 insert into holiday_shop.incoming_preorder_source_scope values(source,owner_source,register_source,owner_command);
 p:=jsonb_build_object('schema_version',1,'channel','pos','request_id',req,'sale_id',sale,
 'checkout_id',checkout,'owner_id',owner_source,'register_id',register_source,
 'customer',jsonb_build_object('name','Fixture Customer','email','fixture@example.invalid','phone','5555550100','fulfillment','pickup','address',null),
 'fulfillment','pickup','items',jsonb_build_array(jsonb_build_object('variant_id',variant,'qty',1)),
 'pos_items',jsonb_build_array(jsonb_build_object('stock_id',null,'preorder_variant_id',variant,
 'name','Christmas Hoodie (preorder)','color','red','size','M','qty',1,'unit_cents',4500)),
 'subtotal_cents',4500,'shipping_cents',0,'total_cents',4500,'paid_cents',4500,'method','cash');
 if has_function_privilege('anon','holiday_shop.import_incoming_preorder(uuid,uuid,uuid,jsonb)','EXECUTE')
 or has_function_privilege('authenticated','holiday_shop.read_imported_incoming_preorder(uuid,uuid)','EXECUTE')
 or has_function_privilege('service_role','holiday_shop.owner_incoming_preorders(uuid,integer)','EXECUTE')
 or has_table_privilege('authenticated','holiday_shop.incoming_preorder_orders','SELECT')
 then raise exception 'Unexpected role grant'; end if;
 for bad in select value from jsonb_array_elements(jsonb_build_array(
 p||'{"paid_cents":1}',p||'{"method":"deposit"}',p||'{"total_cents":9000}',
 p||'{"shipping_cents":895}',p||'{"channel":"online"}',p||'{"schema_version":2}',
 p||jsonb_build_object('register_id',gen_random_uuid()),
 p||jsonb_build_object('pos_items',jsonb_build_array((p->'pos_items'->0)||jsonb_build_object('stock_id',variant))),
 p||jsonb_build_object('items',jsonb_build_array(p->'items'->0,p->'items'->0))
 )) loop
  denied:=false;
  begin perform holiday_shop.import_incoming_preorder(source,req,sale,bad);
  exception when raise_exception or check_violation or unique_violation then denied:=true; end;
  if not denied then raise exception 'Invalid incoming preorder accepted'; end if;
 end loop;
 saved:=holiday_shop.import_incoming_preorder(source,req,sale,p);
 if saved is null or holiday_shop.import_incoming_preorder(source,req,sale,p) is distinct from saved
 then raise exception 'Idempotent destination retry failed'; end if;
 select * into strict result from holiday_shop.read_imported_incoming_preorder(source,req);
 if result.order_id is distinct from saved or result.payload is distinct from p
 or result.sale_id is distinct from sale then raise exception 'Destination readback mismatch'; end if;
 denied:=false;
 begin perform holiday_shop.import_incoming_preorder(source,req,sale,p||'{"method":"venmo"}');
 exception when raise_exception then denied:=true; end;
 if not denied then raise exception 'Changed replay accepted'; end if;
 denied:=false;
 bad:=p||jsonb_build_object('request_id',gen_random_uuid());
 begin perform holiday_shop.import_incoming_preorder(source,(bad->>'request_id')::uuid,sale,bad);
 exception when unique_violation then denied:=true; end;
 if not denied then raise exception 'Duplicate sale accepted'; end if;
 denied:=false;
 bad:=p||jsonb_build_object('request_id',gen_random_uuid(),'sale_id',gen_random_uuid());
 begin perform holiday_shop.import_incoming_preorder(source,(bad->>'request_id')::uuid,(bad->>'sale_id')::uuid,bad);
 exception when unique_violation then denied:=true; end;
 if not denied then raise exception 'Duplicate checkout accepted'; end if;
 if jsonb_array_length(holiday_shop.owner_incoming_preorders(owner_command,100))<>1
 or jsonb_array_length(holiday_shop.owner_incoming_preorders(owner_other,100))<>0
 then raise exception 'Owner scope mismatch'; end if;
 if (select count(*) from holiday_shop.incoming_preorder_orders)<>1
 or (select quantity from public.stock_items limit 1)<>12
 then raise exception 'Unexpected destination or physical inventory mutation'; end if;
 raise notice 'Incoming preorder destination fixture passed';
end $test$;
rollback;
