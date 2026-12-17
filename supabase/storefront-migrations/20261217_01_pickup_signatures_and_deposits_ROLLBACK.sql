-- Undo 20261217_01_pickup_signatures_and_deposits.sql. Deletes every pickup signature taken.
-- Payments recorded with cc_record_deposit stay (they are ordinary invoice_payments rows).
begin;
drop function if exists public.cc_record_pickup(uuid, text, text, text);
drop function if exists public.cc_record_deposit(uuid, numeric, text, date, text);
drop table if exists public.cc_pickup_signatures;
create or replace function public.persen_payment_requires_agreement()
returns trigger language plpgsql set search_path to 'public', 'extensions', 'pg_temp' as $function$
begin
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
 if new.document_type='Invoice' and new.status in ('Sent','Paid') and (old.status is distinct from new.status) then
  if not exists(select 1 from public.invoice_agreements where invoice_id=new.id and status='Fully Signed')
   then raise exception 'Both customer and Persen Apparel must sign before invoice is Sent or Paid'; end if;
 end if;
 return new;
end;$function$;
commit;
