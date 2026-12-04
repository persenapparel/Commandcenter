-- Disposable DB only, after both showroom SQL draft migrations and staff schema.
begin;
insert into public.pos_registers(id,owner_id,label) values
 ('cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd','11111111-1111-4111-8111-111111111111','Batch CI');
do $test$
declare
 owner uuid:='11111111-1111-4111-8111-111111111111';
 reg uuid:='cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
 hoodie uuid:='aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
 crew uuid:='bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
 extra uuid:='cccccccc-3333-4333-8333-cccccccccccc';
 req uuid:=gen_random_uuid(); fail_req uuid:=gen_random_uuid();
 h uuid; c uuid; login jsonb; shift uuid; secret text; result jsonb; lines jsonb;
begin
 perform set_config('request.jwt.claim.sub',owner::text,true);
 result:=public.pos_owner_enroll_staff_self(repeat('Q',32),'123456','Owner CI');
 if result->>'enrolled' is distinct from 'true' then raise exception 'Owner fixture enrollment failed'; end if;
 login:=public.pos_staff_start_shift(repeat('Q',32),'123456',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'Owner fixture login failed'; end if;
 shift:=(login->>'shift_id')::uuid;secret:=login->>'shift_secret';
 h:=public.pos_showroom_owner_verify_allocation(shift,secret,reg,hoodie,'hoodie','TEST RED','TEST M',2,'CI ONLY');
 c:=public.pos_showroom_owner_verify_allocation(shift,secret,reg,crew,'crewneck','TEST GREEN','TEST L',2,'CI ONLY');
 begin
  perform public.pos_showroom_owner_verify_allocation(shift,secret,reg,extra,'hoodie','TEST OTHER','TEST M',37,'CI ONLY');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Verified shipment total exceeded' then raise; end if; end;
 begin
  perform public.pos_showroom_owner_verify_allocation(shift,secret,reg,hoodie,'hoodie','OTHER','TEST M',2,'CI ONLY');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Canonical variant identity cannot change' then raise; end if; end;
 result:=public.pos_showroom_preorder_status(shift,secret,reg);
 if result->>'paid_enabled' is distinct from 'false' then raise exception 'Verification bypassed paid gate'; end if;
 lines:=jsonb_build_array(jsonb_build_object('variant_id',hoodie,'qty',1),jsonb_build_object('variant_id',crew,'qty',1));
 result:=pos_internal.showroom_reserve_batch('online',req,lines,'shipping');
 if result->>'total_cents' is distinct from '9895' or result->>'paid' is distinct from 'false' then raise exception 'Incorrect batch total'; end if;
 if pos_internal.showroom_reserve_batch('online',req,lines,'shipping') is distinct from result then raise exception 'Retry changed result'; end if;
 begin
  perform pos_internal.showroom_reserve_batch('online',req,lines,'pickup');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Preorder request conflict' then raise; end if; end;
 begin
  perform pos_internal.showroom_reserve_batch('pos',fail_req,
  jsonb_build_array(jsonb_build_object('variant_id',hoodie,'qty',1),jsonb_build_object('variant_id',crew,'qty',2)),'pickup');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Incoming allocation exceeded' then raise; end if; end;
 if exists(select 1 from pos_internal.showroom_preorder_batches where request_id=fail_req)
 or exists(select 1 from pos_internal.showroom_incoming_reservations where request_id=fail_req)
 or (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=h)<>1
 or (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=c)<>1
 then raise exception 'Failed batch did not roll back atomically'; end if;
 result:=pos_internal.showroom_reserve_batch('pos',req,lines,'pickup');
 if result->>'total_cents' is distinct from '9000' then raise exception 'Pickup incorrect'; end if;
 begin
  perform public.pos_showroom_owner_verify_allocation(shift,secret,reg,hoodie,'hoodie','TEST RED','TEST M',1,'CI ONLY');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Cannot reduce below reserved quantity' then raise; end if; end;
 if pos_internal.showroom_require_full_payment('pos',req,'cash',9000)<>9000
 or pos_internal.showroom_require_full_payment('online',req,'venmo',9895)<>9895
 then raise exception 'Exact tender rejected'; end if;
 begin
  perform pos_internal.showroom_require_full_payment('pos',req,'cash',4500);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Full verified payment required; deposits not accepted' then raise; end if; end;
 begin
  perform pos_internal.showroom_require_full_payment('pos',req,'card',9000);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Full verified payment required; deposits not accepted' then raise; end if; end;
 begin
  perform pos_internal.showroom_require_full_payment('online',req,'venmo',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Full verified payment required; deposits not accepted' then raise; end if; end;
 -- Expiry/cancel is private and leaves a tombstone; repeat release does not
 -- free another order's inventory, and a released request cannot be reused.
 begin
  perform pos_internal.showroom_release_batch('online',req,'expired');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Preorder hold not expired' then raise; end if; end;
 if not pos_internal.showroom_release_batch('online',req,'cancelled')
 or not pos_internal.showroom_release_batch('online',req,'cancelled')
 then raise exception 'Cancellation did not remain idempotent'; end if;
 if (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=h)<>1
 or (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=c)<>1
 or (select count(*) from pos_internal.showroom_incoming_reservations where channel='online' and request_id=req and released_at is not null)<>2
 then raise exception 'Cancellation failed ledger reconciliation'; end if;
 begin
  perform pos_internal.showroom_reserve_batch('online',req,lines,'shipping');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Preorder hold no longer active' then raise; end if; end;
 update pos_internal.showroom_preorder_batches set expires_at=clock_timestamp()-interval '1 second' where channel='pos' and request_id=req;
 begin
  perform pos_internal.showroom_require_full_payment('pos',req,'cash',9000);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Full verified payment required; deposits not accepted' then raise; end if; end;
 if not pos_internal.showroom_release_batch('pos',req,'expired') then raise exception 'Expiry failed'; end if;
 if (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=h)<>0
 or (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=c)<>0
 then raise exception 'Expiry did not restore capacity'; end if;
 if has_function_privilege('authenticated','pos_internal.showroom_release_batch(text,uuid,text)','execute')
 then raise exception 'Unexpected release grant'; end if;
 if has_function_privilege('authenticated','pos_internal.showroom_reserve_batch(text,uuid,jsonb,text)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_require_full_payment(text,uuid,text,integer)','execute')
 or has_function_privilege('anon','public.pos_showroom_owner_verify_allocation(uuid,text,uuid,uuid,text,text,text,integer,text)','execute')
 then raise exception 'Unexpected grants'; end if;
end $test$;
rollback;
