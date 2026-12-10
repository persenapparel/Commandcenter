-- Local copy of the production invoice/agreement schema (storefront project), as read on 2026-12-10.
\set ON_ERROR_STOP 1
drop database if exists v7test; create database v7test;
\c v7test
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end$$;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
grant usage on schema extensions to anon,authenticated;
grant usage on schema public to anon,authenticated;
-- Supabase default: tables in public are granted to anon/authenticated; RLS gates rows.
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
alter default privileges in schema public grant execute on functions to anon,authenticated,service_role;

create table public.admin_users(user_id uuid primary key);
alter table public.admin_users enable row level security;
create policy own on public.admin_users for select to authenticated using (user_id=(select auth.uid()));
create function public.is_persen_admin() returns boolean language sql stable security definer set search_path to '' as $$
 select exists (select 1 from public.admin_users where user_id = (select auth.uid()));$$;
create function public.persen_invoice_digest(payload text) returns text language sql stable set search_path to 'public','extensions' as $$
 select encode(digest(payload,'sha256'),'hex');$$;
create function public.persen_verified_invoice_customer(address text) returns boolean language sql stable security definer set search_path to '' as $$
 select (select auth.uid()) is not null and length(coalesce(address,''))>3 and exists (
  select 1 from auth.users u where u.id=(select auth.uid()) and u.email_confirmed_at is not null and lower(u.email)=lower(address));$$;

create table public.business_invoices(id uuid primary key default gen_random_uuid(), invoice_number text not null unique check(length(invoice_number)<=70), customer_name text not null check(length(customer_name)<=150), customer_email text not null default '' check(length(customer_email)<=250), customer_organization text not null default '', line_items jsonb not null default '[]', subtotal numeric(12,2) not null default 0 check(subtotal>=0), shipping numeric(12,2) not null default 0 check(shipping>=0), tax_amount numeric(12,2) not null default 0 check(tax_amount>=0), total numeric(12,2) not null default 0 check(total>=0), status text not null default 'Draft' check(status in ('Draft','Sent','Paid','Void')), due_date date, public_notes text not null default '', internal_notes text not null default '', updated_at timestamptz not null default now(), created_at timestamptz not null default now(), document_type text not null default 'Invoice' check(document_type in ('Invoice','Estimate')), contact_id uuid, source_estimate_id uuid references public.business_invoices(id) on delete set null, discount_type text not null default 'None', discount_value numeric(12,2) not null default 0, discount_amount numeric(12,2) not null default 0, source_jersey_quote_id uuid);
create table public.invoice_agreements(id uuid primary key default gen_random_uuid(), invoice_id uuid not null unique references public.business_invoices(id) on delete restrict, customer_email text not null, snapshot jsonb not null, snapshot_sha256 text not null, agreement_terms text not null check(length(agreement_terms) between 20 and 6000), status text not null default 'Awaiting Persen Signature' check(status in ('Awaiting Persen Signature','Awaiting Customer Signature','Fully Signed','Voided')), created_by uuid not null, created_at timestamptz not null default now(), owner_signed_by uuid, owner_name text, owner_signed_at timestamptz, customer_signed_by uuid, customer_name text, customer_signed_at timestamptz, voided_by uuid, voided_at timestamptz, void_reason text);
create table public.invoice_agreement_events(id bigserial primary key, agreement_id uuid not null references public.invoice_agreements(id) on delete restrict, actor_id uuid not null, action text not null, actor_name text not null, snapshot_sha256 text not null, happened_at timestamptz not null default now());
create table public.invoice_payments(id uuid primary key default gen_random_uuid(), invoice_id uuid not null references public.business_invoices(id) on delete restrict, amount numeric(12,2) not null, method text not null default 'Other', received_on date not null default current_date, notes text not null default '', created_at timestamptz not null default now());
create table public.payment_receipts(id uuid primary key default gen_random_uuid(), receipt_number text not null, source_type text not null, source_payment_id uuid not null, invoice_id uuid references public.business_invoices(id) on delete restrict, order_id uuid, user_id uuid, customer_email text not null default '', customer_name text not null default '', document_number text not null, document_title text not null, line_items jsonb not null default '[]', subtotal numeric(12,2) not null default 0, discount_amount numeric(12,2) not null default 0, shipping numeric(12,2) not null default 0, tax_amount numeric(12,2) not null default 0, total numeric(12,2) not null, payment_amount numeric(12,2) not null, total_paid numeric(12,2) not null, balance_due numeric(12,2) not null, payment_method text not null, payment_date date not null, payment_note text not null default '', created_at timestamptz not null default now());
alter table public.business_invoices enable row level security;
create policy "admin invoices create" on public.business_invoices for insert to authenticated with check (public.is_persen_admin());
create policy "admin invoices delete" on public.business_invoices for delete to authenticated using (public.is_persen_admin());
create policy "admin invoices read" on public.business_invoices for select to authenticated using (public.is_persen_admin());
create policy "admin invoices update" on public.business_invoices for update to authenticated using (public.is_persen_admin()) with check (public.is_persen_admin());
alter table public.invoice_agreements enable row level security;
create policy "v5 agreement read owner or verified customer" on public.invoice_agreements for select to authenticated using (public.is_persen_admin() or public.persen_verified_invoice_customer(customer_email));
alter table public.invoice_agreement_events enable row level security;
create policy "v5 agreement events read by participants" on public.invoice_agreement_events for select to authenticated using (exists(select 1 from public.invoice_agreements a where a.id=invoice_agreement_events.agreement_id));
alter table public.invoice_payments enable row level security;
create policy "v4 owner payments add" on public.invoice_payments for insert to authenticated with check (public.is_persen_admin());
create policy "v4 owner payments read" on public.invoice_payments for select to authenticated using (public.is_persen_admin());
alter table public.payment_receipts enable row level security;
create policy "v56 owner and customer receipts read" on public.payment_receipts for select to authenticated using (public.is_persen_admin() or (source_type='invoice' and public.persen_verified_invoice_customer(customer_email)));
create view public.customer_portal_agreements as select id,snapshot,snapshot_sha256,agreement_terms,status,created_at,owner_name,owner_signed_at,customer_name,customer_signed_at from public.invoice_agreements where (select auth.uid()) is not null and public.persen_verified_invoice_customer(customer_email) and status<>'Awaiting Persen Signature';

