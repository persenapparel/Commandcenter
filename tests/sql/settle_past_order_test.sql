-- Settle a past order (cc_settle_past_order) on a LOCAL copy of the storefront invoice schema.
-- No live data, no Supabase. The "before" functions are the live versions read on Dec 20, 2026
-- (installed from the ROLLBACK file, which is checked to restore them exactly).
-- Run from the repository root:
--   psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/settle_past_order_test.sql
-- Every check prints "ok ..." as a NOTICE. Any failed check stops the run with "FAIL ..." and a non-zero exit.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
drop database if exists settletest;
create database settletest;
\c settletest
set client_min_messages = notice;
do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end$$;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
grant usage on schema auth, extensions, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- ---------- tables as live (storefront project, Dec 20) ----------
create table public.admin_users(user_id uuid primary key);
create function public.is_persen_admin() returns boolean language sql stable security definer set search_path to '' as $$
 select exists (select 1 from public.admin_users where user_id = (select auth.uid()));$$;
create table public.business_invoices(id uuid primary key default gen_random_uuid(), invoice_number text not null unique check(length(invoice_number)<=70), customer_name text not null check(length(customer_name)<=150), customer_email text not null default '' check(length(customer_email)<=250), customer_organization text not null default '', line_items jsonb not null default '[]', subtotal numeric(12,2) not null default 0 check(subtotal>=0), shipping numeric(12,2) not null default 0 check(shipping>=0), tax_amount numeric(12,2) not null default 0 check(tax_amount>=0), total numeric(12,2) not null default 0 check(total>=0), status text not null default 'Draft' check(status in ('Draft','Sent','Paid','Void')), due_date date, public_notes text not null default '', internal_notes text not null default '', updated_at timestamptz not null default now(), created_at timestamptz not null default now(), document_type text not null default 'Invoice' check(document_type in ('Invoice','Estimate')), contact_id uuid, source_estimate_id uuid references public.business_invoices(id) on delete set null, discount_type text not null default 'None', discount_value numeric(12,2) not null default 0, discount_amount numeric(12,2) not null default 0, source_jersey_quote_id uuid,
  production_stage text check (production_stage is null or production_stage in ('approved','printing','ready','picked_up','shipped')));
