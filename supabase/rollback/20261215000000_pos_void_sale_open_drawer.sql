-- Restores pos_manual_adjustment and pos_manual_adjustment_internal exactly as they were before 20261215 (void sale + open drawer).
CREATE OR REPLACE FUNCTION public.pos_manual_adjustment_internal(p_shift uuid, p_secret text, p_register uuid, p_action text, p_sale uuid DEFAULT NULL::uuid, p_request uuid DEFAULT NULL::uuid, p_amount integer DEFAULT NULL::integer, p_method text DEFAULT NULL::text, p_reason text DEFAULT NULL::text, p_confirmed boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare staff uuid; sale public.pos_sales%rowtype; previous public.pos_manual_refunds%rowtype; remaining integer;
begin
 select c.id into strict staff from public.pos_staff_shifts sh
 join public.pos_staff_credentials c on c.id=sh.staff_id
 join public.pos_registers r on r.id=p_register and r.active and r.owner_id=auth.uid()
 where sh.id=p_shift and sh.auth_user_id=auth.uid() and sh.revoked_at is null and sh.expires_at>now()
 and length(p_secret)=64 and sh.secret_digest=extensions.digest(p_secret,'sha256')
 and c.enabled and c.credential_version=sh.credential_version and c.staff_role='owner' and public.is_persen_admin()
 for share of c,sh,r;
 if p_action='list' then
 return jsonb_build_object('sales',coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc) from
 (select s.id,s.created_at,s.total_cents,s.payment_method,s.total_cents-coalesce((select sum(f.amount_cents) from public.pos_manual_refunds f where f.sale_id=s.id),0) available,
 exists(select 1 from public.pos_merchandise_returns m where m.sale_id=s.id) returned
 from public.pos_sales s join public.pos_checkouts ch on ch.id=s.checkout_id where s.owner_id=auth.uid() and ch.register_id=p_register and (p_sale is null or s.id=p_sale) order by s.created_at desc limit 100) q),'[]'::jsonb));
 end if;
 if p_confirmed is distinct from true or p_reason is null or length(trim(p_reason)) not between 1 and 250 then raise exception 'Confirmation and reason required'; end if;
 select s.* into strict sale from public.pos_sales s join public.pos_checkouts ch on ch.id=s.checkout_id where s.id=p_sale and s.owner_id=auth.uid() and ch.register_id=p_register for update of s;
 if p_action='return' then
 insert into public.pos_merchandise_returns values(sale.id,staff,trim(p_reason),now()) on conflict(sale_id) do nothing;
 elsif p_action='refund' then
 select * into previous from public.pos_manual_refunds where id=p_request;
 if found then
 if previous.sale_id=sale.id and previous.staff_id=staff and previous.amount_cents=p_amount and previous.reimbursement_method=p_method and previous.reason=trim(p_reason) then return jsonb_build_object('ok',true); end if;
 raise exception 'Conflicting request';
 end if;
 select sale.total_cents-coalesce(sum(amount_cents),0) into remaining from public.pos_manual_refunds where sale_id=sale.id;
 if p_amount is null or p_amount<=0 or p_amount>remaining then raise exception 'Amount exceeds refundable balance'; end if;
 insert into public.pos_manual_refunds(id,sale_id,staff_id,amount_cents,reimbursement_method,reason) values(p_request,sale.id,staff,p_amount,p_method,trim(p_reason));
 else raise exception 'Invalid action'; end if;
 return jsonb_build_object('ok',true);
end $function$;

