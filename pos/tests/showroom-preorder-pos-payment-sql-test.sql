-- DISPOSABLE PostgreSQL only. Actual existing POS cash/Venmo RPCs with fake
-- badge/PIN, customer, stock and tender fixtures. No hosted calls/payments.
-- Requires external-payment draft, three showroom drafts, and deferred settlement guard.
begin;
insert into public.pos_registers(id,owner_id,label) values
 ('dadadada-dada-4ada-8ada-dadadadadada','11111111-1111-4111-8111-111111111111','Preorder Payment CI');
insert into public.stock_items(id,sku,product_name,color,size,quantity) values
 ('dddddddd-1111-4111-8111-dddddddddddd','PREORDER-PROOF-CI','Physical CI Product','Test','Test',5);
do $test$
declare
 owner uuid:='11111111-1111-4111-8111-111111111111';
 reg uuid:='dadadada-dada-4ada-8ada-dadadadadada';
 variant uuid:='aaaaaaaa-4444-4444-8444-aaaaaaaaaaaa';
 physical uuid:='dddddddd-1111-4111-8111-dddddddddddd';
 req uuid; alloc uuid; checkout uuid; sale uuid;
 login jsonb; shift uuid; secret text; result jsonb; items jsonb;
 amount integer; tender_method text; guest_token text; details jsonb;
 source_payload jsonb; remote_order uuid; previous_remote uuid; online_req uuid;
