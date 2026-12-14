-- Command Center: production line + Recycle bin + PIN-protected edit/delete of payments and orders.
-- Owner approved Dec 14, 2026. Additive only: one new nullable column, one new table, new functions,
-- and cc_delete_document also files a copy in the Recycle bin. No existing rows are changed.
--
-- Rollback: drop function cc_trash, cc_restore, cc_edit_payment, cc_payment_settle, cc_order_settle;
-- restore the previous cc_delete_document (git history, 20261210*/cc_delete_document); drop table
-- cc_recycle_bin (export it first if it holds anything); alter table business_invoices drop column production_stage.

-- 1. Production stage for approved (fully signed) invoices and estimates. NULL = just approved.
alter table public.business_invoices
  add column if not exists production_stage text
  check (production_stage is null or production_stage in ('approved','printing','ready','picked_up','shipped'));

-- 2. Recycle bin: a full copy of anything deleted from Command Center, so it can be restored.
create table if not exists public.cc_recycle_bin (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('document','invoice_payment','order_payment','website_order','manual_order','quote_request')),
  record_id uuid not null,
  label text not null default '',
  amount numeric(12,2),
  snapshot jsonb not null,
  deleted_at timestamptz not null default now(),
  deleted_by uuid,
  restored_at timestamptz,
  restored_by uuid
);
alter table public.cc_recycle_bin enable row level security;
drop policy if exists "owner reads recycle bin" on public.cc_recycle_bin;
create policy "owner reads recycle bin" on public.cc_recycle_bin for select to authenticated using (public.is_persen_admin());
revoke insert, update, delete on public.cc_recycle_bin from anon, authenticated;
create index if not exists cc_recycle_bin_open on public.cc_recycle_bin (deleted_at desc) where restored_at is null;

