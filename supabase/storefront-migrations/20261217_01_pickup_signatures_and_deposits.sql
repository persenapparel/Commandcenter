-- Storefront project (icxeuhkqxxhdkfdappio). Dec 17, 2026.
-- 1. Pickup signatures: the customer signs on the screen when they collect an invoice's order.
--    New table cc_pickup_signatures (owner-only) and RPC cc_record_pickup.
-- 2. Deposits on command: the owner records a deposit or payment on an invoice any time, even before
--    the customer has signed online. New RPC cc_record_deposit. The two existing triggers that block
--    payments before signatures let this one RPC through (it sets persen.cc_deposit for its own
--    transaction only). Every other way of adding a payment still needs both signatures, as before.
-- Sending an invoice to production needs no database change: it sets the existing production_stage column.
-- Rollback: 20261217_01_pickup_signatures_and_deposits_ROLLBACK.sql
begin;

create table if not exists public.cc_pickup_signatures (
  id          uuid        primary key default gen_random_uuid(),
  invoice_id  uuid        not null references public.business_invoices(id) on delete cascade,
  signer_name text        not null check (length(trim(signer_name)) between 1 and 150),
  signature   text        not null check (signature like 'data:image/png;base64,%' and length(signature) between 200 and 400000),
  note        text        not null default '' check (length(note) <= 500),
  signed_at   timestamptz not null default now(),
  recorded_by uuid
);
create index if not exists cc_pickup_signatures_invoice on public.cc_pickup_signatures(invoice_id);
comment on table public.cc_pickup_signatures is 'Customer signature taken on screen at pickup. Owner-only. Written only by cc_record_pickup.';
alter table public.cc_pickup_signatures enable row level security;
revoke all on public.cc_pickup_signatures from public, anon, authenticated;
grant select on public.cc_pickup_signatures to authenticated;
drop policy if exists cc_pickup_signatures_owner_read on public.cc_pickup_signatures;
create policy cc_pickup_signatures_owner_read on public.cc_pickup_signatures
  for select to authenticated using (public.is_persen_admin());

create or replace function public.cc_record_pickup(p_id uuid, p_signer_name text, p_signature text, p_note text default '')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare i public.business_invoices%rowtype; s_id uuid; uid uuid := (select auth.uid());
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  select * into i from public.business_invoices where id = p_id for update;
  if not found or i.status = 'Void' then return jsonb_build_object('ok', false, 'error', 'This document is void or was deleted.'); end if;
  if length(trim(coalesce(p_signer_name, ''))) = 0 then return jsonb_build_object('ok', false, 'error', 'Type the name of the person picking up.'); end if;
  if coalesce(p_signature, '') not like 'data:image/png;base64,%' or length(p_signature) < 200 then
    return jsonb_build_object('ok', false, 'error', 'The signature is empty. Ask them to sign in the box.');
  end if;
  if length(p_signature) > 400000 then return jsonb_build_object('ok', false, 'error', 'The signature picture is too big. Clear it and sign again.'); end if;
  insert into public.cc_pickup_signatures(invoice_id, signer_name, signature, note, recorded_by)
    values (i.id, left(trim(p_signer_name), 150), p_signature, left(coalesce(p_note, ''), 500), uid) returning id into s_id;
  update public.business_invoices set production_stage = 'picked_up', updated_at = now() where id = i.id;
  return jsonb_build_object('ok', true, 'signature_id', s_id);
end $$;
revoke all on function public.cc_record_pickup(uuid, text, text, text) from public, anon;
grant execute on function public.cc_record_pickup(uuid, text, text, text) to authenticated;

create or replace function public.cc_record_deposit(p_id uuid, p_amount numeric, p_method text default 'Other', p_received_on date default current_date, p_notes text default '')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare i public.business_invoices%rowtype; paid numeric(12,2); pay_id uuid; uid uuid := (select auth.uid());
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  select * into i from public.business_invoices where id = p_id for update;
  if not found or i.status = 'Void' then return jsonb_build_object('ok', false, 'error', 'This invoice is void or was deleted.'); end if;
  if i.document_type <> 'Invoice' then return jsonb_build_object('ok', false, 'error', 'Make it an invoice first. Estimates cannot take payments.'); end if;
  if p_amount is null or p_amount <= 0 then return jsonb_build_object('ok', false, 'error', 'Enter an amount above $0.'); end if;
  if coalesce(nullif(p_method, ''), 'Other') not in ('Cash','Check','Bank transfer','Card (external)','Other') then
    return jsonb_build_object('ok', false, 'error', 'Pick how they paid: Cash, Check, Bank transfer, Card (external) or Other.');
  end if;
  if round(p_amount, 2) <> p_amount then return jsonb_build_object('ok', false, 'error', 'Use dollars and cents only.'); end if;
  select coalesce(sum(amount), 0) into paid from public.invoice_payments where invoice_id = i.id;
  if paid + p_amount > i.total then
    return jsonb_build_object('ok', false, 'error', 'That is more than the ' || to_char(greatest(i.total - paid, 0), 'FM$999,999,990.00') || ' still owed.');
  end if;
  if p_received_on is null or p_received_on > current_date + 1 then return jsonb_build_object('ok', false, 'error', 'Pick the day you got the money.'); end if;
  perform set_config('persen.cc_deposit', 'on', true);
  insert into public.invoice_payments(invoice_id, amount, method, received_on, notes)
    values (i.id, p_amount, coalesce(nullif(p_method, ''), 'Other'), p_received_on, left(coalesce(p_notes, ''), 500)) returning id into pay_id;
  perform set_config('persen.cc_deposit', '', true);
  return jsonb_build_object('ok', true, 'payment_id', pay_id, 'balance', greatest(i.total - paid - p_amount, 0));
end $$;
revoke all on function public.cc_record_deposit(uuid, numeric, text, date, text) from public, anon;
grant execute on function public.cc_record_deposit(uuid, numeric, text, date, text) to authenticated;

-- Same as the live versions (read Dec 17), plus one escape for cc_record_deposit.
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

commit;
