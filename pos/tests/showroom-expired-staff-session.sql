-- QA only: run AFTER the disposable CI schema/bootstrap in pos-tests.yml.
-- Explicit database guard, fake fixtures, and rollback; never run on hosted Supabase.
BEGIN;
DO $guard$
BEGIN
 IF current_database() <> 'pos_test' OR
    (inet_server_addr() IS NOT NULL AND inet_server_addr() NOT IN ('127.0.0.1'::inet,'::1'::inet))
 THEN RAISE EXCEPTION 'QA test requires local disposable pos_test database'; END IF;
END $guard$;
INSERT INTO auth.users(id) VALUES ('eaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
INSERT INTO public.pos_registers(id,owner_id,label,active)
 VALUES ('ebbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','11111111-1111-4111-8111-111111111111','QA expiry fixture',true);
INSERT INTO public.stock_items(id,sku,product_name,color,size,quantity)
 VALUES ('eccccccc-cccc-4ccc-8ccc-cccccccccccc','QA-EXPIRY-M','QA Expiry Hoodie','Navy','M',4);
INSERT INTO public.inventory_catalog(name,inventory_type,price_cents,is_active)
 VALUES ('QA Expiry Hoodie','sales',4500,true);
INSERT INTO public.pos_variant_details(stock_id,price_cents,taxable,category,product_type)
 VALUES ('eccccccc-cccc-4ccc-8ccc-cccccccccccc',4500,true,'Apparel','hoodie');
INSERT INTO public.pos_staff_credentials(auth_user_id,first_name,staff_role,badge_digest,pin_hash)
 VALUES ('eaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','QA expiry cashier','cashier',
  extensions.digest(repeat('Q',32),'sha256'),extensions.crypt('987654',extensions.gen_salt('bf')));
DO $qa$
DECLARE
 owner_id uuid:='11111111-1111-4111-8111-111111111111';
 staff_id uuid:='eaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 reg_id uuid:='ebbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 item_id uuid:='eccccccc-cccc-4ccc-8ccc-cccccccccccc';
 login jsonb; shift_id uuid; secret text; items jsonb; checkout_id uuid;
BEGIN
 PERFORM set_config('request.jwt.claim.sub',owner_id::text,true);
 IF public.pos_staff_set_register_access(reg_id,staff_id,true) IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'QA fixture grant failed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',staff_id::text,true);
 login:=public.pos_staff_start_shift(repeat('Q',32),'000000',reg_id);
 IF login->>'ok' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Incorrect PIN accepted'; END IF;
 login:=public.pos_staff_start_shift(repeat('X',32),'987654',reg_id);
 IF login->>'ok' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Incorrect badge accepted'; END IF;
 login:=public.pos_staff_start_shift(repeat('Q',32),'987654',reg_id);
 IF login->>'ok' IS DISTINCT FROM 'true' OR login->>'role' IS DISTINCT FROM 'cashier'
 THEN RAISE EXCEPTION 'Positive cashier authentication failed'; END IF;
 shift_id:=(login->>'shift_id')::uuid; secret:=login->>'shift_secret';
 items:=jsonb_build_array(jsonb_build_object('stock_id',item_id,'qty',1,'unit_cents',4500,'service','Apparel','taxable',true));
 IF (public.pos_staff_resume_shift(shift_id,secret,repeat('Q',32),reg_id)->>'ok') IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Valid shift could not resume'; END IF;

 UPDATE public.pos_staff_shifts SET expires_at=now()-interval '1 second' WHERE id=shift_id;
 IF (public.pos_staff_resume_shift(shift_id,secret,repeat('Q',32),reg_id)->>'ok') IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'Expired shift resumed'; END IF;
 BEGIN
  PERFORM public.pos_staff_begin_checkout(shift_id,secret,reg_id,items,0,0,null);
  RAISE EXCEPTION 'Expired shift created checkout';
 EXCEPTION WHEN others THEN
  IF SQLERRM <> 'Employee checkout denied' THEN RAISE; END IF;
 END;

 UPDATE public.pos_staff_shifts SET expires_at=now()+interval '1 hour',revoked_at=now() WHERE id=shift_id;
 IF (public.pos_staff_resume_shift(shift_id,secret,repeat('Q',32),reg_id)->>'ok') IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'Revoked shift resumed'; END IF;
 BEGIN
  PERFORM public.pos_staff_begin_checkout(shift_id,secret,reg_id,items,0,0,null);
  RAISE EXCEPTION 'Revoked shift created checkout';
 EXCEPTION WHEN others THEN
  IF SQLERRM <> 'Employee checkout denied' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.pos_checkouts WHERE register_id=reg_id)
 THEN RAISE EXCEPTION 'Denied sessions caused checkout side effects'; END IF;

 -- Positive control with the same payload proves it is not intrinsically invalid.
 UPDATE public.pos_staff_shifts SET revoked_at=null WHERE id=shift_id;
 checkout_id:=public.pos_staff_begin_checkout(shift_id,secret,reg_id,items,0,0,null);
 IF NOT EXISTS(SELECT 1 FROM public.pos_checkouts WHERE id=checkout_id AND total_cents=4500)
 THEN RAISE EXCEPTION 'Positive checkout control failed'; END IF;
 IF has_function_privilege('anon','public.pos_staff_start_shift(text,text,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.pos_staff_begin_checkout(uuid,text,uuid,jsonb,integer,integer,uuid)','EXECUTE')
 OR has_function_privilege('anon','public.pos_staff_resume_shift(uuid,text,text,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Anonymous role has staff RPC execute privilege'; END IF;
 RAISE NOTICE 'PASS: wrong badge/PIN, expired/revoked shifts, positive checkout, anonymous staff grants';
END $qa$;
ROLLBACK;
