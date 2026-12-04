-- REVIEW ONLY. Apply after the three preorder backend/payment drafts.
-- No public checkout creator, feature enablement, or physical stock writes.
-- Existing tender RPCs remain the authorization authority. A deferred
-- invariant makes an unwrapped legacy settlement roll back at commit.
begin;
create function pos_internal.showroom_assert_checkout_integrity(p_checkout uuid,p_sale uuid default null)
returns void language plpgsql security invoker set search_path='' as $$
declare
 c public.pos_checkouts%rowtype;
 b pos_internal.showroom_pos_payment_bindings%rowtype;
 s public.pos_sales%rowtype;
 h pos_internal.showroom_preorder_batches%rowtype;
 o pos_internal.showroom_paid_order_outbox%rowtype;
begin
 select * into c from public.pos_checkouts where id=p_checkout;
 select * into b from pos_internal.showroom_pos_payment_bindings where checkout_id=p_checkout;
 if p_sale is not null then
  select * into s from public.pos_sales where id=p_sale;
 else
  select * into s from public.pos_sales where checkout_id=p_checkout;
 end if;
 if b.checkout_id is null then
  -- Marker-bearing nonstock lines are never ordinary retail merchandise.
  if exists(select 1 from jsonb_array_elements(case when jsonb_typeof(c.items)='array' then c.items else '[]'::jsonb end) j where j ? 'preorder_variant_id')
  or exists(select 1 from jsonb_array_elements(case when jsonb_typeof(s.snapshot->'items')='array' then s.snapshot->'items' else '[]'::jsonb end) j where j ? 'preorder_variant_id')
  then raise exception 'Preorder checkout has no binding'; end if;
  return;
 end if;
 select * into strict h from pos_internal.showroom_preorder_batches
 where channel='pos' and request_id=b.request_id;
 if c.id is null or c.items is distinct from b.items
 or c.owner_id is distinct from b.owner_id or c.register_id is distinct from b.register_id
 or c.total_cents is distinct from h.total_cents or c.subtotal_cents is distinct from h.total_cents
 or c.tax_cents is distinct from 0 or c.discount_cents is distinct from 0
 then raise exception 'Bound preorder checkout changed'; end if;
 if s.id is null and c.status<>'completed' and not coalesce(c.cash_handoff_complete,false) then
  if h.state='paid' then raise exception 'Paid preorder sale missing'; end if;
  return;
 end if;
 select * into o from pos_internal.showroom_paid_order_outbox where request_id=b.request_id;
 if c.status is distinct from 'completed' or s.id is null or s.checkout_id is distinct from c.id
 or s.owner_id is distinct from b.owner_id or s.snapshot->'items' is distinct from b.items
 or s.total_cents is distinct from h.total_cents or s.subtotal_cents is distinct from h.total_cents
 or s.tax_cents is distinct from 0 or s.discount_cents is distinct from 0
 or s.tendered_cents::bigint-s.change_cents is distinct from h.total_cents::bigint
 or h.state is distinct from 'paid' or h.pos_sale_id is distinct from s.id
 or h.paid_method is distinct from s.payment_method
 or s.payment_method not in ('cash','venmo')
 or o.sale_id is distinct from s.id
 or o.payload->>'request_id' is distinct from b.request_id::text
 or o.payload->>'checkout_id' is distinct from c.id::text
 or o.payload->>'paid_cents' is distinct from h.total_cents::text
 or o.payload->>'method' is distinct from s.payment_method
 then raise exception 'Preorder settlement must finalize atomically'; end if;
 if s.payment_method='cash' and c.payment_preference='cash' then return; end if;
 if s.payment_method='venmo' and c.payment_preference='venmo_info' and s.change_cents=0
 and exists(select 1 from public.pos_external_payment_approvals a
 where a.checkout_id=c.id and a.sale_id=s.id and a.owner_id=b.owner_id
 and a.approved_by=b.owner_id and a.method='venmo' and a.total_cents=h.total_cents)
 then return; end if;
 raise exception 'Preorder payment evidence unavailable';
end $$;
revoke all on function pos_internal.showroom_assert_checkout_integrity(uuid,uuid) from public,anon,authenticated,service_role;

-- Trigger-only definer: deferred events may run after a public definer RPC
-- returns to authenticated. No caller arguments, writes, or public EXECUTE.
create function pos_internal.showroom_guard_checkout_row()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform pos_internal.showroom_assert_checkout_integrity(new.id,null);
 return null;
end $$;
revoke all on function pos_internal.showroom_guard_checkout_row() from public,anon,authenticated,service_role;

create function pos_internal.showroom_guard_sale_row()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' then
  if old.checkout_id is distinct from new.checkout_id then
   perform pos_internal.showroom_assert_checkout_integrity(old.checkout_id,null);
  end if;
 end if;
 perform pos_internal.showroom_assert_checkout_integrity(new.checkout_id,new.id);
 return null;
end $$;
revoke all on function pos_internal.showroom_guard_sale_row() from public,anon,authenticated,service_role;

create constraint trigger showroom_preorder_checkout_guard
after insert or update on public.pos_checkouts
deferrable initially deferred for each row
execute function pos_internal.showroom_guard_checkout_row();
create constraint trigger showroom_preorder_sale_guard
after insert or update on public.pos_sales
deferrable initially deferred for each row
execute function pos_internal.showroom_guard_sale_row();
commit;
