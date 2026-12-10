-- Owner approvals for estimates and invoices (storefront project).
-- Why: the owner approves every estimate/invoice with a PIN before a customer gets it, the PIN counts as
-- Persen Apparel's signature, customers sign estimates too, documents can be edited at any time (the customer
-- signs again) and deleted with the PIN. The PIN is stored only as a bcrypt hash, never in website code.
-- Tables changed: invoice_agreements (one ACTIVE agreement per document instead of one ever).
-- Functions replaced, same behaviour except as noted: persen_lock_agreed_invoice and persen_v56_invoice_totals
-- (only an active agreement locks; the owner edit function may change a document), persen_create_invoice_agreement
-- (estimates allowed; only an active agreement blocks a new one), checkout_invoice / checkout_mark_sent (an approved
-- document's pay link opens and shows whether the customer has signed; "I paid" needs the signature).
-- New: cc_owner_pin, cc_document_log, cc_set_pin, cc_pin_status, cc_approve_document, cc_edit_document,
-- cc_delete_document, trigger that marks a document Sent once the customer signs.
-- Rollback: see cc_owner_approvals_ROLLBACK.sql.

create table if not exists public.cc_owner_pin(
  id int primary key default 1 check (id = 1),
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.cc_owner_pin enable row level security;
revoke all on public.cc_owner_pin from public, anon, authenticated;

create table if not exists public.cc_document_log(
  id bigserial primary key,
  invoice_id uuid,
  invoice_number text,
  document_type text,
  customer_name text,
  total numeric(12,2),
  action text not null check (action in ('approved','edited','deleted','pin_set')),
  detail jsonb not null default '{}'::jsonb,
  actor uuid,
  at timestamptz not null default now()
);
alter table public.cc_document_log enable row level security;
revoke all on public.cc_document_log from public, anon, authenticated;
grant select on public.cc_document_log to authenticated;
drop policy if exists cc_document_log_owner_read on public.cc_document_log;
create policy cc_document_log_owner_read on public.cc_document_log for select to authenticated using (public.is_persen_admin());

-- One active agreement per document; voided ones stay as history.
alter table public.invoice_agreements drop constraint if exists invoice_agreements_invoice_id_key;
create unique index if not exists invoice_agreements_one_active on public.invoice_agreements(invoice_id) where status <> 'Voided';

-- Internal: checks the PIN. Returns null when right, else a message. Wrong tries are counted (5 = 15 min lock).
create or replace function public.cc_pin_check(p_pin text) returns text
language plpgsql security definer set search_path to '' as $$
declare r public.cc_owner_pin;
begin
  select * into r from public.cc_owner_pin where id = 1 for update;
  if not found then return 'Set your approval PIN first.'; end if;
  if r.locked_until is not null and r.locked_until > now() then
    return 'Too many wrong PINs. Try again in ' || ceil(extract(epoch from r.locked_until - now()) / 60)::int || ' min.';
  end if;
  if p_pin is null or p_pin !~ '^[0-9]{4,8}$' or extensions.crypt(p_pin, r.pin_hash) <> r.pin_hash then
    update public.cc_owner_pin
       set failed = case when r.failed + 1 >= 5 then 0 else r.failed + 1 end,
           locked_until = case when r.failed + 1 >= 5 then now() + interval '15 minutes' else null end
     where id = 1;
    return case when r.failed + 1 >= 5 then 'Wrong PIN. Locked for 15 minutes.' else 'Wrong PIN.' end;
  end if;
  update public.cc_owner_pin set failed = 0, locked_until = null where id = 1;
  return null;
end $$;
revoke all on function public.cc_pin_check(text) from public, anon, authenticated;

create or replace function public.cc_pin_status() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if (select auth.uid()) is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  return jsonb_build_object('set', exists(select 1 from public.cc_owner_pin where id = 1));
end $$;

-- Set or change the PIN. Changing it needs the current PIN.
create or replace function public.cc_set_pin(p_current text, p_new text) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare e text;
begin
  if (select auth.uid()) is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  if p_new is null or p_new !~ '^[0-9]{4,8}$' then return jsonb_build_object('ok', false, 'error', 'The PIN must be 4 to 8 numbers.'); end if;
  if exists(select 1 from public.cc_owner_pin where id = 1) then
    e := public.cc_pin_check(p_current);
    if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  end if;
  insert into public.cc_owner_pin(id, pin_hash, failed, locked_until, updated_at)
  values (1, extensions.crypt(p_new, extensions.gen_salt('bf', 10)), 0, null, now())
  on conflict (id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null, updated_at = now();
  insert into public.cc_document_log(action, actor) values ('pin_set', (select auth.uid()));
  return jsonb_build_object('ok', true);
end $$;

-- Only an ACTIVE agreement locks a document. The owner edit function sets persen.cc_edit for its own update.
create or replace function public.persen_lock_agreed_invoice() returns trigger
language plpgsql set search_path to 'public','extensions','pg_temp' as $function$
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

create or replace function public.persen_v56_invoice_totals() returns trigger
language plpgsql set search_path to '' as $function$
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

-- Same as before, but estimates are allowed and only an active agreement blocks a new one.
create or replace function public.persen_create_invoice_agreement(p_invoice_id uuid, p_terms text) returns uuid
language plpgsql security definer set search_path to 'public','extensions','pg_temp' as $function$
declare i public.business_invoices%rowtype; a_id uuid; snap jsonb; checksum text;
begin
 if (select auth.uid()) is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
 if length(trim(coalesce(p_terms,''))) not between 20 and 6000 then raise exception 'Agreement terms must be between 20 and 6000 characters'; end if;
 select * into i from public.business_invoices where id=p_invoice_id for update;
 if not found or i.status='Void' then raise exception 'A valid, non-void invoice is required'; end if;
 if length(trim(coalesce(i.customer_email,'')))<5 then raise exception 'Invoice must have a customer email for confirmed-account signing'; end if;
 if exists(select 1 from public.invoice_agreements where invoice_id=i.id and status<>'Voided') then raise exception 'Agreement already exists for this invoice'; end if;
 snap=jsonb_build_object('invoice_number',i.invoice_number,'customer_name',i.customer_name,
  'customer_email',i.customer_email,'customer_organization',i.customer_organization,
  'line_items',i.line_items,'subtotal',i.subtotal,'shipping',i.shipping,
  'tax_amount',i.tax_amount,'discount_type',i.discount_type,'discount_value',i.discount_value,'discount_amount',i.discount_amount,'total',i.total,'due_date',i.due_date,'public_notes',i.public_notes);
 if i.document_type='Estimate' then snap=snap||jsonb_build_object('document_type','Estimate'); end if;
 checksum=public.persen_invoice_digest(snap::text||'|'||trim(p_terms));
 insert into public.invoice_agreements(invoice_id,customer_email,snapshot,snapshot_sha256,agreement_terms,created_by)
 values(i.id,lower(trim(i.customer_email)),snap,checksum,trim(p_terms),(select auth.uid())) returning id into a_id;
 insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256)
 values(a_id,(select auth.uid()),'CREATED','Persen Apparel owner',checksum);
 return a_id;
end;$function$;

-- Approve with the PIN: the PIN is Persen Apparel's signature. The customer signs next.
-- p_public_notes (optional) is saved first, e.g. the deposit line chosen in the approve dialog.
create or replace function public.cc_approve_document(p_id uuid, p_pin text, p_terms text, p_public_notes text default null) returns jsonb
language plpgsql security definer set search_path to 'public','extensions','pg_temp' as $$
declare e text; i public.business_invoices%rowtype; a public.invoice_agreements%rowtype; a_id uuid; snap jsonb; checksum text; uid uuid := (select auth.uid());
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  e := public.cc_pin_check(p_pin);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if length(trim(coalesce(p_terms,''))) not between 20 and 6000 then raise exception 'Agreement terms must be between 20 and 6000 characters'; end if;
  select * into i from public.business_invoices where id = p_id for update;
  if not found or i.status = 'Void' then raise exception 'This document is void or was deleted.'; end if;
  if length(trim(coalesce(i.customer_email,''))) < 5 then raise exception 'Add the customer''s email first: they sign with it.'; end if;
  select * into a from public.invoice_agreements where invoice_id = i.id and status <> 'Voided';
  if found then
    if a.status = 'Fully Signed' then raise exception 'The customer already signed this. Edit it if something must change.'; end if;
    update public.invoice_agreements set status='Voided', voided_by=uid, voided_at=now(), void_reason='Replaced by a new approval' where id=a.id;
    insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256) values(a.id,uid,'VOIDED','Persen Apparel owner',a.snapshot_sha256);
  end if;
  if p_public_notes is not null and p_public_notes is distinct from i.public_notes then
    perform set_config('persen.cc_edit','on',true);
    update public.business_invoices set public_notes = left(p_public_notes, 1500), updated_at = now() where id = i.id returning * into i;
    perform set_config('persen.cc_edit','',true);
  end if;
  snap=jsonb_build_object('invoice_number',i.invoice_number,'customer_name',i.customer_name,
   'customer_email',i.customer_email,'customer_organization',i.customer_organization,
   'line_items',i.line_items,'subtotal',i.subtotal,'shipping',i.shipping,
   'tax_amount',i.tax_amount,'discount_type',i.discount_type,'discount_value',i.discount_value,'discount_amount',i.discount_amount,'total',i.total,'due_date',i.due_date,'public_notes',i.public_notes);
  if i.document_type='Estimate' then snap=snap||jsonb_build_object('document_type','Estimate'); end if;
  checksum=public.persen_invoice_digest(snap::text||'|'||trim(p_terms));
  insert into public.invoice_agreements(invoice_id,customer_email,snapshot,snapshot_sha256,agreement_terms,created_by,status,owner_signed_by,owner_name,owner_signed_at)
  values(i.id,lower(trim(i.customer_email)),snap,checksum,trim(p_terms),uid,'Awaiting Customer Signature',uid,'Persen Apparel (approved with owner PIN)',now()) returning id into a_id;
  insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256) values
    (a_id,uid,'CREATED','Persen Apparel owner',checksum),(a_id,uid,'OWNER_SIGNED','Persen Apparel (approved with owner PIN)',checksum);
  insert into public.cc_document_log(invoice_id,invoice_number,document_type,customer_name,total,action,actor)
  values(i.id,i.invoice_number,i.document_type,i.customer_name,i.total,'approved',uid);
  return jsonb_build_object('ok', true, 'agreement_id', a_id);