create table public.invoice_agreements(id uuid primary key default gen_random_uuid(), invoice_id uuid not null references public.business_invoices(id) on delete restrict, customer_email text not null, snapshot jsonb not null, snapshot_sha256 text not null, agreement_terms text not null check(length(agreement_terms) between 20 and 6000), status text not null default 'Awaiting Persen Signature' check(status in ('Awaiting Persen Signature','Awaiting Customer Signature','Fully Signed','Voided')), created_by uuid not null references auth.users(id), created_at timestamptz not null default now(), owner_signed_by uuid references auth.users(id), owner_name text, owner_signed_at timestamptz, customer_signed_by uuid references auth.users(id), customer_name text, customer_signed_at timestamptz, voided_by uuid references auth.users(id), voided_at timestamptz, void_reason text, customer_signature_png text);
create unique index invoice_agreements_one_active on public.invoice_agreements(invoice_id) where status <> 'Voided';
create table public.invoice_agreement_events(id bigserial primary key, agreement_id uuid not null references public.invoice_agreements(id) on delete restrict, actor_id uuid not null references auth.users(id), action text not null check (action in ('CREATED','OWNER_SIGNED','CUSTOMER_SIGNED','VOIDED')), actor_name text not null, snapshot_sha256 text not null, happened_at timestamptz not null default now());
create table public.invoice_payments(id uuid primary key default gen_random_uuid(), invoice_id uuid not null references public.business_invoices(id) on delete restrict, amount numeric(12,2) not null check (amount > 0 and amount <= 99999999.99), method text not null default 'Other' check (method in ('Cash','Check','Bank transfer','Card (external)','Other')), received_on date not null default current_date, notes text not null default '' check (length(notes) <= 500), created_at timestamptz not null default clock_timestamp());
create table public.payment_receipts(id uuid primary key default gen_random_uuid(), receipt_number text not null, source_type text not null, source_payment_id uuid not null, invoice_id uuid references public.business_invoices(id) on delete restrict, order_id uuid, user_id uuid, customer_email text not null default '', customer_name text not null default '', document_number text not null, document_title text not null, line_items jsonb not null default '[]', subtotal numeric(12,2) not null default 0, discount_amount numeric(12,2) not null default 0, shipping numeric(12,2) not null default 0, tax_amount numeric(12,2) not null default 0, total numeric(12,2) not null, payment_amount numeric(12,2) not null, total_paid numeric(12,2) not null, balance_due numeric(12,2) not null, payment_method text not null, payment_date date not null, payment_note text not null default '', created_at timestamptz not null default now());
alter table public.business_invoices enable row level security;
create policy "admin invoices read" on public.business_invoices for select to authenticated using (public.is_persen_admin());
create policy "admin invoices update" on public.business_invoices for update to authenticated using (public.is_persen_admin()) with check (public.is_persen_admin());
alter table public.invoice_agreements enable row level security;
create policy "agreements owner read" on public.invoice_agreements for select to authenticated using (public.is_persen_admin());
alter table public.invoice_payments enable row level security;
create policy "v4 owner payments add" on public.invoice_payments for insert to authenticated with check (public.is_persen_admin());
create policy "v4 owner payments read" on public.invoice_payments for select to authenticated using (public.is_persen_admin());
alter table public.payment_receipts enable row level security;
create policy "receipts owner read" on public.payment_receipts for select to authenticated using (public.is_persen_admin());
create table if not exists public.cc_owner_pin(
  id int primary key default 1 check (id = 1),
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.cc_owner_pin enable row level security;
revoke all on public.cc_owner_pin from public, anon, authenticated;
create table public.cc_document_log(id bigserial primary key, invoice_id uuid, invoice_number text, document_type text, customer_name text, total numeric(12,2),
  action text not null check (action in ('approved','edited','deleted','pin_set')), detail jsonb not null default '{}'::jsonb, actor uuid, at timestamptz not null default now());
alter table public.cc_document_log enable row level security;
revoke all on public.cc_document_log from public, anon, authenticated;
grant select on public.cc_document_log to authenticated;
create policy cc_document_log_owner_read on public.cc_document_log for select to authenticated using (public.is_persen_admin());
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
revoke all on function public.cc_pin_check(text) from public, anon, authenticated;

-- Dec 17 migration as applied (deposits on command, pickup signatures).
\ir ../../supabase/storefront-migrations/20261217_01_pickup_signatures_and_deposits.sql
-- The remaining live trigger functions, exactly as read on Dec 20 (the ROLLBACK file holds them).
\ir ../../supabase/storefront-migrations/20261220_01_settle_past_order_ROLLBACK.sql
create function public.persen_invoice_insert_draft_only() returns trigger language plpgsql set search_path to 'public','extensions','pg_temp' as $f$
begin
 if new.document_type='Invoice' and new.status in ('Sent','Paid') then raise exception 'New invoices begin as Draft and require two signatures'; end if;
 return new;
end;$f$;
create trigger v56_invoice_totals before insert or update on public.business_invoices for each row execute function public.persen_v56_invoice_totals();
create trigger v5_invoice_insert_draft_only before insert on public.business_invoices for each row execute function public.persen_invoice_insert_draft_only();
create trigger v5_invoice_lock before update on public.business_invoices for each row execute function public.persen_lock_agreed_invoice();
create trigger check_invoice_payment before insert or update on public.invoice_payments for each row execute function public.persen_validate_invoice_payment();
create trigger v56_invoice_receipt after insert on public.invoice_payments for each row execute function public.persen_v56_invoice_receipt();
create trigger v5_payment_agreement before insert or update on public.invoice_payments for each row execute function public.persen_payment_requires_agreement();

-- ---------- check helpers ----------
create schema t; grant usage on schema t to authenticated;
create function t.ok(label text, cond boolean) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'FAIL %', label; end if;
  raise notice 'ok  %', label;
end $$;
create function t.fails(label text, stmt text, pattern text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if sqlerrm !~* pattern then raise exception 'FAIL % (wrong error: %)', label, sqlerrm; end if;
    raise notice 'ok  % (blocked: %)', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL % (it was not blocked)', label;
end $$;
-- An RPC answer that says no, with the expected words.
create function t.refused(label text, out_ jsonb, pattern text) returns void language plpgsql as $$
begin
  if coalesce((out_->>'ok')::boolean, true) or coalesce(out_->>'error','') !~* pattern then
    raise exception 'FAIL % (answer: %)', label, out_;
  end if;
  raise notice 'ok  % (refused: %)', label, out_->>'error';
end $$;
grant execute on all functions in schema t to authenticated;
create function t.as_owner() returns void language sql as $$ select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false) $$;
create function t.as_other() returns void language sql as $$ select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false) $$;
grant execute on all functions in schema t to authenticated;