begin
 perform set_config('request.jwt.claim.sub',owner::text,true);
 result:=public.pos_owner_enroll_staff_self(repeat('P',32),'123456','Payment CI Owner');
 if result->>'enrolled' is distinct from 'true' then raise exception 'Owner fixture enrollment failed'; end if;
 login:=public.pos_staff_start_shift(repeat('P',32),'123456',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'Owner fixture login failed'; end if;
 shift:=(login->>'shift_id')::uuid;secret:=login->>'shift_secret';
 alloc:=public.pos_showroom_owner_verify_allocation(shift,secret,reg,variant,'hoodie','PROOF TEST','TEST M',2,'CI ONLY');
 -- Use the SAME batch ledger for online and POS; no physical stock writes.
 online_req:=gen_random_uuid();
 perform pos_internal.showroom_reserve_batch('online',online_req,
  jsonb_build_array(jsonb_build_object('variant_id',variant,'qty',2)),'pickup');
 begin
  perform pos_internal.showroom_reserve_batch('pos',gen_random_uuid(),
   jsonb_build_array(jsonb_build_object('variant_id',variant,'qty',1)),'pickup');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Incoming allocation exceeded' then raise; end if; end;
 perform pos_internal.showroom_release_batch('online',online_req,'cancelled');
 foreach tender_method in array array['cash','venmo'] loop
  req:=gen_random_uuid();
  result:=pos_internal.showroom_reserve_batch('pos',req,jsonb_build_array(jsonb_build_object('variant_id',variant,'qty',1)),
    case when tender_method='cash' then 'shipping' else 'pickup' end);
  amount:=(result->>'total_cents')::integer;
  details:=jsonb_build_object('name','CI Guest','email','ci@example.invalid','phone','555-555-0100');
  if tender_method='cash' then
   begin
    perform pos_internal.showroom_stage_pos_order(shift,secret,reg,req,null,details);
    raise exception 'expected rejection';
   exception when others then if sqlerrm<>'Valid US shipping address required' then raise; end if; end;
   details:=details||jsonb_build_object('street','123 Test Road','city','Test City','state','NY','zip','11700','country','US');
  end if;
  if not pos_internal.showroom_stage_pos_order(shift,secret,reg,req,null,details)
  then raise exception 'Order details staging failed'; end if;
  if not pos_internal.showroom_stage_pos_order(shift,secret,reg,req,null,details)
  then raise exception 'Order details retry failed'; end if;
  begin
   perform pos_internal.showroom_stage_pos_order(shift,secret,reg,req,null,details||jsonb_build_object('name','Different CI Name'));
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Preorder order details conflict' then raise; end if; end;
  if exists(select 1 from pos_internal.showroom_paid_order_outbox where request_id=req)
  then raise exception 'Unpaid order entered outbox'; end if;
  items:=pos_internal.showroom_pos_checkout_items(req);
  if exists(select 1 from jsonb_array_elements(items) j where j->>'stock_id' is not null)
  then raise exception 'Physical stock identifier present in preorder checkout'; end if;
  -- A preorder-marked checkout without the exact binding cannot commit.
  begin
   insert into public.pos_checkouts(register_id,owner_id,items,subtotal_cents,total_cents,receipt_print,receipt_email)
   values(reg,owner,items,amount,amount,false,false);
   set constraints public.showroom_preorder_checkout_guard, public.showroom_preorder_sale_guard immediate;
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Preorder checkout has no binding' then raise; end if; end;
  -- This insertion is a disposable trusted fixture, NOT a new public checkout endpoint.
  insert into public.pos_checkouts(register_id,owner_id,items,subtotal_cents,total_cents,receipt_print,receipt_email)
  values(reg,owner,items,amount,amount,false,false) returning id into checkout;
  begin
   update public.pos_checkouts set total_cents=amount-1 where id=checkout;
   perform pos_internal.showroom_bind_pos_checkout(shift,secret,req,checkout);
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Preorder checkout details changed' then raise; end if; end;
  if not pos_internal.showroom_bind_pos_checkout(shift,secret,req,checkout)
  then raise exception 'Exact checkout did not bind'; end if;
  perform public.pos_handoff_claim(checkout,shift,secret);
  result:=public.pos_handoff_issue_guest(checkout,shift,secret);
  guest_token:=result->>'capability';
  result:=public.pos_handoff_guest_submit(checkout,guest_token,jsonb_build_object(
   'phone','5555550100','email','ci@example.invalid','signature','CI Guest','signatureException',false,
   'marketingConsent',false,'paymentPreference',case when tender_method='cash' then 'cash' else 'venmo_info' end));
  if result->>'accepted' is distinct from 'true' then raise exception 'Guest fixture not accepted'; end if;
  result:=public.pos_handoff_resume(checkout,shift,secret,repeat('P',32));
  if result->>'verified' is distinct from 'true' then raise exception 'Cashier resume failed'; end if;
  begin
   perform pos_internal.showroom_finalize_pos_payment(checkout);
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Verified sale unavailable' then raise; end if; end;
  begin
   update public.pos_checkouts set email='different@example.invalid' where id=checkout;
   if tender_method='cash' then
    perform pos_internal.showroom_settle_pos_cash(shift,secret,checkout,amount,'{}','{}',null);
   else
    perform pos_internal.showroom_settle_pos_venmo(checkout,repeat('P',32),'123456',true,true);
   end if;
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Preorder contact details changed' then raise; end if; end;
  -- The existing legacy RPC may create a sale inside this transaction,
  -- but must not commit without the paid batch and outbox from the wrapper.
  begin
   if tender_method='cash' then
    perform public.pos_staff_complete_cash(shift,secret,checkout,amount,'{}','{}',null);
   else
    result:=public.pos_owner_confirm_external_payment(checkout,repeat('P',32),'123456',true,true);
    if result->>'approved' is distinct from 'true' then raise exception 'Legacy Venmo fixture did not exercise settlement'; end if;
   end if;
   set constraints public.showroom_preorder_checkout_guard, public.showroom_preorder_sale_guard immediate;
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Preorder settlement must finalize atomically' then raise; end if; end;
  if exists(select 1 from public.pos_sales where checkout_id=checkout)
  or exists(select 1 from pos_internal.showroom_paid_order_outbox where request_id=req)
  then raise exception 'Legacy sale rollback failed'; end if;
  if tender_method='cash' then
   begin
    perform pos_internal.showroom_settle_pos_cash(shift,secret,checkout,amount-1,'{}','{}',null);
    raise exception 'expected rejection';
   exception when others then if sqlerrm<>'Full payment required; deposits not accepted' then raise; end if; end;
   sale:=pos_internal.showroom_settle_pos_cash(shift,secret,checkout,amount,'{}','{}',null);
   if pos_internal.showroom_settle_pos_cash(shift,secret,checkout,amount,'{}','{}',null) is distinct from sale
   then raise exception 'Cash retry created a new sale'; end if;
  else
   -- Roll back simulated direct sale and removed proof in the subtransaction.
   begin
    result:=public.pos_owner_confirm_external_payment(checkout,repeat('P',32),'123456',true,true);
    if result->>'approved' is distinct from 'true' then raise exception 'Owner Venmo fixture not approved'; end if;
    delete from public.pos_external_payment_approvals a where a.checkout_id=checkout;
    perform pos_internal.showroom_finalize_pos_payment(checkout);
    raise exception 'expected rejection';
   exception when others then if sqlerrm<>'Cash or owner-verified Venmo required' then raise; end if; end;
   result:=pos_internal.showroom_settle_pos_venmo(checkout,repeat('P',32),'000000',true,true);
   if result->>'approved' is distinct from 'false' then raise exception 'Incorrect owner PIN accepted'; end if;
   result:=pos_internal.showroom_settle_pos_venmo(checkout,repeat('P',32),'123456',true,true);
   if result->>'approved' is distinct from 'true' then raise exception 'Owner Venmo fixture not approved'; end if;
   sale:=(result->>'saleId')::uuid;
   begin
    perform pos_internal.showroom_settle_pos_venmo(checkout,repeat('P',32),'123456',true,true);
    raise exception 'expected rejection';
   exception when others then if sqlerrm<>'Preorder checkout unavailable' then raise; end if; end;
  end if;
  if pos_internal.showroom_finalize_pos_payment(checkout) is distinct from sale
   or pos_internal.showroom_finalize_pos_payment(checkout) is distinct from sale
  then raise exception 'Full payment evidence did not finalize idempotently'; end if;
  if not exists(select 1 from pos_internal.showroom_preorder_batches b
   where b.channel='pos' and b.request_id=req and b.state='paid' and b.pos_sale_id=sale and b.paid_method=tender_method)
  then raise exception 'Paid batch evidence missing'; end if;
  if not exists(select 1 from pos_internal.showroom_paid_order_outbox o where o.request_id=req and o.sale_id=sale
   and o.payload->>'paid_cents'=amount::text and o.payload->>'method'=tender_method
   and o.payload->'customer'->>'email'='ci@example.invalid') then raise exception 'Paid order outbox missing'; end if;
  -- The private outbox cannot be acknowledged with a fabricated or changed
  -- payload, and one remote order cannot represent two independent sales.
  select p.payload into strict source_payload from pos_internal.showroom_pending_paid_orders(100) p
  where p.request_id=req and p.sale_id=sale;
  if exists(select 1 from pos_internal.showroom_acknowledged_receipt(req))
  then raise exception 'Receipt available before destination acknowledgment'; end if;
  remote_order:=gen_random_uuid();
  begin
   perform pos_internal.showroom_ack_paid_order(req,sale,remote_order,source_payload||jsonb_build_object('paid_cents',0));
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Paid order acknowledgment evidence mismatch' then raise; end if; end;
  if previous_remote is not null then
   begin
    perform pos_internal.showroom_ack_paid_order(req,sale,previous_remote,source_payload);
    raise exception 'expected rejection';
   exception when unique_violation then null; end;
  end if;
  if pos_internal.showroom_ack_paid_order(req,sale,remote_order,source_payload) is distinct from remote_order
  or pos_internal.showroom_ack_paid_order(req,sale,remote_order,source_payload) is distinct from remote_order
  then raise exception 'Delivery acknowledgment not idempotent'; end if;
  begin
   perform pos_internal.showroom_ack_paid_order(req,sale,gen_random_uuid(),source_payload);
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Paid order acknowledgment conflict' then raise; end if; end;
  if exists(select 1 from pos_internal.showroom_pending_paid_orders(100) p where p.request_id=req)
  then raise exception 'Acknowledged order returned as pending'; end if;
  if (select count(*) from pos_internal.showroom_acknowledged_receipt(req))<>1
  or not exists(select 1 from pos_internal.showroom_acknowledged_receipt(req) r
    where r.order_id=remote_order
    and r.order_number='CP-'||upper(remote_order::text)
    and r.receipt_id='CPR-'||upper(sale::text)
    and r.payload=source_payload and r.created_at is not null)
  then raise exception 'Acknowledged receipt identity mismatch'; end if;
  if exists(select 1 from pos_internal.showroom_acknowledged_receipt(gen_random_uuid()))
  then raise exception 'Unknown request has receipt'; end if;
  -- A corrupt or mismatched outbox must never project a receipt.
  update pos_internal.showroom_paid_order_outbox o set payload=source_payload||jsonb_build_object('paid_cents',1) where o.request_id=req;
  if exists(select 1 from pos_internal.showroom_acknowledged_receipt(req))
  then raise exception 'Mismatched receipt evidence accepted'; end if;
  update pos_internal.showroom_paid_order_outbox o set payload=source_payload where o.request_id=req;
  previous_remote:=remote_order;
  begin
   perform pos_internal.showroom_release_batch('pos',req,'cancelled');
   raise exception 'expected rejection';
  exception when others then if sqlerrm<>'Paid preorder cannot be released' then raise; end if; end;
  if public.pos_staff_finish_order(shift,secret,checkout) is distinct from true then raise exception 'Existing Finish Order failed'; end if;
  perform public.pos_handoff_revoke(checkout,shift,secret);
  result:=public.pos_staff_resume_shift(shift,secret,repeat('P',32),reg);
  if result->>'ok' is distinct from 'true' then raise exception 'Existing badge resume failed'; end if;
 end loop;
 -- Both settled POS reservations remain consumed even after outbox delivery.
 begin
  perform pos_internal.showroom_reserve_batch('online',gen_random_uuid(),
   jsonb_build_array(jsonb_build_object('variant_id',variant,'qty',1)),'pickup');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Incoming allocation exceeded' then raise; end if; end;
 if (select quantity from public.stock_items where id=physical)<>5
 or (select reserved_quantity from pos_internal.showroom_incoming_allocations where id=alloc)<>2
 or (select count(*) from pos_internal.showroom_paid_order_outbox)<>2
 then raise exception 'Physical or incoming quantity incorrect'; end if;
 if has_function_privilege('authenticated','pos_internal.showroom_finalize_pos_payment(uuid)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_bind_pos_checkout(uuid,text,uuid,uuid)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_settle_pos_cash(uuid,text,uuid,integer,jsonb,jsonb,integer)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_settle_pos_venmo(uuid,text,text,boolean,boolean)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_stage_pos_order(uuid,text,uuid,uuid,uuid,jsonb)','execute')
 or has_table_privilege('authenticated','pos_internal.showroom_paid_order_outbox','select')
 or has_table_privilege('authenticated','pos_internal.showroom_pos_payment_bindings','insert')
 or has_function_privilege('authenticated','pos_internal.showroom_ack_paid_order(uuid,uuid,uuid,jsonb)','execute')
 or has_function_privilege('service_role','pos_internal.showroom_pending_paid_orders(integer)','execute')
 or has_table_privilege('anon','pos_internal.showroom_paid_order_sync_ack','select')
 or has_function_privilege('anon','pos_internal.showroom_acknowledged_receipt(uuid)','execute')
 or has_function_privilege('authenticated','pos_internal.showroom_acknowledged_receipt(uuid)','execute')
 or has_function_privilege('service_role','pos_internal.showroom_acknowledged_receipt(uuid)','execute')
 then raise exception 'Unexpected payment adapter grants'; end if;
end $test$;
-- Force the deferred checks before fixture rollback; a rollback alone would
-- never evaluate the real commit-time invariants on authorized sales.
set constraints public.showroom_preorder_checkout_guard, public.showroom_preorder_sale_guard immediate;
rollback;
