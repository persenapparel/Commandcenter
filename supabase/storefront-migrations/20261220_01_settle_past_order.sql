-- Storefront project (icxeuhkqxxhdkfdappio). Dec 20, 2026. NOT APPLIED YET: going live needs Luke's yes.
-- Owner override for an old order that was settled offline, like an unsigned invoice where the customer
-- paid part of it and the rest was forgiven.
--
-- New: table cc_invoice_writeoffs (owner read only) and RPC cc_settle_past_order (owner + PIN).
-- In one step it records what they paid as a normal payment, records the forgiven rest with a reason,
-- marks the invoice Paid, voids the customer's open signing request and writes a 'settled' log row.
-- The invoice's items, discount and total stay exactly as approved.
--
-- Guards: every existing rule stays as it was for everything else. The changed trigger functions below
-- are the live versions (read Dec 20) plus:
--   * one escape for the transaction-local switch persen.cc_settle, which only cc_settle_past_order sets
--     (same pattern as persen.cc_deposit and cc_record_deposit);
--   * a settled invoice stays locked (contents, discount and Paid status), even with Edit's switch on;
--   * balances count the written-off amount, so no extra payment can be taken on top of it and editing
--     the payment later can't quietly reopen it.
-- Rollback: 20261220_01_settle_past_order_ROLLBACK.sql
begin;

-- 1. The forgiven remainder, one row per settled invoice.
create table if not exists public.cc_invoice_writeoffs (
  id          uuid          primary key default gen_random_uuid(),
  invoice_id  uuid          not null unique references public.business_invoices(id) on delete restrict,
  amount      numeric(12,2) not null check (amount > 0 and amount <= 99999999.99),
  paid_amount numeric(12,2) not null check (paid_amount > 0),
  payment_id  uuid          references public.invoice_payments(id) on delete restrict,
  reason      text          not null check (length(trim(reason)) between 10 and 500),
  settled_on  date          not null,
  recorded_by uuid          not null,
  recorded_at timestamptz   not null default now()
);
comment on table public.cc_invoice_writeoffs is 'Forgiven remainder of an invoice settled offline. Owner-only. Written only by cc_settle_past_order.';
alter table public.cc_invoice_writeoffs enable row level security;
revoke all on public.cc_invoice_writeoffs from public, anon, authenticated;
grant select on public.cc_invoice_writeoffs to authenticated;
drop policy if exists cc_invoice_writeoffs_owner_read on public.cc_invoice_writeoffs;
create policy cc_invoice_writeoffs_owner_read on public.cc_invoice_writeoffs
  for select to authenticated using (public.is_persen_admin());

-- 2. The log can say 'settled'.
alter table public.cc_document_log drop constraint if exists cc_document_log_action_check;
alter table public.cc_document_log add constraint cc_document_log_action_check
  check (action in ('approved', 'edited', 'deleted', 'pin_set', 'settled'));