-- ---------- seed (as the database owner) ----------
insert into auth.users values ('11111111-1111-1111-1111-111111111111','owner@x.com',now()), ('33333333-3333-3333-3333-333333333333','other@x.com',now());
insert into public.admin_users values ('11111111-1111-1111-1111-111111111111');
insert into public.cc_owner_pin(id, pin_hash) values (1, extensions.crypt('2468', extensions.gen_salt('bf')));
-- Y: like the Yalanis order: $258.50 less 15% = $219.72, approved by Persen, never signed by the customer.
-- N: unsigned, no approval, $200, with a $50 deposit. S: fully signed, $100. V: void. E: estimate.
-- O: another unsigned approved invoice, to prove the normal guards are unchanged.
insert into public.business_invoices(id, invoice_number, document_type, status, customer_name, customer_email, line_items, subtotal, discount_type, discount_value) values
 ('cccccccc-0000-0000-0000-00000000000a','Y-1','Invoice','Draft','Sweet 16','y@x.com','[{"name":"Tee","quantity":11,"unit_price":23.50}]',258.50,'Percent',15),
 ('cccccccc-0000-0000-0000-00000000000b','N-1','Invoice','Draft','No approval','n@x.com','[{"name":"Hoodie","quantity":10,"unit_price":20}]',200,'None',0),
 ('cccccccc-0000-0000-0000-00000000000c','S-1','Invoice','Draft','Signed','s@x.com','[{"name":"Hat","quantity":5,"unit_price":20}]',100,'None',0),
 ('cccccccc-0000-0000-0000-00000000000d','V-1','Invoice','Draft','Void one','v@x.com','[{"name":"Tee","quantity":1,"unit_price":10}]',10,'None',0),
 ('cccccccc-0000-0000-0000-00000000000e','E-1','Estimate','Draft','Estimate','e@x.com','[{"name":"Tee","quantity":2,"unit_price":10}]',20,'None',0),
 ('cccccccc-0000-0000-0000-00000000000f','O-1','Invoice','Draft','Other open','o@x.com','[{"name":"Jersey","quantity":10,"unit_price":30}]',300,'Percent',10);
update public.business_invoices set status = 'Void' where invoice_number = 'V-1';
insert into public.invoice_agreements(invoice_id, customer_email, snapshot, snapshot_sha256, agreement_terms, status, created_by, owner_signed_by, owner_name, owner_signed_at)
 select id, customer_email, '{}', 'x', 'Standard terms for this order, thanks.', 'Awaiting Customer Signature', '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Persen', now()
 from public.business_invoices where invoice_number in ('Y-1','O-1','S-1');