CREATE FUNCTION public.persen_invoice_insert_draft_only() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','extensions','pg_temp' AS $function$
begin
 if new.document_type='Invoice' and new.status in ('Sent','Paid') then
  raise exception 'New invoices begin as Draft and require two signatures';
 end if;
 return new;
end;$function$;
CREATE FUNCTION public.persen_lock_agreed_invoice() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','extensions','pg_temp' AS $function$
declare a_status text;
begin
 select status into a_status from public.invoice_agreements where invoice_id=old.id;
 if found then
  if row(old.invoice_number,old.customer_name,old.customer_email,old.customer_organization,old.line_items,
   old.subtotal,old.shipping,old.tax_amount,old.total,old.due_date,old.public_notes,old.document_type)
    is distinct from
   row(new.invoice_number,new.customer_name,new.customer_email,new.customer_organization,new.line_items,
   new.subtotal,new.shipping,new.tax_amount,new.total,new.due_date,new.public_notes,new.document_type)
   then raise exception 'Agreed invoice is locked; void it and issue a new invoice for changes'; end if;
 end if;
 if new.document_type='Invoice' and new.status in ('Sent','Paid') and (old.status is distinct from new.status) then
  if not exists(select 1 from public.invoice_agreements where invoice_id=new.id and status='Fully Signed')
   then raise exception 'Both customer and Persen Apparel must sign before invoice is Sent or Paid'; end if;
 end if;
 return new;
end;$function$;
CREATE FUNCTION public.persen_v56_invoice_totals() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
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
  IF EXISTS(SELECT 1 FROM public.invoice_agreements a WHERE a.invoice_id = old.id)
   AND (old.discount_type,old.discount_value,old.discount_amount) IS DISTINCT FROM (new.discount_type,new.discount_value,d)
  THEN RAISE EXCEPTION 'Signed/locked invoice discounts cannot change; issue a new invoice'; END IF;
 END IF;
 new.discount_amount := d;
 new.total := round(new.subtotal + new.shipping + new.tax_amount - d,2);
 RETURN new;
END $function$;
CREATE FUNCTION public.persen_validate_invoice_payment() RETURNS trigger LANGUAGE plpgsql SET search_path TO '' AS $function$
declare doc public.business_invoices%rowtype; prior numeric(12,2);
begin
 select * into doc from public.business_invoices where id=new.invoice_id for update;
 if not found or doc.document_type <> 'Invoice' or doc.status = 'Void' then raise exception 'Payment must belong to a non-void invoice'; end if;
 select coalesce(sum(amount),0) into prior from public.invoice_payments where invoice_id=new.invoice_id and id <> new.id;
 if prior + new.amount > doc.total then raise exception 'Payment exceeds invoice outstanding balance'; end if;
 return new;
end;$function$;
CREATE FUNCTION public.persen_payment_requires_agreement() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','extensions','pg_temp' AS $function$
begin
 if not exists(select 1 from public.invoice_agreements where invoice_id=new.invoice_id and status='Fully Signed')
 then raise exception 'Both invoice agreement signatures are required before recording payment'; end if;
 return new;
end;$function$;
CREATE FUNCTION public.persen_v56_invoice_receipt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $function$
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
 IF remaining=0 THEN UPDATE public.business_invoices SET status='Paid',updated_at=now() WHERE id=new.invoice_id; END IF;
 RETURN new;
END $function$;
create trigger v56_invoice_totals before insert or update on public.business_invoices for each row execute function public.persen_v56_invoice_totals();
create trigger v5_invoice_insert_draft_only before insert on public.business_invoices for each row execute function public.persen_invoice_insert_draft_only();
create trigger v5_invoice_lock before update on public.business_invoices for each row execute function public.persen_lock_agreed_invoice();
create trigger check_invoice_payment before insert or update on public.invoice_payments for each row execute function public.persen_validate_invoice_payment();
create trigger v56_invoice_receipt after insert on public.invoice_payments for each row execute function public.persen_v56_invoice_receipt();
create trigger v5_payment_agreement before insert or update on public.invoice_payments for each row execute function public.persen_payment_requires_agreement();