CREATE OR REPLACE FUNCTION public.pos_manual_adjustment(p_shift uuid, p_secret text, p_register uuid, p_action text, p_sale uuid DEFAULT NULL::uuid, p_request uuid DEFAULT NULL::uuid, p_amount integer DEFAULT NULL::integer, p_method text DEFAULT NULL::text, p_reason text DEFAULT NULL::text, p_confirmed boolean DEFAULT false, p_original uuid DEFAULT NULL::uuid, p_replacement uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare visible jsonb; lines jsonb; choices jsonb; chosen jsonb; prev public.pos_item_exchanges%rowtype; discounted integer; used integer;
begin
 visible:=public.pos_manual_adjustment_internal(p_shift,p_secret,p_register,'list',p_sale);
 if p_action='list' then return visible;end if;
 if p_sale is null or jsonb_array_length(visible->'sales')<>1 then raise exception 'Choose an original sale';end if;
 select ch.items,s.discount_cents into strict lines,discounted from public.pos_sales s join public.pos_checkouts ch on ch.id=s.checkout_id where s.id=p_sale for update of s;
 if p_action in ('return','refund') then
 if exists(select 1 from public.pos_item_exchanges where sale_id=p_sale) then raise exception 'An exchanged sale needs manual review';end if;
 return public.pos_manual_adjustment_internal(p_shift,p_secret,p_register,p_action,p_sale,p_request,p_amount,p_method,p_reason,p_confirmed);
 end if;
 if p_action not in ('exchange_options','exchange') then raise exception 'Unsupported action';end if;
 if discounted<>0 or exists(select 1 from public.pos_merchandise_returns where sale_id=p_sale) or exists(select 1 from public.pos_manual_refunds where sale_id=p_sale) then raise exception 'Discounted, returned or refunded sale needs manual review';end if;
 if p_action='exchange_options' then
 select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.product_name,'size',i.size,'color',i.color,'price',v.price_cents,'taxable',v.taxable) order by i.product_name,i.color,i.size),'[]') into choices from public.stock_items i join public.pos_variant_details v on v.stock_id=i.id where i.quantity>0 and exists(select 1 from jsonb_array_elements(lines) l where (l->>'unit_cents')::int=v.price_cents and (l->>'taxable')::boolean=v.taxable);
 return jsonb_build_object('originals',(select coalesce(jsonb_agg(l),'[]') from jsonb_array_elements(lines) l where (l->>'qty')::integer>(select count(*) from public.pos_item_exchanges e where e.sale_id=p_sale and e.original_id=(l->>'stock_id')::uuid)),'choices',choices);
 end if;
 if p_confirmed is distinct from true or p_original=p_replacement or p_request is null then raise exception 'Confirm the exchange';end if;
 select * into prev from public.pos_item_exchanges where id=p_request;
 if found then
 if prev.sale_id=p_sale and prev.original_id=p_original and prev.replacement_id=p_replacement then return jsonb_build_object('ok',true);end if;
 raise exception 'Conflicting exchange';end if;
 select l into strict chosen from jsonb_array_elements(lines) l where (l->>'stock_id')::uuid=p_original;
 select count(*) into used from public.pos_item_exchanges where sale_id=p_sale and original_id=p_original;
 if used >= (chosen->>'qty')::integer then raise exception 'Already exchanged';end if;
 perform id from public.stock_items where id in (p_original,p_replacement) order by id for update;
 perform 1 from public.pos_variant_details where stock_id=p_replacement and price_cents=(chosen->>'unit_cents')::integer and taxable=(chosen->>'taxable')::boolean for share;
 if not found then raise exception 'Replacement must have the same value and tax treatment';end if;
 update public.stock_items set quantity=quantity-1 where id=p_replacement and quantity>0;
 if not found then raise exception 'Replacement sold out';end if;
 update public.stock_items set quantity=quantity+1 where id=p_original;
 if not found then raise exception 'Original inventory item unavailable';end if;
 insert into public.pos_item_exchanges(id,sale_id,original_id,replacement_id,staff_id) select p_request,p_sale,p_original,p_replacement,staff_id from public.pos_staff_shifts where id=p_shift;
 return jsonb_build_object('ok',true);
end $function$;

drop policy if exists pos_manual_refunds_owner_select on public.pos_manual_refunds;
drop policy if exists pos_merchandise_returns_owner_select on public.pos_merchandise_returns;
revoke select on public.pos_manual_refunds, public.pos_merchandise_returns from authenticated;