update public.invoice_agreements set status = 'Fully Signed', customer_signed_at = now()
 where invoice_id = 'cccccccc-0000-0000-0000-00000000000c';

\echo '--- before the change: tonight''s two errors on the Yalanis-like invoice'
set role authenticated; select t.as_owner();
select t.ok('B0 total is $219.72', (select total from public.business_invoices where invoice_number='Y-1') = 219.72);
select t.fails('B1 lowering the discount', $q$update public.business_invoices set discount_value = 30.37, discount_type='Percent' where invoice_number='Y-1'$q$, 'discounts cannot change');
select t.fails('B2 marking it Paid', $q$update public.business_invoices set status='Paid' where invoice_number='Y-1'$q$, 'must sign before invoice is Sent or Paid');
select t.ok('B3 deposit on N before the change', (public.cc_record_deposit('cccccccc-0000-0000-0000-00000000000b', 50, 'Cash', current_date, 'deposit')->>'ok')::boolean);
reset role;

\echo '--- apply the change'
\ir ../../supabase/storefront-migrations/20261220_01_settle_past_order.sql

\echo '--- who can use it, and when it says no'
set role authenticated; select t.as_other();
select t.fails('R1 not an owner', $q$select public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '2468')$q$, 'Owner permission required');
select t.as_owner();
select t.refused('R2 wrong PIN', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '1111'), 'Wrong PIN');
select t.refused('R3 customer already signed', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000c', 50, 'Cash', current_date, 'Paid at the party, rest forgiven', '2468'), 'customer signed');
select t.refused('R4 void', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000d', 5, 'Cash', current_date, 'Paid at the party, rest forgiven', '2468'), 'void');
select t.refused('R5 estimate', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000e', 5, 'Cash', current_date, 'Paid at the party, rest forgiven', '2468'), 'Only invoices');
select t.refused('R6 more than owed', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 300, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '2468'), 'more than the \$219.72');
select t.refused('R7 pays in full', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 219.72, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '2468'), 'pays it in full');
select t.refused('R8 future date', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180, 'Cash', current_date + 1, 'Paid at the party, rest forgiven', '2468'), 'future');
select t.refused('R9 no real reason', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180, 'Cash', date '2026-11-28', '  ok  ', '2468'), 'why the rest is forgiven');
select t.refused('R10 unknown method', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180, 'Bitcoin', date '2026-11-28', 'Paid at the party, rest forgiven', '2468'), 'how they paid');
select t.refused('R11 nothing paid', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 0, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '2468'), 'paid nothing');
select t.refused('R12 fractions of a cent', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180.005, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '2468'), 'dollars and cents');
select t.ok('R13 nothing was written by the refusals', (select count(*) from public.invoice_payments where invoice_id='cccccccc-0000-0000-0000-00000000000a') = 0 and (select count(*) from public.cc_invoice_writeoffs) = 0);

\echo '--- the Yalanis-like case: $180 paid, $39.72 forgiven'
select t.ok('S1 settle answers ok with $39.72 written off',
  (select (o->>'ok')::boolean and (o->>'written_off')::numeric = 39.72 and (o->>'paid_total')::numeric = 180
     from (select public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 180, 'Cash', date '2026-11-28', 'Paid $180 at the party, rest forgiven', '2468') o) x));
