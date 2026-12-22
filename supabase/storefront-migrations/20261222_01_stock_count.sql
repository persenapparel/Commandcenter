-- Stock count import and youth sizes (Dec 22, 2026). Storefront project (icxeuhkqxxhdkfdappio).
-- 1. inventory_import_count: saves a pasted stock count in one transaction (owner only).
--    mode 'set' = the counted number replaces what Stock had for that product, color and size.
--    mode 'add' = the number is added (a box of blanks just came in).
--    Products it hasn't seen are added to inventory_catalog as the type chosen (Blanks or Sales Products),
--    with no price. An existing product keeps its type, price and spelling.
-- 2. inventory_save_size_grid: same as before, but also takes youth sizes YXS, YS, YM, YL, YXL.
-- No table changes. Nothing else changes. Rollback: 20261222_01_stock_count_ROLLBACK.sql.

create or replace function public.inventory_import_count(p_items jsonb, p_mode text default 'set', p_type text default 'blanks')
returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_row jsonb;
  v_name text; v_color text; v_size text; v_q integer;
  v_cat text; v_id uuid; v_old integer;
  v_added int := 0; v_changed int := 0; v_same int := 0; v_products int := 0; v_total bigint := 0;
begin
  if auth.uid() is null or not public.is_persen_admin() then raise exception 'Owner access required'; end if;
  if p_mode is null or p_mode not in ('set','add') then raise exception 'Choose set or add'; end if;
  if p_type is null or p_type not in ('blanks','sales') then raise exception 'Choose Blanks or Sales Products'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 2000 then
    raise exception 'Send between 1 and 2000 sizes at a time';
  end if;
  -- Every row is checked before anything is saved.
  for v_row in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_row) is distinct from 'object' then raise exception 'Invalid row'; end if;
    v_name := btrim(coalesce(v_row->>'product',''));
    v_color := btrim(coalesce(v_row->>'color',''));
    v_size := upper(btrim(coalesce(v_row->>'size','')));
    if char_length(v_name) not between 1 and 140 then raise exception 'Product name must be 1 to 140 letters'; end if;
    if char_length(v_color) not between 1 and 60 then raise exception 'Color must be 1 to 60 letters (%)', v_name; end if;
    if v_size not in ('YXS','YS','YM','YL','YXL','XS','S','M','L','XL','2XL','3XL','4XL','5XL','OS') then
      raise exception 'Unknown size % for %', v_size, v_name;
    end if;
    if coalesce(v_row->>'quantity','') !~ '^(0|[1-9][0-9]{0,6})$' or (v_row->>'quantity')::integer > 1000000 then
      raise exception 'Quantity must be a whole number up to one million (% % %)', v_name, v_color, v_size;
    end if;
  end loop;
  if exists (select 1 from jsonb_array_elements(p_items) i
             group by lower(btrim(i->>'product')), lower(btrim(i->>'color')), upper(btrim(i->>'size')) having count(*) > 1) then
    raise exception 'The same product, color and size appear twice. Add them together first';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('persen_inventory_import'));
  for v_row in select value from jsonb_array_elements(p_items) loop
    v_name := btrim(v_row->>'product');
    v_color := btrim(v_row->>'color');
    v_size := upper(btrim(v_row->>'size'));
    v_q := (v_row->>'quantity')::integer;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(lower(v_name)));
    -- Use the product's existing spelling, so "gildan 64000" lands on "Gildan 64000".
    select name into v_cat from public.inventory_catalog where lower(name) = lower(v_name);
    if v_cat is null then
      select product_name into v_cat from public.stock_items where lower(btrim(product_name)) = lower(v_name) limit 1;
      if v_cat is null then v_products := v_products + 1; end if;
      v_cat := coalesce(v_cat, v_name);
      insert into public.inventory_catalog(name, inventory_type, price_cents, updated_at)
        values (v_cat, p_type, null, now()) on conflict do nothing;
    end if;
    v_name := v_cat;
    select id, quantity into v_id, v_old from public.stock_items
      where lower(btrim(product_name)) = lower(v_name) and lower(btrim(color)) = lower(v_color) and lower(btrim(size)) = lower(v_size)
      for update;
    if v_id is null then
      if v_q > 0 then
        insert into public.stock_items(sku, product_name, color, size, quantity, reorder_at)
          values ('PAH-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,20)), v_name, v_color, v_size, v_q, 5);
        v_added := v_added + 1;
      else
        v_same := v_same + 1;
      end if;
      v_total := v_total + v_q;
    else
      if p_mode = 'add' then
        if v_old + v_q > 1000000 then raise exception 'That would put % % % over one million', v_name, v_color, v_size; end if;
        v_q := v_old + v_q;
      end if;
      if v_q = v_old then
        v_same := v_same + 1;
        update public.stock_items set updated_at = now() where id = v_id;  -- counted today, even if unchanged
      else
        update public.stock_items set quantity = v_q, updated_at = now() where id = v_id;
        v_changed := v_changed + 1;
      end if;
      v_total := v_total + v_q;
    end if;
    v_id := null; v_old := null; v_cat := null;
  end loop;
  return jsonb_build_object('added', v_added, 'changed', v_changed, 'unchanged', v_same, 'new_products', v_products, 'units', v_total);
end
$function$;
revoke all on function public.inventory_import_count(jsonb, text, text) from public, anon;
grant execute on function public.inventory_import_count(jsonb, text, text) to authenticated;

-- Same as inventory/inventory-actions-2026.sql, with youth sizes added to the allowed list.
create or replace function public.inventory_save_size_grid(
  p_name text,p_type text,p_price_cents integer,p_items jsonb
) returns jsonb language plpgsql security definer set search_path = ''
as $function$
declare
  v_name text:=btrim(coalesce(p_name,''));
  v_row jsonb;
  v_color text;
  v_size text;
  v_quantity integer;
  v_count integer;
  v_existing uuid;
  v_n integer:=0;
  v_total bigint:=0;
begin
  if auth.uid() is null or not public.is_persen_admin() then raise exception 'Owner access required';end if;
  if char_length(v_name) not between 1 and 140 or p_type not in ('blanks','sales') then raise exception 'Invalid product details';end if;
  if p_type='sales' and (p_price_cents is null or p_price_cents<0 or p_price_cents>100000000) then
    raise exception 'Set a valid sale price';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)<1 or jsonb_array_length(p_items)>200 then
    raise exception 'Choose between 1 and 200 color/size quantities';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(lower(v_name)));
  if exists(select 1 from public.inventory_catalog where lower(name)=lower(v_name) and name<>v_name) then
    raise exception 'This product already exists with different capitalization';
  end if;
  insert into public.inventory_catalog(name,inventory_type,price_cents,updated_at)
    values(v_name,p_type,case when p_type='sales' then p_price_cents else null end,now())
    on conflict(name) do update set inventory_type=excluded.inventory_type,price_cents=excluded.price_cents,updated_at=now();
  for v_row in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_row) is distinct from 'object' then raise exception 'Invalid size row';end if;
    v_color:=btrim(coalesce(v_row->>'color',''));
    v_size:=upper(btrim(coalesce(v_row->>'size','')));
    if v_color='' or length(v_color)>60 or v_size not in
      ('YXS','YS','YM','YL','YXL','XS','S','M','L','XL','2XL','3XL','4XL','5XL','OS')
      or (v_row->>'quantity') !~ '^(0|[1-9][0-9]{0,6})$' then raise exception 'Invalid color, size or quantity';end if;
    v_quantity:=(v_row->>'quantity')::integer;
    if v_quantity>1000000 then raise exception 'Quantity cannot exceed one million';end if;
    if exists(select 1 from jsonb_array_elements(p_items) i
      where lower(btrim(i->>'color'))=lower(v_color) and upper(btrim(i->>'size'))=v_size
      group by lower(btrim(i->>'color')),upper(btrim(i->>'size')) having count(*)>1) then
      raise exception 'Duplicate color and size row';
    end if;
    select count(*),(array_agg(id))[1] into v_count,v_existing from public.stock_items
    where lower(product_name)=lower(v_name) and lower(color)=lower(v_color) and upper(size)=v_size;
    if v_count>1 then raise exception 'Multiple inventory rows for % / %; resolve duplicates before editing',v_color,v_size;end if;
    if v_count=1 then
      update public.stock_items set quantity=v_quantity,updated_at=now() where id=v_existing;
    elsif v_quantity>0 then
      insert into public.stock_items(sku,product_name,color,size,quantity,reorder_at)
      values('PAH-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,20)),v_name,v_color,v_size,v_quantity,5);
    end if;
    v_total:=v_total+v_quantity;
    v_n:=v_n+1;
  end loop;
  return jsonb_build_object('updated',v_n,'total_in_submitted_grid',v_total);
end
$function$;
revoke all on function public.inventory_save_size_grid(text,text,integer,jsonb) from public,anon;
grant execute on function public.inventory_save_size_grid(text,text,integer,jsonb) to authenticated;
