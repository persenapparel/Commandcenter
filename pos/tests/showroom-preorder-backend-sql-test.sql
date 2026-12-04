-- Run only in disposable POS PostgreSQL test DB after existing staff schema,
-- grant and auth fixtures and showroom_preorder_backend_20261204_REVIEW_ONLY.sql.
-- No real credentials, customer data, inventory, payments or hosted calls.
begin;
insert into auth.users(id) values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.pos_registers(id,owner_id,label) values
 ('abababab-abab-4aba-8aba-abababababab','11111111-1111-4111-8111-111111111111','Showroom CI');
insert into public.pos_staff_credentials(auth_user_id,first_name,staff_role,badge_digest,pin_hash)
 values('dddddddd-dddd-4ddd-8ddd-dddddddddddd','Showroom CI','cashier',
 extensions.digest(repeat('Z',32),'sha256'),extensions.crypt('867530',extensions.gen_salt('bf')));
do $test$
declare
 u uuid:='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 outsider uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 owner uuid:='11111111-1111-4111-8111-111111111111';
 reg uuid:='abababab-abab-4aba-8aba-abababababab';
 req uuid:='acacacac-acac-4aca-8aca-acacacacacac';
 login jsonb; shift uuid; secret text; result jsonb; inquiry uuid;
 items jsonb:='[{"family":"hoodie","color":"Red","size":"M","qty":2}]';
 a uuid; r uuid;
begin
 perform set_config('request.jwt.claim.sub',owner::text,true);
 if public.pos_staff_set_register_access(reg,u,true) is distinct from true then raise exception 'fixture grant failed'; end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 login:=public.pos_staff_start_shift(repeat('Z',32),'867530',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'fixture login failed'; end if;
 shift:=(login->>'shift_id')::uuid;secret:=login->>'shift_secret';
 result:=public.pos_showroom_preorder_status(shift,secret,reg);
 if result->>'paid_enabled' is distinct from 'false' or result->'verified_variants' is distinct from '[]'::jsonb
 then raise exception 'Paid path enabled'; end if;
 result:=public.pos_showroom_submit_inquiry(shift,secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null);
 if result->>'estimated_total_cents' is distinct from '9895' or result->>'paid' is distinct from 'false'
 or result->>'reserved' is distinct from 'false' then raise exception 'Incorrect inquiry totals or flags'; end if;
 inquiry:=(result->>'inquiry_id')::uuid;
 result:=public.pos_showroom_submit_inquiry(shift,secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null);
 if (result->>'inquiry_id')::uuid is distinct from inquiry then raise exception 'Retry generated duplicate'; end if;
 begin
  perform public.pos_showroom_submit_inquiry(shift,secret,reg,req,items,'pickup','CI Customer','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Inquiry request conflict' then raise; end if; end;
 result:=public.pos_showroom_submit_inquiry(shift,secret,reg,gen_random_uuid(),
 '[{"family":"crewneck","color":"Green","size":"L","qty":3}]','shipping','CI Customer','ci@example.invalid',null);
 if result->>'estimated_total_cents' is distinct from '13500' then raise exception 'Free shipping threshold failed'; end if;
 result:=public.pos_showroom_submit_inquiry(shift,secret,reg,gen_random_uuid(),items,'pickup','CI Customer','ci@example.invalid',null);
 if result->>'estimated_total_cents' is distinct from '9000' then raise exception 'Pickup not free'; end if;
 begin
  perform public.pos_showroom_submit_inquiry(shift,secret,reg,gen_random_uuid(),
  '[{"family":"hoodie","color":"Red","size":"M","qty":1,"unit_cents":1}]','pickup','CI','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Invalid item fields' then raise; end if; end;
 begin
  perform public.pos_showroom_submit_inquiry(shift,secret,reg,gen_random_uuid(),
  '[{"family":"long_sleeve","color":"Tan","size":"M","qty":1}]','pickup','CI','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Invalid item' then raise; end if; end;
 begin
  perform public.pos_showroom_owner_inquiries(shift,secret,reg);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Owner authorization required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 begin
  perform public.pos_showroom_preorder_status(shift,secret,reg);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Employee authorization denied' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin
  perform public.pos_showroom_preorder_status(shift,repeat('0',64),reg);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Employee authorization denied' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',owner::text,true);
 perform public.pos_staff_set_register_access(reg,u,false);
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin
  perform public.pos_showroom_preorder_status(shift,secret,reg);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Employee authorization denied' then raise; end if; end;
 if has_function_privilege('anon','public.pos_showroom_submit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_reserve_incoming(uuid,text,uuid,integer)','execute')
 or has_table_privilege('authenticated','pos_internal.showroom_preorder_inquiries','select')
 then raise exception 'Unexpected client privileges'; end if;
 -- Disposable fixture only. Not actual shipment sizes or quantities.
 insert into pos_internal.showroom_incoming_allocations(family,color,size,verified_quantity,verified_by,verified_at,evidence_ref)
 values('hoodie','TEST','TEST',2,owner,now(),'CI ONLY') returning id into a;
 r:=pos_internal.showroom_reserve_incoming(a,'online',req,1);
 if pos_internal.showroom_reserve_incoming(a,'online',req,1) is distinct from r then raise exception 'Reservation retry duplicated'; end if;
 perform pos_internal.showroom_reserve_incoming(a,'pos',req,1);
 begin
  perform pos_internal.showroom_reserve_incoming(a,'pos',gen_random_uuid(),1);
  raise exception 'expected rejection';
 exception when others then if sqlerrm='expected rejection' or sqlerrm<>'Incoming allocation exceeded' then raise; end if; end;
 if (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=a)<>2 then raise exception 'Reservation count incorrect'; end if;
 if (select count(*) from pos_internal.showroom_preorder_inquiries where register_id=reg)<>3 then raise exception 'Unexpected inquiry count'; end if;
end $test$;
rollback;
