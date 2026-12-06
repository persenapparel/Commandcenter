-- REVIEW ONLY: coordinate with website checkout update before deployment.
-- Holiday shop is hosted in the POS project; it can serve actual customers.
-- No existing orders, payments, inventory or release switches are changed.
begin;
do $guard$
declare old_source text;
begin
  select btrim(regexp_replace(prosrc, '\s+', ' ', 'g')) into old_source
    from pg_proc where oid = 'holiday_shop.shipping_fee(integer,text)'::regprocedure;
  if old_source is distinct from 'SELECT CASE WHEN p_fulfillment = ''pickup'' OR p_subtotal > 10000 THEN 0 ELSE 895 END'
     and old_source is distinct from 'SELECT CASE WHEN p_fulfillment = ''pickup'' OR p_subtotal >= 10000 THEN 0 ELSE 895 END' then
    raise exception 'Shipping function changed; review before applying';
  end if;
  if has_function_privilege('anon','holiday_shop.shipping_fee(integer,text)','EXECUTE')
     or has_function_privilege('authenticated','holiday_shop.shipping_fee(integer,text)','EXECUTE') then
    raise exception 'Unexpected shipping function grants';
  end if;
end $guard$;
create or replace function holiday_shop.shipping_fee(p_subtotal integer, p_fulfillment text)
returns integer language sql immutable strict set search_path to ''
as $function$
  SELECT CASE WHEN p_fulfillment = 'pickup' OR p_subtotal >= 10000 THEN 0 ELSE 895 END
$function$;
do $test$
begin
  if holiday_shop.shipping_fee(9999,'shipping') is distinct from 895
     or holiday_shop.shipping_fee(10000,'shipping') is distinct from 0
     or holiday_shop.shipping_fee(10001,'shipping') is distinct from 0
     or holiday_shop.shipping_fee(4500,'pickup') is distinct from 0
     or holiday_shop.shipping_fee(null,'shipping') is not null
     or has_function_privilege('anon','holiday_shop.shipping_fee(integer,text)','EXECUTE')
     or has_function_privilege('authenticated','holiday_shop.shipping_fee(integer,text)','EXECUTE') then
    raise exception 'Shipping policy regression';
  end if;
end $test$;
commit;