-- Keeps an invoice's status in step with its payments after an edit, delete or restore.
create or replace function public.cc_payment_settle(p_invoice uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare d public.business_invoices%rowtype; paid numeric(12,2);
begin
  select * into d from public.business_invoices where id = p_invoice for update;
  if not found or d.document_type <> 'Invoice' or d.status = 'Void' then return; end if;
  select coalesce(sum(amount),0) into paid from public.invoice_payments where invoice_id = p_invoice;
  if paid >= d.total and d.total > 0 and d.status <> 'Paid' then
    update public.business_invoices set status = 'Paid', updated_at = now() where id = p_invoice;
  elsif paid < d.total and d.status = 'Paid' then
    update public.business_invoices set status = 'Sent', updated_at = now() where id = p_invoice;
  end if;
  update public.payment_receipts r set total_paid = paid, balance_due = greatest(d.total - paid, 0)
   where r.invoice_id = p_invoice and r.source_type = 'invoice'
     and r.source_payment_id = (select id from public.invoice_payments where invoice_id = p_invoice order by created_at desc limit 1);
end $$;
revoke all on function public.cc_payment_settle(uuid) from public, anon, authenticated;

-- Same for a website order: payment status and the latest receipt follow its payments.
create or replace function public.cc_order_settle(p_order uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare o public.customer_orders%rowtype; paid numeric(12,2);
begin
  select * into o from public.customer_orders where id = p_order for update;
  if not found then return; end if;
  select coalesce(sum(amount),0) into paid from public.customer_order_payments where order_id = p_order;
  update public.customer_orders set payment_status = case
      when paid > 0 and paid >= o.item_subtotal then 'Paid'
      when paid > 0 then 'Partially paid'
      when o.payment_status in ('Paid','Partially paid') then 'Awaiting payment'
      else o.payment_status end, updated_at = now()
   where id = p_order;
  update public.payment_receipts r set total_paid = paid, balance_due = greatest(o.item_subtotal - paid, 0)
   where r.order_id = p_order and r.source_type = 'order'
     and r.source_payment_id = (select id from public.customer_order_payments where order_id = p_order order by created_at desc limit 1);
end $$;
revoke all on function public.cc_order_settle(uuid) from public, anon, authenticated;

-- 3a. Move one record to the Recycle bin (owner + PIN).
create or replace function public.cc_trash(p_kind text, p_id uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare e text; uid uuid := (select auth.uid()); snap jsonb; lbl text; amt numeric; inv uuid; ord uuid;
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  e := public.cc_pin_check(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if p_kind = 'document' then
    return public.cc_delete_document(p_id, p_pin);
  elsif p_kind = 'invoice_payment' then
    select jsonb_build_object('payment', to_jsonb(p), 'receipts',
             (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from payment_receipts r where r.source_type='invoice' and r.source_payment_id=p.id)),
           'Payment ' || to_char(p.amount,'FM999999990.00') || ' on ' || coalesce(b.invoice_number,'invoice'), p.amount, p.invoice_id
      into snap, lbl, amt, inv
      from invoice_payments p left join business_invoices b on b.id = p.invoice_id where p.id = p_id for update of p;
    if snap is null then return jsonb_build_object('ok', true, 'already', true); end if;
    delete from payment_receipts where source_type='invoice' and source_payment_id = p_id;
    delete from invoice_payments where id = p_id;
    perform public.cc_payment_settle(inv);
  elsif p_kind = 'order_payment' then
    select jsonb_build_object('payment', to_jsonb(p), 'receipts',
             (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from payment_receipts r where r.source_type='order' and r.source_payment_id=p.id)),
           'Payment ' || to_char(p.amount,'FM999999990.00') || ' on website order', p.amount, p.order_id
      into snap, lbl, amt, ord
      from customer_order_payments p where p.id = p_id for update;
    if snap is null then return jsonb_build_object('ok', true, 'already', true); end if;
    delete from payment_receipts where source_type='order' and source_payment_id = p_id;
    delete from customer_order_payments where id = p_id;
    perform public.cc_order_settle(ord);
  elsif p_kind = 'website_order' then
    select jsonb_build_object('order', to_jsonb(o),
             'payments', (select coalesce(jsonb_agg(to_jsonb(p)),'[]') from customer_order_payments p where p.order_id=o.id),
             'receipts', (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from payment_receipts r where r.order_id=o.id)),
           'Website order · ' || coalesce(o.customer_name,'') || ' · ' || coalesce(o.title,''), o.item_subtotal
      into snap, lbl, amt from customer_orders o where o.id = p_id for update;
    if snap is null then return jsonb_build_object('ok', true, 'already', true); end if;
    delete from payment_receipts where order_id = p_id;
    delete from customer_order_payments where order_id = p_id;
    delete from customer_orders where id = p_id;
  elsif p_kind = 'manual_order' then
    select to_jsonb(o), 'Order · ' || o.customer_name || ' · ' || o.title into snap, lbl
      from manual_business_orders o where o.id = p_id for update;
    if snap is null then return jsonb_build_object('ok', true, 'already', true); end if;
    delete from manual_business_orders where id = p_id;
  elsif p_kind = 'quote_request' then
    select jsonb_build_object('quote', to_jsonb(q),
             'linked_orders', (select coalesce(jsonb_agg(o.id),'[]') from customer_orders o where o.quote_id=q.id)),
           'Quote request · ' || q.name || ' · ' || q.category
      into snap, lbl from quote_requests q where q.id = p_id for update;
    if snap is null then return jsonb_build_object('ok', true, 'already', true); end if;
    if exists(select 1 from business_invoices where source_jersey_quote_id = p_id) then
      return jsonb_build_object('ok', false, 'error', 'An invoice or estimate was made from this quote request. Delete that first.');
    end if;
    delete from quote_requests where id = p_id;
  else
    return jsonb_build_object('ok', false, 'error', 'This kind of record cannot be deleted here.');
  end if;
  insert into cc_recycle_bin(kind, record_id, label, amount, snapshot, deleted_by)
  values (p_kind, p_id, left(coalesce(lbl,''),300), amt, snap, uid);
  return jsonb_build_object('ok', true);
end $$;

-- cc_delete_document: unchanged, plus a copy in the Recycle bin.
create or replace function public.cc_delete_document(p_id uuid, p_pin text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare e text; i public.business_invoices%rowtype; uid uuid := (select auth.uid()); kept jsonb;
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  e := public.cc_pin_check(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  select * into i from public.business_invoices where id = p_id for update;
  if not found then return jsonb_build_object('ok', true, 'already', true); end if;
  kept := jsonb_build_object('document', to_jsonb(i),
    'payments', (select coalesce(jsonb_agg(to_jsonb(p)),'[]') from public.invoice_payments p where p.invoice_id = i.id),
    'receipts', (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.payment_receipts r where r.invoice_id = i.id),
    'agreements', (select coalesce(jsonb_agg(to_jsonb(a)),'[]') from public.invoice_agreements a where a.invoice_id = i.id),
    'events', (select coalesce(jsonb_agg(to_jsonb(v)),'[]') from public.invoice_agreement_events v join public.invoice_agreements a on a.id = v.agreement_id where a.invoice_id = i.id));
  insert into public.cc_document_log(invoice_id,invoice_number,document_type,customer_name,total,action,detail,actor)
  values(i.id,i.invoice_number,i.document_type,i.customer_name,i.total,'deleted',kept,uid);
  insert into public.cc_recycle_bin(kind, record_id, label, amount, snapshot, deleted_by)
  values('document', i.id, left(i.document_type || ' ' || i.invoice_number || ' · ' || coalesce(i.customer_name,''),300), i.total, kept, uid);
  delete from public.invoice_agreement_events v using public.invoice_agreements a where a.id = v.agreement_id and a.invoice_id = i.id;
  delete from public.invoice_agreements where invoice_id = i.id;
  delete from public.payment_receipts where invoice_id = i.id;
  delete from public.invoice_payments where invoice_id = i.id;
  delete from public.business_invoices where id = i.id;
  return jsonb_build_object('ok', true);
end $$;

-- 3b. Put a Recycle bin record back exactly as it was (owner + PIN). Receipts are re-made by the
-- existing payment triggers with the same receipt numbers.
create or replace function public.cc_restore(p_bin bigint, p_pin text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare e text; uid uuid := (select auth.uid()); b cc_recycle_bin%rowtype; s jsonb; x jsonb; final_status text;
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  e := public.cc_pin_check(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  select * into b from cc_recycle_bin where id = p_bin for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'Not in the Recycle bin.'); end if;
  if b.restored_at is not null then return jsonb_build_object('ok', true, 'already', true); end if;
  s := b.snapshot;
  begin
    if b.kind = 'document' then
      final_status := s->'document'->>'status';
      insert into business_invoices overriding system value select * from jsonb_populate_record(null::business_invoices, (s->'document') || jsonb_build_object('status','Draft'));
      for x in select * from jsonb_array_elements(coalesce(s->'agreements','[]')) loop
        insert into invoice_agreements overriding system value select * from jsonb_populate_record(null::invoice_agreements, x); end loop;
      for x in select * from jsonb_array_elements(coalesce(s->'events','[]')) loop
        insert into invoice_agreement_events overriding system value select * from jsonb_populate_record(null::invoice_agreement_events, x); end loop;
      for x in select * from jsonb_array_elements(coalesce(s->'payments','[]')) order by (value->>'created_at') loop
        insert into invoice_payments overriding system value select * from jsonb_populate_record(null::invoice_payments, x); end loop;
      update business_invoices set status = final_status where id = b.record_id and status is distinct from final_status;
    elsif b.kind = 'invoice_payment' then
      insert into invoice_payments overriding system value select * from jsonb_populate_record(null::invoice_payments, s->'payment');
      perform public.cc_payment_settle((s->'payment'->>'invoice_id')::uuid);
    elsif b.kind = 'order_payment' then
      insert into customer_order_payments overriding system value select * from jsonb_populate_record(null::customer_order_payments, s->'payment');
      perform public.cc_order_settle((s->'payment'->>'order_id')::uuid);
    elsif b.kind = 'website_order' then
      insert into customer_orders overriding system value select * from jsonb_populate_record(null::customer_orders, s->'order');
      for x in select * from jsonb_array_elements(coalesce(s->'payments','[]')) order by (value->>'created_at') loop
        insert into customer_order_payments overriding system value select * from jsonb_populate_record(null::customer_order_payments, x); end loop;
    elsif b.kind = 'manual_order' then
      insert into manual_business_orders overriding system value select * from jsonb_populate_record(null::manual_business_orders, s);
    elsif b.kind = 'quote_request' then
      insert into quote_requests overriding system value select * from jsonb_populate_record(null::quote_requests, s->'quote');
      update customer_orders set quote_id = b.record_id
       where id in (select (v)::uuid from jsonb_array_elements_text(coalesce(s->'linked_orders','[]')) v) and quote_id is null;
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'Something with the same number already exists, so this can''t be put back.');
  when foreign_key_violation then
    return jsonb_build_object('ok', false, 'error', 'What this belonged to was deleted. Restore that first.');
  when others then
    return jsonb_build_object('ok', false, 'error', 'Could not restore: ' || left(sqlerrm, 200));
  end;
  update cc_recycle_bin set restored_at = now(), restored_by = uid where id = p_bin;
  return jsonb_build_object('ok', true);
end $$;

-- 3c. Edit a recorded payment (owner + PIN). Its receipt is updated to match.
create or replace function public.cc_edit_payment(p_kind text, p_id uuid, p_amount numeric, p_method text,
  p_received_on date, p_notes text, p_pin text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions', 'pg_temp' as $$
declare e text; uid uuid := (select auth.uid()); inv uuid; before jsonb;
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  e := public.cc_pin_check(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if p_amount is null or p_amount <= 0 or p_amount > 99999999.99 then return jsonb_build_object('ok', false, 'error', 'Enter an amount above $0.'); end if;
  if p_method not in ('Cash','Check','Bank transfer','Card (external)','Other') then return jsonb_build_object('ok', false, 'error', 'Pick a payment method.'); end if;
  if p_received_on is null or p_received_on > current_date + 1 then return jsonb_build_object('ok', false, 'error', 'Pick the date it was paid.'); end if;
  if length(coalesce(p_notes,'')) > 500 then return jsonb_build_object('ok', false, 'error', 'The note is too long.'); end if;
  begin
    if p_kind = 'invoice_payment' then
      select to_jsonb(p), p.invoice_id into before, inv from invoice_payments p where id = p_id for update;
      if before is null then return jsonb_build_object('ok', false, 'error', 'That payment no longer exists.'); end if;
      update invoice_payments set amount = p_amount, method = p_method, received_on = p_received_on, notes = coalesce(p_notes,'') where id = p_id;
      update payment_receipts set payment_amount = p_amount, payment_method = p_method, payment_date = p_received_on, payment_note = coalesce(p_notes,'')
       where source_type = 'invoice' and source_payment_id = p_id;
      perform public.cc_payment_settle(inv);
    elsif p_kind = 'order_payment' then
      select to_jsonb(p) into before from customer_order_payments p where id = p_id for update;
      if before is null then return jsonb_build_object('ok', false, 'error', 'That payment no longer exists.'); end if;
      if (select coalesce(sum(amount),0) from customer_order_payments where order_id = (before->>'order_id')::uuid and id <> p_id) + p_amount
         > (select item_subtotal from customer_orders where id = (before->>'order_id')::uuid) then
        return jsonb_build_object('ok', false, 'error', 'That is more than the order total.');
      end if;
      update customer_order_payments set amount = p_amount, method = p_method, received_on = p_received_on, notes = coalesce(p_notes,'') where id = p_id;
      update payment_receipts set payment_amount = p_amount, payment_method = p_method, payment_date = p_received_on, payment_note = coalesce(p_notes,'')
       where source_type = 'order' and source_payment_id = p_id;
      perform public.cc_order_settle((before->>'order_id')::uuid);
    else
      return jsonb_build_object('ok', false, 'error', 'Only payments can be edited here.');
    end if;
  exception when raise_exception or check_violation then
    return jsonb_build_object('ok', false, 'error', left(sqlerrm, 200));
  end;
  insert into cc_document_log(invoice_id, action, detail, actor)
  values (inv, 'edited', jsonb_build_object('payment_kind', p_kind, 'payment_before', before), uid);
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.cc_trash(text, uuid, text) from public, anon;
revoke all on function public.cc_restore(bigint, text) from public, anon;
revoke all on function public.cc_edit_payment(text, uuid, numeric, text, date, text, text) from public, anon;
grant execute on function public.cc_trash(text, uuid, text) to authenticated;
grant execute on function public.cc_restore(bigint, text) to authenticated;
grant execute on function public.cc_edit_payment(text, uuid, numeric, text, date, text, text) to authenticated;