-- 3. The owner-only step.
create or replace function public.cc_settle_past_order(p_id uuid, p_paid numeric, p_method text, p_received_on date,
  p_reason text, p_pin text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare
  i public.business_invoices%rowtype; uid uuid := (select auth.uid()); e text;
  m text := coalesce(nullif(p_method, ''), 'Other'); why text := trim(coalesce(p_reason, ''));
  prior numeric(12,2); rest numeric(12,2); pay_id uuid; wo_id uuid; ag_id uuid;
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  e := public.cc_pin_check(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  select * into i from public.business_invoices where id = p_id for update;
  if not found or i.status = 'Void' then return jsonb_build_object('ok', false, 'error', 'This invoice is void or was deleted.'); end if;
  if i.document_type <> 'Invoice' then return jsonb_build_object('ok', false, 'error', 'Only invoices can be settled. Make it an invoice first.'); end if;
  if exists (select 1 from public.cc_invoice_writeoffs where invoice_id = i.id) then
    return jsonb_build_object('ok', false, 'error', 'This invoice was already settled.');
  end if;
  if i.status = 'Paid' then return jsonb_build_object('ok', false, 'error', 'This invoice is already paid.'); end if;
  if exists (select 1 from public.invoice_agreements where invoice_id = i.id and status = 'Fully Signed') then
    return jsonb_build_object('ok', false, 'error', 'The customer signed this one. Record the payment the normal way.');
  end if;
  if p_paid is null or p_paid < 0 or round(p_paid, 2) <> p_paid then
    return jsonb_build_object('ok', false, 'error', 'Enter what they paid in dollars and cents.');
  end if;
  if m not in ('Cash','Check','Bank transfer','Card (external)','Other') then
    return jsonb_build_object('ok', false, 'error', 'Pick how they paid: Cash, Check, Bank transfer, Card (external) or Other.');
  end if;
  if p_received_on is null or p_received_on > current_date then
    return jsonb_build_object('ok', false, 'error', 'Pick the day they paid. It can''t be in the future.');
  end if;
  if length(why) < 10 or length(why) > 500 then
    return jsonb_build_object('ok', false, 'error', 'Say why the rest is forgiven (10 to 500 characters).');
  end if;
  select coalesce(sum(amount), 0) into prior from public.invoice_payments where invoice_id = i.id;
  rest := i.total - prior - p_paid;
  if prior + p_paid <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Enter what they paid. If they paid nothing, void the invoice instead.');
  end if;
  if rest < 0 then
    return jsonb_build_object('ok', false, 'error', 'That is more than the ' || to_char(greatest(i.total - prior, 0), 'FM$999,999,990.00') || ' still owed.');
  end if;
  if rest = 0 then
    return jsonb_build_object('ok', false, 'error', 'That pays it in full, so nothing is forgiven. Use Record deposit instead.');
  end if;

  begin
    perform set_config('persen.cc_settle', 'on', true);
    -- The write-off goes in first, so the payment checks and the receipt count it.
    insert into public.cc_invoice_writeoffs(invoice_id, amount, paid_amount, reason, settled_on, recorded_by)
      values (i.id, rest, prior + p_paid, why, p_received_on, uid) returning id into wo_id;
    if p_paid > 0 then
      insert into public.invoice_payments(invoice_id, amount, method, received_on, notes)
        values (i.id, p_paid, m, p_received_on, left('Past order settled. ' || why, 500)) returning id into pay_id;
      update public.cc_invoice_writeoffs set payment_id = pay_id where id = wo_id;
    end if;
    update public.business_invoices set status = 'Paid', updated_at = now() where id = i.id and status <> 'Paid';
    -- The customer is no longer asked to sign.
    update public.invoice_agreements
       set status = 'Voided', voided_by = uid, voided_at = now(), void_reason = left('Settled offline: ' || why, 1000)
     where invoice_id = i.id and status <> 'Voided'
     returning id into ag_id;
    if ag_id is not null then
      insert into public.invoice_agreement_events(agreement_id, actor_id, action, actor_name, snapshot_sha256)
        select ag_id, uid, 'VOIDED', 'Persen Apparel owner (settled offline)', a.snapshot_sha256
          from public.invoice_agreements a where a.id = ag_id;
    end if;
    insert into public.cc_document_log(invoice_id, invoice_number, document_type, customer_name, total, action, detail, actor)
      values (i.id, i.invoice_number, i.document_type, i.customer_name, i.total, 'settled',
              jsonb_build_object('paid_now', p_paid, 'paid_total', prior + p_paid, 'written_off', rest, 'reason', why,
                                 'paid_on', p_received_on, 'method', m, 'payment_id', pay_id, 'writeoff_id', wo_id,
                                 'agreement_voided', ag_id), uid);
    perform set_config('persen.cc_settle', '', true);
  exception when raise_exception or check_violation or unique_violation then
    return jsonb_build_object('ok', false, 'error', left(sqlerrm, 200));
  end;
  return jsonb_build_object('ok', true, 'payment_id', pay_id, 'paid_total', prior + p_paid, 'written_off', rest);
end $$;
revoke all on function public.cc_settle_past_order(uuid, numeric, text, date, text, text) from public, anon;
grant execute on function public.cc_settle_past_order(uuid, numeric, text, date, text, text) to authenticated;

-- 4. Guards. Live versions (read Dec 20) with the additions marked "settle".
create or replace function public.persen_payment_requires_agreement()
returns trigger language plpgsql set search_path to 'public', 'extensions', 'pg_temp' as $function$
begin
 if coalesce(current_setting('persen.cc_deposit', true), '') = 'on' then return new; end if;
 if coalesce(current_setting('persen.cc_settle', true), '') = 'on' then return new; end if; -- settle
 if not exists(select 1 from public.invoice_agreements where invoice_id=new.invoice_id and status='Fully Signed')
 then raise exception 'Both invoice agreement signatures are required before recording payment'; end if;
 return new;
end;
$function$;

create or replace function public.persen_lock_agreed_invoice()
returns trigger language plpgsql set search_path to 'public', 'extensions', 'pg_temp' as $function$
begin
 -- settle: a settled invoice stays as it was settled, even after its signing request was voided, and Edit can't change it.
 if exists(select 1 from public.cc_invoice_writeoffs w where w.invoice_id=old.id) then
  if row(old.invoice_number,old.customer_name,old.customer_email,old.customer_organization,old.line_items,
   old.subtotal,old.shipping,old.tax_amount,old.total,old.due_date,old.public_notes,old.document_type)
    is distinct from
   row(new.invoice_number,new.customer_name,new.customer_email,new.customer_organization,new.line_items,
   new.subtotal,new.shipping,new.tax_amount,new.total,new.due_date,new.public_notes,new.document_type)
   then raise exception 'This invoice was settled and is locked'; end if;
  if old.status = 'Paid' and new.status is distinct from 'Paid'
   then raise exception 'This invoice was settled and stays Paid'; end if;
 end if;
 if exists(select 1 from public.invoice_agreements where invoice_id=old.id and status<>'Voided')
    and coalesce(current_setting('persen.cc_edit', true), '') <> 'on' then
  if row(old.invoice_number,old.customer_name,old.customer_email,old.customer_organization,old.line_items,
   old.subtotal,old.shipping,old.tax_amount,old.total,old.due_date,old.public_notes,old.document_type)
    is distinct from
   row(new.invoice_number,new.customer_name,new.customer_email,new.customer_organization,new.line_items,
   new.subtotal,new.shipping,new.tax_amount,new.total,new.due_date,new.public_notes,new.document_type)
   then raise exception 'Agreed invoice is locked; use Edit to change it (the customer signs again)'; end if;
 end if;
 -- A deposit recorded with cc_record_deposit that pays the invoice in full may mark it Paid before signatures.
 -- settle: so may cc_settle_past_order.
 if new.document_type='Invoice' and new.status in ('Sent','Paid') and (old.status is distinct from new.status)
    and not (new.status = 'Paid' and (coalesce(current_setting('persen.cc_deposit', true), '') = 'on'
                                      or coalesce(current_setting('persen.cc_settle', true), '') = 'on')) then
  if not exists(select 1 from public.invoice_agreements where invoice_id=new.id and status='Fully Signed')
   then raise exception 'Both customer and Persen Apparel must sign before invoice is Sent or Paid'; end if;
 end if;
 return new;
end;$function$;

create or replace function public.persen_v56_invoice_totals()
returns trigger language plpgsql set search_path to '' as $function$
DECLARE d numeric(12,2);
BEGIN
 IF new.discount_type NOT IN ('None','Percent','Fixed') THEN RAISE EXCEPTION 'Invalid discount type'; END IF;
 IF new.discount_value IS NULL OR new.discount_value < 0 OR new.subtotal < 0 OR new.shipping < 0 OR new.tax_amount < 0 THEN
  RAISE EXCEPTION 'Amounts cannot be negative';
 END IF;
 IF new.discount_type = 'Percent' AND new.discount_value > 100 THEN RAISE EXCEPTION 'Percentage cannot exceed 100'; END IF;
 IF new.discount_type = 'None' AND new.discount_value <> 0 THEN RAISE EXCEPTION 'Choose a discount type'; END IF;
 d := CASE new.discount_type WHEN 'Percent' THEN round(new.subtotal * new.discount_value / 100,2)
     WHEN 'Fixed' THEN new.discount_value ELSE 0 END;
 IF d > new.subtotal THEN RAISE EXCEPTION 'Discount cannot exceed item subtotal'; END IF;
 IF tg_op = 'UPDATE' THEN
  IF EXISTS(SELECT 1 FROM public.invoice_agreements a WHERE a.invoice_id = old.id AND a.status <> 'Voided')
   AND coalesce(current_setting('persen.cc_edit', true), '') <> 'on'
   AND (old.discount_type,old.discount_value,old.discount_amount) IS DISTINCT FROM (new.discount_type,new.discount_value,d)
  THEN RAISE EXCEPTION 'Signed/locked invoice discounts cannot change; use Edit to change it'; END IF;
  -- settle: a settled invoice's discount never changes.
  IF EXISTS(SELECT 1 FROM public.cc_invoice_writeoffs w WHERE w.invoice_id = old.id)
   AND (old.discount_type,old.discount_value,old.discount_amount) IS DISTINCT FROM (new.discount_type,new.discount_value,d)
  THEN RAISE EXCEPTION 'This invoice was settled and is locked'; END IF;
 END IF;
 new.discount_amount := d;
 new.total := round(new.subtotal + new.shipping + new.tax_amount - d,2);
 RETURN new;
END $function$;

create or replace function public.persen_validate_invoice_payment()
returns trigger language plpgsql set search_path to '' as $function$
declare doc public.business_invoices%rowtype; prior numeric(12,2); forgiven numeric(12,2);
begin
 select * into doc from public.business_invoices where id=new.invoice_id for update;
 if not found or doc.document_type <> 'Invoice' or doc.status = 'Void' then
   raise exception 'Payment must belong to a non-void invoice';
 end if;
 select coalesce(sum(amount),0) into prior from public.invoice_payments
 where invoice_id=new.invoice_id and id <> new.id;
 -- settle: the forgiven amount counts as covered.
 select coalesce(sum(amount),0) into forgiven from public.cc_invoice_writeoffs where invoice_id=new.invoice_id;
 if prior + new.amount + forgiven > doc.total then
   raise exception 'Payment exceeds invoice outstanding balance';
 end if;
 return new;
end;
$function$;

create or replace function public.persen_v56_invoice_receipt()
returns trigger language plpgsql security definer set search_path to '' as $function$
DECLARE doc public.business_invoices%rowtype; paid numeric(12,2); remaining numeric(12,2); forgiven numeric(12,2);
BEGIN
 SELECT * INTO doc FROM public.business_invoices WHERE id=new.invoice_id FOR UPDATE;
 SELECT COALESCE(SUM(amount),0) INTO paid FROM public.invoice_payments WHERE invoice_id=new.invoice_id;
 SELECT COALESCE(SUM(amount),0) INTO forgiven FROM public.cc_invoice_writeoffs WHERE invoice_id=new.invoice_id; -- settle
 remaining := greatest(doc.total-paid-forgiven,0);
 INSERT INTO public.payment_receipts(receipt_number,source_type,source_payment_id,invoice_id,
  customer_email,customer_name,document_number,document_title,line_items,subtotal,discount_amount,
  shipping,tax_amount,total,payment_amount,total_paid,balance_due,payment_method,payment_date,payment_note)
 VALUES('PA-R-'||upper(substr(replace(new.id::text,'-',''),1,12)),'invoice',new.id,new.invoice_id,
  doc.customer_email,doc.customer_name,doc.invoice_number,'Invoice '||doc.invoice_number,
  doc.line_items,doc.subtotal,doc.discount_amount,doc.shipping,doc.tax_amount,doc.total,
  new.amount,paid,remaining,new.method,new.received_on,new.notes);
 -- Status changes to Paid only when invoice is fully paid and both signatures already exist.
 IF remaining=0 THEN UPDATE public.business_invoices SET status='Paid',updated_at=now() WHERE id=new.invoice_id; END IF;
 RETURN new;
END $function$;

create or replace function public.cc_payment_settle(p_invoice uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare d public.business_invoices%rowtype; paid numeric(12,2); forgiven numeric(12,2);
begin
  select * into d from public.business_invoices where id = p_invoice for update;
  if not found or d.document_type <> 'Invoice' or d.status = 'Void' then return; end if;
  select coalesce(sum(amount),0) into paid from public.invoice_payments where invoice_id = p_invoice;
  select coalesce(sum(amount),0) into forgiven from public.cc_invoice_writeoffs where invoice_id = p_invoice; -- settle
  if paid + forgiven >= d.total and d.total > 0 and d.status <> 'Paid' then
    update public.business_invoices set status = 'Paid', updated_at = now() where id = p_invoice;
  elsif paid + forgiven < d.total and d.status = 'Paid' then
    update public.business_invoices set status = 'Sent', updated_at = now() where id = p_invoice;
  end if;
  update public.payment_receipts r set total_paid = paid, balance_due = greatest(d.total - paid - forgiven, 0)
   where r.invoice_id = p_invoice and r.source_type = 'invoice'
     and r.source_payment_id = (select id from public.invoice_payments where invoice_id = p_invoice order by created_at desc limit 1);
end $$;
revoke all on function public.cc_payment_settle(uuid) from public, anon, authenticated;

commit;