select t.ok('S2 one $180 cash payment dated Nov 28', (select count(*) = 1 and min(amount) = 180 and min(method) = 'Cash' and min(received_on) = date '2026-11-28' from public.invoice_payments where invoice_id='cccccccc-0000-0000-0000-00000000000a'));
select t.ok('S3 write-off row: $39.72, reason, who, linked payment', (select amount = 39.72 and paid_amount = 180 and reason like 'Paid $180%' and recorded_by = '11111111-1111-1111-1111-111111111111' and payment_id is not null and settled_on = date '2026-11-28' from public.cc_invoice_writeoffs where invoice_id='cccccccc-0000-0000-0000-00000000000a'));
select t.ok('S4 invoice is Paid, total and discount unchanged', (select status = 'Paid' and total = 219.72 and discount_value = 15 and subtotal = 258.50 from public.business_invoices where invoice_number='Y-1'));
select t.ok('S5 signing request voided with the reason', (select status = 'Voided' and void_reason like 'Settled offline: Paid $180%' and voided_by is not null from public.invoice_agreements where invoice_id='cccccccc-0000-0000-0000-00000000000a'));
select t.ok('S6 log row says settled, with the amounts', (select count(*) = 1 from public.cc_document_log where action = 'settled' and invoice_number = 'Y-1' and (detail->>'written_off')::numeric = 39.72 and (detail->>'paid_now')::numeric = 180 and actor = '11111111-1111-1111-1111-111111111111'));
select t.ok('S7 receipt shows $180 paid and $0 balance', (select total_paid = 180 and balance_due = 0 from public.payment_receipts where invoice_id='cccccccc-0000-0000-0000-00000000000a'));
select t.ok('S8 the switch is off after the step', coalesce(current_setting('persen.cc_settle', true), '') = '');
select t.refused('S9 settling it again', public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000a', 1, 'Cash', date '2026-11-28', 'Paid at the party, rest forgiven', '2468'), 'already settled');

\echo '--- a settled invoice stays locked'
select t.fails('L1 another payment on top', $q$insert into public.invoice_payments(invoice_id, amount) values ('cccccccc-0000-0000-0000-00000000000a', 1)$q$, 'exceeds|signatures are required');
select t.fails('L2 a deposit on top', $q$select public.cc_record_deposit('cccccccc-0000-0000-0000-00000000000a', 1, 'Cash', current_date, 'x')$q$, 'exceeds');
select t.fails('L3 changing the discount', $q$update public.business_invoices set discount_value = 20 where invoice_number='Y-1'$q$, 'settled and is locked');
select set_config('persen.cc_edit', 'on', false) \g /dev/null
select t.fails('L4 changing items even with Edit''s switch on', $q$update public.business_invoices set subtotal = 180 where invoice_number='Y-1'$q$, 'settled and is locked');
select set_config('persen.cc_edit', '', false) \g /dev/null
select t.fails('L5 back to Sent', $q$update public.business_invoices set status='Sent' where invoice_number='Y-1'$q$, 'stays Paid');
select t.fails('L6 to Void', $q$update public.business_invoices set status='Void' where invoice_number='Y-1'$q$, 'stays Paid');
update public.business_invoices set production_stage = 'picked_up', internal_notes = 'picked up' where invoice_number='Y-1';
select t.ok('L7 production stage and private notes can still change', (select production_stage = 'picked_up' from public.business_invoices where invoice_number='Y-1'));
-- Editing a settled invoice's payment is refused: its signing request is voided, and it must stay Paid.
select t.refused('L8 lowering its payment would reopen it', public.cc_edit_payment('invoice_payment', (select id from public.invoice_payments where invoice_id='cccccccc-0000-0000-0000-00000000000a'), 170, 'Cash', date '2026-11-28', 'x', '2468'), 'stays Paid|signatures are required');
select t.refused('L9 raising its payment past the total', public.cc_edit_payment('invoice_payment', (select id from public.invoice_payments where invoice_id='cccccccc-0000-0000-0000-00000000000a'), 190, 'Cash', date '2026-11-28', 'x', '2468'), 'exceeds');
select t.ok('L10 payment is still $180', (select amount = 180 from public.invoice_payments where invoice_id='cccccccc-0000-0000-0000-00000000000a'));

\echo '--- earlier deposit, nothing more paid, rest forgiven'
select t.ok('N1 settle with $0 now after a $50 deposit', (select (o->>'ok')::boolean and (o->>'written_off')::numeric = 150 from (select public.cc_settle_past_order('cccccccc-0000-0000-0000-00000000000b', 0, 'Other', current_date, 'Customer moved away, rest forgiven', '2468') o) x));
select t.ok('N2 no new payment, Paid, write-off $150 with $50 paid', (select count(*) = 1 from public.invoice_payments where invoice_id='cccccccc-0000-0000-0000-00000000000b')
  and (select status = 'Paid' from public.business_invoices where invoice_number='N-1')
  and (select amount = 150 and paid_amount = 50 and payment_id is null from public.cc_invoice_writeoffs where invoice_id='cccccccc-0000-0000-0000-00000000000b'));

\echo '--- the normal guards are unchanged for everything else'
select t.fails('G1 direct payment on an unsigned invoice', $q$insert into public.invoice_payments(invoice_id, amount) values ('cccccccc-0000-0000-0000-00000000000f', 10)$q$, 'signatures are required');
select t.fails('G2 discount change on an approved invoice', $q$update public.business_invoices set discount_value = 50 where invoice_number='O-1'$q$, 'discounts cannot change');
select t.fails('G3 marking an unsigned invoice Paid', $q$update public.business_invoices set status='Paid' where invoice_number='O-1'$q$, 'must sign before invoice is Sent or Paid');
select t.fails('G4 marking an unsigned invoice Sent', $q$update public.business_invoices set status='Sent' where invoice_number='O-1'$q$, 'must sign before invoice is Sent or Paid');
select t.ok('G5 deposit on command still works', (public.cc_record_deposit('cccccccc-0000-0000-0000-00000000000f', 10, 'Cash', current_date, 'deposit')->>'ok')::boolean);
select t.ok('G8 receipts on other invoices unchanged ($10 paid, $260 owed)', (select total_paid = 10 and balance_due = 260 from public.payment_receipts where invoice_id='cccccccc-0000-0000-0000-00000000000f'));
select t.ok('G6 and the invoice stays Draft', (select status = 'Draft' from public.business_invoices where invoice_number='O-1'));
select set_config('persen.cc_edit', 'on', false) \g /dev/null
update public.business_invoices set discount_value = 20 where invoice_number='O-1';
select set_config('persen.cc_edit', '', false) \g /dev/null
select t.ok('G7 Edit can still change an approved, unsettled invoice', (select total = 240 from public.business_invoices where invoice_number='O-1'));

\echo '--- who can see the write-offs'
select t.as_other();
select t.ok('W1 a customer sees no write-offs', (select count(*) = 0 from public.cc_invoice_writeoffs));
select t.fails('W2 a customer cannot add one', $q$insert into public.cc_invoice_writeoffs(invoice_id, amount, paid_amount, reason, settled_on, recorded_by) values ('cccccccc-0000-0000-0000-00000000000f', 1, 1, 'xxxxxxxxxxxx', current_date, '33333333-3333-3333-3333-333333333333')$q$, 'permission denied');
select t.as_owner();
select t.ok('W3 the owner sees both', (select count(*) = 2 from public.cc_invoice_writeoffs));
select t.fails('W4 the owner cannot change one by hand', $q$update public.cc_invoice_writeoffs set amount = 1$q$, 'permission denied');
reset role;

\echo '--- rollback'
\ir ../../supabase/storefront-migrations/20261220_01_settle_past_order_ROLLBACK.sql
select t.ok('X1 the step is gone', not exists (select 1 from pg_proc where proname = 'cc_settle_past_order'));
select t.ok('X2 settled records are kept', (select count(*) = 2 from public.cc_invoice_writeoffs) and (select status = 'Paid' from public.business_invoices where invoice_number='Y-1'));
set role authenticated; select t.as_owner();
select t.fails('X3 normal guard still there after rollback', $q$insert into public.invoice_payments(invoice_id, amount) values ('cccccccc-0000-0000-0000-00000000000f', 10)$q$, 'signatures are required');
reset role;
\echo 'ALL SETTLE CHECKS PASSED'