CREATE FUNCTION public.persen_create_invoice_agreement(p_invoice_id uuid, p_terms text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $function$
declare i public.business_invoices%rowtype; a_id uuid; snap jsonb; checksum text;
begin
 if (select auth.uid()) is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
 if length(trim(coalesce(p_terms,''))) not between 20 and 6000 then raise exception 'Agreement terms must be between 20 and 6000 characters'; end if;
 select * into i from public.business_invoices where id=p_invoice_id for update;
 if not found or i.document_type <> 'Invoice' or i.status='Void' then raise exception 'A valid, non-void invoice is required'; end if;
 if length(trim(coalesce(i.customer_email,'')))<5 then raise exception 'Invoice must have a customer email for confirmed-account signing'; end if;
 if exists(select 1 from public.invoice_agreements where invoice_id=i.id) then raise exception 'Agreement already exists for this invoice'; end if;
 snap=jsonb_build_object('invoice_number',i.invoice_number,'customer_name',i.customer_name,
  'customer_email',i.customer_email,'customer_organization',i.customer_organization,
  'line_items',i.line_items,'subtotal',i.subtotal,'shipping',i.shipping,
  'tax_amount',i.tax_amount,'discount_type',i.discount_type,'discount_value',i.discount_value,'discount_amount',i.discount_amount,'total',i.total,'due_date',i.due_date,'public_notes',i.public_notes);
 checksum=public.persen_invoice_digest(snap::text||'|'||trim(p_terms));
 insert into public.invoice_agreements(invoice_id,customer_email,snapshot,snapshot_sha256,agreement_terms,created_by)
 values(i.id,lower(trim(i.customer_email)),snap,checksum,trim(p_terms),(select auth.uid())) returning id into a_id;
 insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256)
 values(a_id,(select auth.uid()),'CREATED','Persen Apparel owner',checksum);
 return a_id;
end;$function$;
CREATE FUNCTION public.persen_sign_invoice_agreement(p_agreement_id uuid, p_typed_name text, p_consent boolean) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $function$
declare a public.invoice_agreements%rowtype; signer uuid=(select auth.uid()); name_clean text=trim(coalesce(p_typed_name,'')); next_status text; event_name text;
begin
 if signer is null then raise exception 'Sign in with a confirmed account first'; end if;
 if p_consent is distinct from true or length(name_clean) not between 2 and 120 then raise exception 'Electronic consent and full typed name are required'; end if;
 select * into a from public.invoice_agreements where id=p_agreement_id for update;
 if not found or a.status in ('Voided','Fully Signed') then raise exception 'Agreement is not available for signing'; end if;
 if a.snapshot_sha256 <> public.persen_invoice_digest(a.snapshot::text||'|'||a.agreement_terms) then raise exception 'Agreement document integrity check failed'; end if;
 if a.status='Awaiting Persen Signature' then
  if not public.is_persen_admin() then raise exception 'Authorized Persen Apparel representative signs first'; end if;
  update public.invoice_agreements set owner_signed_by=signer,owner_name=name_clean,owner_signed_at=now(),status='Awaiting Customer Signature' where id=a.id;
  next_status='Awaiting Customer Signature'; event_name='OWNER_SIGNED';
 else
  if a.owner_signed_by=signer then raise exception 'Different signers are required'; end if;
  if not public.persen_verified_invoice_customer(a.customer_email) then raise exception 'Sign in using the invoice customer email and confirm that email'; end if;
  update public.invoice_agreements set customer_signed_by=signer,customer_name=name_clean,customer_signed_at=now(),status='Fully Signed' where id=a.id;
  next_status='Fully Signed'; event_name='CUSTOMER_SIGNED';
 end if;
 insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256)
 values(a.id,signer,event_name,name_clean,a.snapshot_sha256);
 return next_status;
end;$function$;
CREATE FUNCTION public.persen_void_invoice_agreement(p_agreement_id uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $function$
declare a public.invoice_agreements%rowtype;
begin
 if (select auth.uid()) is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
 if length(trim(coalesce(p_reason,'')))<8 then raise exception 'A reason is required'; end if;
 select * into a from public.invoice_agreements where id=p_agreement_id for update;
 if not found or a.status='Voided' then raise exception 'No active agreement'; end if;
 update public.invoice_agreements set status='Voided',voided_by=(select auth.uid()),voided_at=now(),void_reason=left(p_reason,1000) where id=a.id;
 update public.business_invoices set status='Void',updated_at=now() where id=a.invoice_id;
 insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256)
 values(a.id,(select auth.uid()),'VOIDED','Persen Apparel owner',a.snapshot_sha256);
end;$function$;
-- invoice_checkout_links + checkout_invoice/checkout_mark_sent as applied (reviewed file)
\i /var/tmp/pgtest/v7/invoice_checkout_links.sql