end $$;

-- Edit at any time. If it was approved, that approval is voided: the document goes back to Draft and needs
-- the PIN and the customer's signature again. Payments already recorded stay.
create or replace function public.cc_edit_document(p_id uuid, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path to 'public','extensions','pg_temp' as $$
declare i public.business_invoices%rowtype; a public.invoice_agreements%rowtype; c jsonb := coalesce(p_changes,'{}'::jsonb);
  items jsonb; sub numeric(12,2); was_approved boolean := false; uid uuid := (select auth.uid()); k text;
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  if jsonb_typeof(c) <> 'object' then raise exception 'Nothing to change'; end if;
  for k in select jsonb_object_keys(c) loop
    if k not in ('customer_name','customer_email','customer_organization','line_items','shipping','tax_amount','discount_type','discount_value','due_date','public_notes','internal_notes','contact_id') then
      raise exception 'Unknown field: %', k; end if;
  end loop;
  select * into i from public.business_invoices where id = p_id for update;
  if not found then raise exception 'This document was deleted.'; end if;
  if i.status = 'Void' then raise exception 'This document is void. Make a new one instead.'; end if;
  items := coalesce(c->'line_items', i.line_items);
  if jsonb_typeof(items) <> 'array' or jsonb_array_length(items) = 0 or jsonb_array_length(items) > 200 then raise exception 'Add at least one item.'; end if;
  select round(coalesce(sum((x->>'quantity')::numeric * (x->>'unit_price')::numeric),0),2) into sub from jsonb_array_elements(items) x;
  if exists(select 1 from jsonb_array_elements(items) x where (x->>'quantity')::numeric <= 0 or (x->>'unit_price')::numeric < 0 or length(coalesce(x->>'name','')) not between 1 and 100) then
    raise exception 'Each item needs a name, a quantity above 0 and a price of 0 or more.'; end if;
  select * into a from public.invoice_agreements where invoice_id = i.id and status <> 'Voided';
  if found then
    was_approved := true;
    update public.invoice_agreements set status='Voided', voided_by=uid, voided_at=now(), void_reason='Edited by owner; needs approval and signature again' where id=a.id;
    insert into public.invoice_agreement_events(agreement_id,actor_id,action,actor_name,snapshot_sha256) values(a.id,uid,'VOIDED','Persen Apparel owner (edited)',a.snapshot_sha256);
  end if;
  perform set_config('persen.cc_edit','on',true);
  update public.business_invoices set
    customer_name = left(coalesce(c->>'customer_name', customer_name),150),
    customer_email = left(lower(trim(coalesce(c->>'customer_email', customer_email))),250),
    customer_organization = left(coalesce(c->>'customer_organization', customer_organization),160),
    contact_id = case when c ? 'contact_id' then nullif(c->>'contact_id','')::uuid else contact_id end,
    line_items = items, subtotal = sub,
    shipping = coalesce((c->>'shipping')::numeric, shipping),
    tax_amount = coalesce((c->>'tax_amount')::numeric, tax_amount),
    discount_type = coalesce(c->>'discount_type', discount_type),
    discount_value = coalesce((c->>'discount_value')::numeric, discount_value),
    due_date = case when c ? 'due_date' then nullif(c->>'due_date','')::date else due_date end,
    public_notes = left(coalesce(c->>'public_notes', public_notes),1500),
    internal_notes = left(coalesce(c->>'internal_notes', internal_notes),8000),
    status = case when was_approved or status = 'Sent' then 'Draft' else status end,
    updated_at = now()
  where id = i.id;
  perform set_config('persen.cc_edit','',true);
  insert into public.cc_document_log(invoice_id,invoice_number,document_type,customer_name,total,action,detail,actor)
  values(i.id,i.invoice_number,i.document_type,i.customer_name,i.total,'edited',jsonb_build_object('before',to_jsonb(i),'was_approved',was_approved),uid);
  return jsonb_build_object('ok', true, 'needs_approval', was_approved or i.status = 'Sent');
end $$;

-- Delete for good with the PIN, including its payments, receipts, signatures and pay links.
-- A full copy is kept in cc_document_log (owner-only) in case it was a mistake.
create or replace function public.cc_delete_document(p_id uuid, p_pin text) returns jsonb
language plpgsql security definer set search_path to 'public','extensions','pg_temp' as $$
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
  delete from public.invoice_agreement_events v using public.invoice_agreements a where a.id = v.agreement_id and a.invoice_id = i.id;
  delete from public.invoice_agreements where invoice_id = i.id;
  delete from public.payment_receipts where invoice_id = i.id;
  delete from public.invoice_payments where invoice_id = i.id;
  delete from public.business_invoices where id = i.id;
  return jsonb_build_object('ok', true);
end $$;

-- When the customer signs, the document becomes Sent (it was Draft while waiting).
create or replace function public.cc_mark_sent_when_signed() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'Fully Signed' and old.status is distinct from 'Fully Signed' then
    update public.business_invoices set status = 'Sent', updated_at = now() where id = new.invoice_id and status = 'Draft';
  end if;
  return new;
end $$;
revoke all on function public.cc_mark_sent_when_signed() from public, anon, authenticated;
drop trigger if exists cc_mark_sent_when_signed on public.invoice_agreements;
create trigger cc_mark_sent_when_signed after update on public.invoice_agreements for each row execute function public.cc_mark_sent_when_signed();

-- Pay page: opens once the owner approved it (even while it waits for the customer's signature) and says
-- whether the customer has signed. Draft documents that were never approved still don't open.
create or replace function public.checkout_invoice(p_token text) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare
  v_link public.invoice_checkout_links;
  v_inv public.business_invoices;
  v_paid numeric;
  v_agr text;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48}$' then return null; end if;
  select * into v_link from public.invoice_checkout_links
   where token = p_token and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_inv from public.business_invoices where id = v_link.invoice_id;
  if not found or v_inv.status = 'Void' then return null; end if;
  select status into v_agr from public.invoice_agreements where invoice_id = v_inv.id and status <> 'Voided';
  if v_inv.status = 'Draft' and v_agr is null then return null; end if;
  select coalesce(sum(amount),0) into v_paid from public.invoice_payments where invoice_id = v_inv.id;
  update public.invoice_checkout_links set opened_at = coalesce(opened_at, now()) where token = p_token;
  return jsonb_build_object(
    'invoice_number', v_inv.invoice_number,
    'document_type', v_inv.document_type,
    'status', v_inv.status,
    'customer_name', v_inv.customer_name,
    'customer_organization', v_inv.customer_organization,
    'line_items', v_inv.line_items,
    'subtotal', v_inv.subtotal,
    'discount_type', v_inv.discount_type,
    'discount_value', v_inv.discount_value,
    'discount_amount', v_inv.discount_amount,
    'shipping', v_inv.shipping,
    'tax_amount', v_inv.tax_amount,
    'total', v_inv.total,
    'due_date', v_inv.due_date,
    'created_at', v_inv.created_at,
    'public_notes', v_inv.public_notes,
    'paid', v_paid,
    'signed', coalesce(v_agr = 'Fully Signed', false),
    'needs_signature', v_agr = 'Awaiting Customer Signature',
    'claimed_method', v_link.claimed_method,
    'claimed_at', v_link.claimed_at
  );
end;
$function$;

create or replace function public.checkout_mark_sent(p_token text, p_method text) returns boolean
language plpgsql security definer set search_path to '' as $function$
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48}$' or p_method not in ('venmo','apple_cash','cash_check') then return false; end if;
  update public.invoice_checkout_links l
     set claimed_method = p_method, claimed_at = now()
   where l.token = p_token and l.revoked_at is null and l.expires_at > now()
     and (l.claimed_at is null or l.claimed_at < now() - interval '1 minute')
     and exists(select 1 from public.invoice_agreements a where a.invoice_id = l.invoice_id and a.status = 'Fully Signed');
  return found;
end;
$function$;

revoke all on function public.cc_set_pin(text,text), public.cc_pin_status(), public.cc_approve_document(uuid,text,text,text),
  public.cc_edit_document(uuid,jsonb), public.cc_delete_document(uuid,text) from public, anon;
grant execute on function public.cc_set_pin(text,text), public.cc_pin_status(), public.cc_approve_document(uuid,text,text,text),
  public.cc_edit_document(uuid,jsonb), public.cc_delete_document(uuid,text) to authenticated;
grant execute on function public.checkout_invoice(text), public.checkout_mark_sent(text,text) to anon, authenticated;
