-- POS / Christmas shop project. Adds one owner action to public.holiday_manage: 'details'
-- (correct a Christmas order's name, email, phone, gift message and, for shipping orders not yet
-- shipped, the address). Every other action is unchanged, character for character.
-- Only orders' contact columns are written; the change is logged in holiday_shop.actions like every
-- owner action. No customer email is sent. No table, policy or grant changes.
-- Rollback: run supabase/rollback/20261209220000_holiday_manage_before_details.sql (the exact
-- previous function, prosrc md5 a653fbaa738ae9b29762ab195b6b818e).
create or replace function public.holiday_manage(p_actor uuid, p_request uuid, p_change jsonb)
 returns boolean
 language plpgsql
 set search_path to ''
as $function$
declare o holiday_shop.orders%rowtype;l holiday_shop.lines%rowtype; action text:=p_change->>'action'; n int; old holiday_shop.actions%rowtype; v_id uuid; v_price int;
begin
 if p_actor is null or p_request is null then raise exception 'Owner verification required';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request::text,7));
 select * into old from holiday_shop.actions where id=p_request;
 if found then if old.request=p_change and old.actor=p_actor then return true;end if; raise exception 'Conflicting request';end if;
 insert into holiday_shop.actions values(p_request,p_actor,p_change,now());perform holiday_shop.expire();
 if action in ('stock','cost') then
  v_id:=(p_change->>'variant')::uuid;n:=(p_change->>'value')::int;
  if not exists(select from holiday_shop.variants where stock_id=v_id) or n is null or n not between 0 and 100000 then raise exception 'Check the variant and amount';end if;
  if action='stock' then
   update public.stock_items set quantity=n,updated_at=now() where id=v_id and quantity=(p_change->>'expected')::int;
   if not found then raise exception 'Inventory changed. Refresh before editing the count';end if;
  else update holiday_shop.variants set unit_cost=n where stock_id=v_id;end if;
 elsif action='discount_create' then
  insert into holiday_shop.discount_codes(code,kind,value,minimum_cents,max_uses,per_customer,starts_at,ends_at,active) values(upper(trim(p_change->>'code')),p_change->>'kind',(p_change->>'value')::integer,(p_change->>'minimum')::integer,(p_change->>'max_uses')::integer,(p_change->>'per_customer')::integer,(p_change->>'starts_at')::timestamptz,(p_change->>'ends_at')::timestamptz,false);
 elsif action='discount_status' then
  if jsonb_typeof(p_change->'active') is distinct from 'boolean' then raise exception 'Check discount status';end if;
  update holiday_shop.discount_codes set active=(p_change->>'active')::boolean where code=upper(trim(p_change->>'code'));
  if not found then raise exception 'Discount code unavailable';end if;
 elsif action='film' then
  update holiday_shop.settings set video_path=nullif(p_change->>'video',''),poster_path=nullif(p_change->>'poster','');
 else
  select * into strict o from holiday_shop.orders where id=(p_change->>'order')::uuid for update;
  case action
  when 'details' then
   -- Owner correction of contact details only. Items, prices, payment and fulfillment type never change here.
   if jsonb_typeof(p_change->'name') is distinct from 'string' or jsonb_typeof(p_change->'email') is distinct from 'string' or jsonb_typeof(p_change->'phone') is distinct from 'string' or jsonb_typeof(p_change->'gift') is distinct from 'string' or length(trim(p_change->>'name')) not between 2 and 100 or length(trim(p_change->>'email'))>254 or lower(trim(p_change->>'email')) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' or length(trim(p_change->>'phone')) not between 7 and 32 or trim(p_change->>'phone') !~ '^[0-9+(). -]+$' or length(trim(p_change->>'gift'))>250 then raise exception 'Check the name, email, phone and gift message';end if;
   if o.fulfillment='shipping' and (jsonb_typeof(p_change->'address') is distinct from 'string' or length(trim(p_change->>'address')) not between 10 and 300) then raise exception 'Check the shipping address';end if;
   if o.fulfillment='shipping' and o.shipped_at is not null and trim(p_change->>'address')<>o.address then raise exception 'This order already shipped, so its address cannot change';end if;
   update holiday_shop.orders set contact_name=trim(p_change->>'name'),email=lower(trim(p_change->>'email')),phone=trim(p_change->>'phone'),gift_message=trim(p_change->>'gift'),address=case when o.fulfillment='shipping' then trim(p_change->>'address') else address end where id=o.id;
  when 'estimate' then update holiday_shop.orders set estimated_date=nullif(p_change->>'date','')::date where id=o.id;
  when 'ship' then
   if o.fulfillment<>'shipping' or o.status<>'ready' or o.paid<>o.total or o.refunded<>0 or coalesce(p_change->>'carrier','') not in ('USPS','UPS','FedEx','Other') or coalesce(p_change->>'tracking','') !~ '^[A-Za-z0-9-]{5,64}$' then raise exception 'Verify full payment, carrier, tracking and readiness before recording shipment';end if;
   update holiday_shop.orders set carrier=p_change->>'carrier',tracking_number=p_change->>'tracking',shipped_at=now(),status='fulfilled',expires_at=null where id=o.id;
  when 'confirm','ready','fulfill' then
   if action='fulfill' and o.fulfillment='shipping' then raise exception 'Record carrier and tracking to mark shipped';end if;
   if action='fulfill' and (o.status<>'ready' or o.refunded<>0) then raise exception 'Only a ready, fully paid, unrefunded order can be fulfilled';end if;
   if o.status not in ('reserved','confirmed','ready') or (action='confirm' and o.status='ready') or (action='fulfill' and o.paid<>o.total) then raise exception 'Check order and payment status first';end if;
   if o.method='venmo' and o.paid<>o.total then raise exception 'Verify the Venmo payment first';end if;
   update holiday_shop.orders set status=case action when 'confirm' then 'confirmed' when 'ready' then 'ready' else 'fulfilled' end,expires_at=case when o.paid=o.total then null else o.expires_at end where id=o.id;
  when 'paid' then
   if (p_change->>'method') is distinct from o.method or (p_change->>'cents')::int is distinct from o.total then raise exception 'Enter the exact payment received';end if;
   if o.status not in ('reserved','confirmed','ready') or o.paid<>0 then raise exception 'This order cannot accept this payment';end if;
   update holiday_shop.orders set paid=total,expires_at=null,status=case when status='reserved' then 'confirmed' else status end where id=o.id;
  when 'cancel' then
   if o.status not in ('reserved','confirmed','ready') or o.paid<>o.refunded then raise exception 'Only unpaid or fully refunded active orders can be cancelled';end if;
   perform holiday_shop.release_order(o.id);update holiday_shop.orders set status='cancelled',expires_at=null where id=o.id;
  when 'refund' then
   n:=(p_change->>'cents')::int;if n is null or n<=0 or n>o.paid-o.refunded then raise exception 'Refund exceeds payment received';end if;
   update holiday_shop.orders set refunded=refunded+n where id=o.id;
  when 'return' then
   if o.status<>'fulfilled' then raise exception 'Only fulfilled items can be returned';end if;
   select * into strict l from holiday_shop.lines where order_id=o.id and stock_id=(p_change->>'variant')::uuid for update;
   n:=(p_change->>'qty')::int;if n is null or n<=0 or n>l.qty-l.returned then raise exception 'Return exceeds remaining units';end if;
   update holiday_shop.lines set returned=returned+n where order_id=o.id and stock_id=l.stock_id;
   if p_change->>'restock'='true' then update public.stock_items set quantity=quantity+n,updated_at=now() where id=l.stock_id;end if;
  else raise exception 'Unknown order action';end case;
  if action in ('paid','estimate','ready','ship','cancel','fulfill') then
   insert into holiday_shop.mail(order_id,kind,snapshot)
   select id,'event-'||action||'-'||p_request::text,jsonb_build_object('status',status,'paid',paid,'refunded',refunded,'estimated_date',estimated_date,'carrier',carrier,'tracking_number',tracking_number,'shipped_at',shipped_at,'event',action) from holiday_shop.orders where id=o.id
   on conflict(order_id,kind) do nothing;
  end if;
 end if;
 return true;
end$function$;
