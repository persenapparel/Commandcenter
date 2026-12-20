-- Undo 20261220_01_settle_past_order.sql: removes the settle step and puts the six guard functions back
-- exactly as they were live on Dec 20, 2026.
-- Kept on purpose, so the record isn't lost: the table cc_invoice_writeoffs, its rows, and any 'settled'
-- rows in cc_document_log (so the log's 'settled' action stays allowed). Invoices already settled keep their
-- payment and stay Paid. Export cc_invoice_writeoffs first if you plan to drop it by hand.
begin;
drop function if exists public.cc_settle_past_order(uuid, numeric, text, date, text, text);

create or replace function public.persen_payment_requires_agreement()
returns trigger language plpgsql set search_path to 'public', 'extensions', 'pg_temp' as $function$
begin
 if coalesce(current_setting('persen.cc_deposit', true), '') = 'on' then return new; end if;
 if not exists(select 1 from public.invoice_agreements where invoice_id=new.invoice_id and status='Fully Signed')
 then raise exception 'Both invoice agreement signatures are required before recording payment'; end if;
 return new;
end;
$function$;

create or replace function public.persen_lock_agreed_invoice()
returns trigger language plpgsql set search_path to 'public', 'extensions', 'pg_temp' as $function$
begin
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
 if new.document_type='Invoice' and new.status in ('Sent','Paid') and (old.status is distinct from new.status)
    and not (new.status = 'Paid' and coalesce(current_setting('persen.cc_deposit', true), '') = 'on') then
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
 END IF;
 new.discount_amount := d;
 new.total := round(new.subtotal + new.shipping + new.tax_amount - d,2);
 RETURN new;
END $function$;

create or replace function public.persen_validate_invoice_payment()
returns trigger language plpgsql set search_path to '' as $function$
declare doc public.business_invoices%rowtype; prior numeric(12,2);
begin
 select * into doc from public.business_invoices where id=new.invoice_id for update;
 if not found or doc.document_type <> 'Invoice' or doc.status = 'Void' then
   raise exception 'Payment must belong to a non-void invoice';
 end if;
 select coalesce(sum(amount),0) into prior from public.invoice_payments
 where invoice_id=new.invoice_id and id <> new.id;
 if prior + new.amount > doc.total then
   raise exception 'Payment exceeds invoice outstanding balance';
 end if;
 return new;
end;
$function$;

create or replace function public.persen_v56_invoice_receipt()
returns trigger language plpgsql security definer set search_path to '' as $function$
DECLARE doc public.business_invoices%rowtype; paid numeric(12,2); remaining numeric(12,2);
BEGIN
 SELECT * INTO doc FROM public.business_invoices WHERE id=new.invoice_id FOR UPDATE;
 SELECT COALESCE(SUM(amount),0) INTO paid FROM public.invoice_payments WHERE invoice_id=new.invoice_id;
 remaining := greatest(doc.total-paid,0);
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
commit;
