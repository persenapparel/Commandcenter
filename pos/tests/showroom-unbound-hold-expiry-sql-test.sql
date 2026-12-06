-- Disposable PostgreSQL only. No real customer records, stock or payments.
begin;
insert into public.pos_registers(id,owner_id,label) values
 ('ebebebeb-ebeb-4beb-8beb-ebebebebebeb','11111111-1111-4111-8111-111111111111','Expiry CI');
do $test$
declare
 v_owner uuid:='11111111-1111-4111-8111-111111111111';
 v_reg uuid:='ebebebeb-ebeb-4beb-8beb-ebebebebebeb';
 v_variant uuid:='aaaaaaaa-5555-4555-8555-aaaaaaaaaaaa';
 v_old uuid:=gen_random_uuid(); v_second uuid:=gen_random_uuid();
 v_bound uuid:=gen_random_uuid(); v_online uuid:=gen_random_uuid(); v_active uuid:=gen_random_uuid();
 v_alloc uuid; v_checkout uuid; v_login jsonb; v_shift uuid; v_secret text;
 v_lines jsonb; v_items jsonb;
begin
 perform set_config('request.jwt.claim.sub',v_owner::text,true);
 perform public.pos_owner_enroll_staff_self(repeat('E',32),'123456','Expiry CI Owner');
 v_login:=public.pos_staff_start_shift(repeat('E',32),'123456',v_reg);
 if v_login->>'ok' is distinct from 'true' then raise exception 'Fixture login failed'; end if;
 v_shift:=(v_login->>'shift_id')::uuid; v_secret:=v_login->>'shift_secret';
 v_alloc:=public.pos_showroom_owner_verify_allocation(v_shift,v_secret,v_reg,v_variant,'hoodie','EXPIRY TEST','TEST M',5,'CI ONLY');
 v_lines:=jsonb_build_array(jsonb_build_object('variant_id',v_variant,'qty',1));
 perform pos_internal.showroom_reserve_batch('pos',v_old,v_lines,'pickup');
 perform pos_internal.showroom_reserve_batch('pos',v_second,v_lines,'pickup');
 perform pos_internal.showroom_reserve_batch('pos',v_bound,v_lines,'pickup');
 perform pos_internal.showroom_reserve_batch('online',v_online,v_lines,'pickup');
 perform pos_internal.showroom_reserve_batch('pos',v_active,v_lines,'pickup');
 perform pos_internal.showroom_stage_pos_order(v_shift,v_secret,v_reg,v_bound,null,
  '{"name":"CI Guest","email":"ci@example.invalid","phone":"5555550100"}'::jsonb);
 v_items:=pos_internal.showroom_pos_checkout_items(v_bound);
 insert into public.pos_checkouts(register_id,owner_id,items,subtotal_cents,total_cents,receipt_print,receipt_email)
 values(v_reg,v_owner,v_items,4500,4500,false,false) returning id into v_checkout;
 if not pos_internal.showroom_bind_pos_checkout(v_shift,v_secret,v_bound,v_checkout) then
  raise exception 'Fixture binding failed';
 end if;
 update pos_internal.showroom_preorder_batches set expires_at=clock_timestamp()-interval '4 minutes' where request_id=v_bound;
 update pos_internal.showroom_preorder_batches set expires_at=clock_timestamp()-interval '3 minutes' where request_id=v_online;
 update pos_internal.showroom_preorder_batches set expires_at=clock_timestamp()-interval '2 minutes' where request_id=v_old;
 update pos_internal.showroom_preorder_batches set expires_at=clock_timestamp()-interval '1 minute' where request_id=v_second;
 if not pos_internal.showroom_expire_one_unbound_pos_hold()
 then raise exception 'Expected expired unbound hold'; end if;
 if (select state from pos_internal.showroom_preorder_batches where request_id=v_old) <> 'expired'
 or (select state from pos_internal.showroom_preorder_batches where request_id=v_second) <> 'held'
 or (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=v_alloc)<>4
 then raise exception 'First expiry did not release exactly one oldest eligible hold'; end if;
 if not pos_internal.showroom_expire_one_unbound_pos_hold()
 or pos_internal.showroom_expire_one_unbound_pos_hold()
 then raise exception 'Expected exactly one additional eligible hold'; end if;
 if (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=v_alloc)<>3
 or (select count(*) from pos_internal.showroom_preorder_batches where request_id in(v_bound,v_online,v_active) and state='held')<>3
 or (select count(*) from pos_internal.showroom_incoming_reservations where request_id in(v_old,v_second) and released_at is not null)<>2
 or exists(select 1 from public.pos_sales where checkout_id=v_checkout)
 then raise exception 'Expiry released protected inventory or generated sale'; end if;
 if has_function_privilege('anon','pos_internal.showroom_expire_one_unbound_pos_hold()','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_expire_one_unbound_pos_hold()','execute')
 or has_function_privilege('service_role','pos_internal.showroom_expire_one_unbound_pos_hold()','execute')
 then raise exception 'Expiry worker unexpectedly callable by client roles'; end if;
end $test$;
set constraints public.showroom_preorder_checkout_guard, public.showroom_preorder_sale_guard immediate;
rollback;
