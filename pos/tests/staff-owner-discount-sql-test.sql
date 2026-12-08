-- Disposable PostgreSQL only. Never hosted.
-- An owner-badge shift may hand a discounted cart to the customer: the server
-- computes the discount and total itself. Out-of-range discounts and tax stay
-- refused. (Cashier discounts are refused in staging-staff-authorized-begin-sql-test.sql.)
BEGIN;
INSERT INTO auth.users(id) VALUES ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
INSERT INTO public.pos_registers(id,owner_id,label) VALUES
 ('88888888-8888-4888-8888-888888888888','cccccccc-cccc-4ccc-8ccc-cccccccccccc','CI owner discount register');
INSERT INTO public.stock_items(id,sku,product_name,color,size,quantity)
 VALUES ('55555555-5555-4555-8555-555555555555','DISC-CI-M','Discount CI Tee','Black','M',9);
INSERT INTO public.inventory_catalog(name,inventory_type,price_cents,is_active)
 VALUES ('Discount CI Tee','sales',2500,true);
INSERT INTO public.pos_variant_details(stock_id,price_cents,taxable,category,product_type)
 VALUES ('55555555-5555-4555-8555-555555555555',2500,true,'Apparel','tee');
INSERT INTO public.pos_staff_credentials(id,auth_user_id,first_name,staff_role,badge_digest,pin_hash)
 VALUES ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-cccccccccccc','CI Owner','owner',
 extensions.digest(repeat('O',32),'sha256'),extensions.crypt('654321',extensions.gen_salt('bf')));
INSERT INTO public.pos_staff_register_grants(register_id,staff_id,owner_id,granted_by)
 VALUES ('88888888-8888-4888-8888-888888888888','dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
-- A verified owner shift, as pos_staff_start_shift would create it.
INSERT INTO public.pos_staff_shifts(id,staff_id,auth_user_id,secret_digest,credential_version,expires_at)
 VALUES ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',extensions.digest(repeat('a',64),'sha256'),1,now()+interval '1 hour');
DO $test$
DECLARE
 v_shift uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 v_reg uuid:='88888888-8888-4888-8888-888888888888';
 v_items jsonb:=jsonb_build_array(jsonb_build_object('stock_id','55555555-5555-4555-8555-555555555555',
  'qty',2,'unit_cents',2500,'service','Apparel','taxable',true));
 v_checkout uuid; c public.pos_checkouts%rowtype;
BEGIN
 PERFORM set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
 BEGIN
  PERFORM public.pos_staff_begin_checkout(v_shift,repeat('a',64),v_reg,v_items,10001,0,null);
  RAISE EXCEPTION 'Discount over 100 percent was accepted';
 EXCEPTION WHEN others THEN
  IF SQLERRM='Discount over 100 percent was accepted' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.pos_staff_begin_checkout(v_shift,repeat('a',64),v_reg,v_items,-1,0,null);
  RAISE EXCEPTION 'Negative discount was accepted';
 EXCEPTION WHEN others THEN
  IF SQLERRM='Negative discount was accepted' THEN RAISE; END IF;
 END;
 BEGIN
  PERFORM public.pos_staff_begin_checkout(v_shift,repeat('a',64),v_reg,v_items,1000,800,null);
  RAISE EXCEPTION 'Tax was accepted with a discount';
 EXCEPTION WHEN others THEN
  IF SQLERRM='Tax was accepted with a discount' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.pos_checkouts WHERE register_id=v_reg) THEN
  RAISE EXCEPTION 'A refused request created a checkout';
 END IF;
 -- 10% off two $25 tees: subtotal $50.00, discount $5.00, total $45.00.
 v_checkout:=public.pos_staff_begin_checkout(v_shift,repeat('a',64),v_reg,v_items,1000,0,null);
 SELECT * INTO c FROM public.pos_checkouts WHERE id=v_checkout;
 IF NOT FOUND OR c.discount_bps<>1000 OR c.subtotal_cents<>5000 OR c.discount_cents<>500
    OR c.tax_cents<>0 OR c.total_cents<>4500 OR c.status<>'awaiting_customer' THEN
  RAISE EXCEPTION 'Owner discount checkout totals wrong: bps % subtotal % discount % tax % total % status %',
   c.discount_bps,c.subtotal_cents,c.discount_cents,c.tax_cents,c.total_cents,c.status;
 END IF;
 RAISE NOTICE 'PASS: owner-badge discount computed by the server (5000 - 500 = 4500); out-of-range discount and tax refused';
END $test$;
ROLLBACK;
