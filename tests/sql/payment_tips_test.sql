-- Tips on invoice payments (cc_record_payment_tip) on a LOCAL copy of the storefront invoice schema.
-- No live data, no Supabase. The live functions are installed the same way as in settle_past_order_test.sql
-- (Dec 17 and Dec 20 migrations as applied), and cc_record_deposit is checked against the live fingerprint.
-- Run from the repository root:
--   psql -X -q -v ON_ERROR_STOP=1 -f tests/sql/payment_tips_test.sql
-- Every check prints "ok ..." as a NOTICE. Any failed check stops the run with "FAIL ..." and a non-zero exit.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
drop database if exists tipstest;
create database tipstest;
\c tipstest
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

-- Live has the Dec 20 settle migration applied too.
\ir ../../supabase/storefront-migrations/20261220_01_settle_past_order.sql

-- ---------- seed (as the database owner) ----------
insert into auth.users values ('11111111-1111-1111-1111-111111111111','owner@x.com',now()), ('33333333-3333-3333-3333-333333333333','other@x.com',now());
insert into public.admin_users values ('11111111-1111-1111-1111-111111111111');
-- L: like Liam's invoice: $153.50, approved by Persen, customer hasn't signed. S: fully signed, $100.
-- V: void. E: estimate.
insert into public.business_invoices(id, invoice_number, document_type, status, customer_name, customer_email, line_items, subtotal, discount_type, discount_value) values
 ('dddddddd-0000-0000-0000-00000000000a','L-1','Invoice','Draft','Liam','l@x.com','[{"name":"Hoodie order","quantity":1,"unit_price":153.50}]',153.50,'None',0),
 ('dddddddd-0000-0000-0000-00000000000c','S-1','Invoice','Draft','Signed','s@x.com','[{"name":"Hat","quantity":5,"unit_price":20}]',100,'None',0),
 ('dddddddd-0000-0000-0000-00000000000d','V-1','Invoice','Draft','Void one','v@x.com','[{"name":"Tee","quantity":1,"unit_price":10}]',10,'None',0),
 ('dddddddd-0000-0000-0000-00000000000e','E-1','Estimate','Draft','Estimate','e@x.com','[{"name":"Tee","quantity":2,"unit_price":10}]',20,'None',0);
update public.business_invoices set status = 'Void' where invoice_number = 'V-1';
insert into public.invoice_agreements(invoice_id, customer_email, snapshot, snapshot_sha256, agreement_terms, status, created_by, owner_signed_by, owner_name, owner_signed_at)
 select id, customer_email, '{}', 'x', 'Standard terms for this order, thanks.', 'Awaiting Customer Signature', '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111', 'Persen', now()
 from public.business_invoices where invoice_number in ('L-1','S-1');
update public.invoice_agreements set status = 'Fully Signed', customer_signed_at = now()
 where invoice_id = 'dddddddd-0000-0000-0000-00000000000c';

grant usage on schema t to anon; grant execute on all functions in schema t to anon;

\echo '--- before the change'
select t.ok('B0 L-1 total is $153.50', (select total from public.business_invoices where invoice_number='L-1') = 153.50);
-- Same cc_record_deposit as live (md5 of pg_get_functiondef read from the storefront project on Dec 21).
select t.ok('B1 local cc_record_deposit matches live', (select md5(pg_get_functiondef('public.cc_record_deposit(uuid,numeric,text,date,text)'::regprocedure))) = 'ce6d17607979538e5cecf4cf2e730817');
set role authenticated; select t.as_owner();
select t.refused('B2 today: $154 on a $153.50 invoice is refused', public.cc_record_deposit('dddddddd-0000-0000-0000-00000000000a', 154, 'Cash', current_date, ''), 'more than the \$153\.50 still owed');
reset role;

\echo '--- apply the change'
\ir ../../supabase/storefront-migrations/20261221_01_payment_tips.sql

\echo '--- who can use it'
set role anon;
select t.fails('A1 anon cannot call it', $q$select public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0.50, 'Cash', current_date, '')$q$, 'permission denied');
set role authenticated; select t.as_other();
select t.fails('A2 a signed-in non-owner cannot call it', $q$select public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0.50, 'Cash', current_date, '')$q$, 'Owner permission required');
select t.fails('A3 a non-owner cannot write tips directly', $q$insert into public.cc_invoice_tips(invoice_id, payment_id, amount, method, received_on) values ('dddddddd-0000-0000-0000-00000000000a', gen_random_uuid(), 1, 'Cash', current_date)$q$, 'permission denied');
select t.as_owner();
select t.fails('A4 the owner cannot write tips directly either (only the function does)', $q$insert into public.cc_invoice_tips(invoice_id, payment_id, amount, method, received_on) values ('dddddddd-0000-0000-0000-00000000000a', gen_random_uuid(), 1, 'Cash', current_date)$q$, 'permission denied');
select t.fails('A5 the owner cannot change a tip directly', $q$update public.cc_invoice_tips set amount = 99$q$, 'permission denied');

\echo '--- when it says no (and writes nothing)'
select t.refused('R1 a $0 tip', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0, 'Cash', current_date, ''), 'tip above \$0');
select t.refused('R2 a tip with part of a cent', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0.505, 'Cash', current_date, ''), 'dollars and cents');
select t.refused('R3 a tip bigger than the payment', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 10, 20, 'Cash', current_date, ''), 'more than the payment');
select t.refused('R4 payment over what is owed, even with a tip', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 154, 0.50, 'Cash', current_date, ''), 'more than the \$153\.50 still owed');
select t.refused('R5 an estimate', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000e', 10, 1, 'Cash', current_date, ''), 'Estimates cannot take payments');
select t.refused('R6 a void invoice', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000d', 10, 1, 'Cash', current_date, ''), 'void');
select t.refused('R7 a made-up method', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0.50, 'Bitcoin', current_date, ''), 'Pick how they paid');
select t.refused('R8 a day in the future', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0.50, 'Cash', current_date + 5, ''), 'Pick the day');
select t.ok('R9 nothing was written by any refusal', (select count(*) from public.cc_invoice_tips) = 0 and (select count(*) from public.invoice_payments) = 0 and (select count(*) from public.payment_receipts) = 0);

\echo '--- Liam''s case: $154 handed over, $153.50 pays the invoice, $0.50 is a tip'
select t.ok('L1 saved', (public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 153.50, 0.50, 'Cash', current_date, 'Paid at pickup')->>'ok')::boolean);
select t.ok('L2 one payment of $153.50 (not $154)', (select count(*) = 1 and sum(amount) = 153.50 from public.invoice_payments where invoice_id='dddddddd-0000-0000-0000-00000000000a'));
select t.ok('L3 one tip of $0.50, tied to that payment', (select count(*) = 1 and sum(t.amount) = 0.50 and bool_and(t.payment_id = p.id) and bool_and(t.method = 'Cash') and bool_and(t.received_on = current_date) and bool_and(t.recorded_by = '11111111-1111-1111-1111-111111111111') from public.cc_invoice_tips t join public.invoice_payments p on p.invoice_id = t.invoice_id where t.invoice_id='dddddddd-0000-0000-0000-00000000000a'));
select t.ok('L4 invoice total unchanged at $153.50', (select total from public.business_invoices where invoice_number='L-1') = 153.50);
select t.ok('L5 invoice is Paid (balance $0)', (select status from public.business_invoices where invoice_number='L-1') = 'Paid');
select t.ok('L6 receipt shows the $153.50 payment and $0 balance', (select count(*) = 1 and sum(payment_amount) = 153.50 and sum(total) = 153.50 and sum(balance_due) = 0 from public.payment_receipts where invoice_id='dddddddd-0000-0000-0000-00000000000a'));
select t.refused('L7 a second payment with a tip on a paid invoice is refused', public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000a', 1, 1, 'Cash', current_date, ''), 'more than the \$0\.00 still owed');
select t.ok('L8 still one tip', (select count(*) from public.cc_invoice_tips) = 1);

\echo '--- a partial payment with a tip on a signed invoice'
select t.ok('P1 $60 + $5 tip saved, $40 still owed', (public.cc_record_payment_tip('dddddddd-0000-0000-0000-00000000000c', 60, 5, 'Card (external)', current_date - 1, 'Venmo @x')->>'balance')::numeric = 40);
select t.ok('P2 signed invoice not Paid yet', (select status from public.business_invoices where invoice_number='S-1') <> 'Paid');
select t.ok('P3 plain deposit still works and adds no tip', (public.cc_record_deposit('dddddddd-0000-0000-0000-00000000000c', 40, 'Cash', current_date, '')->>'ok')::boolean and (select count(*) from public.cc_invoice_tips) = 2);
select t.ok('P4 tips never count toward what was paid', (select sum(amount) from public.invoice_payments where invoice_id='dddddddd-0000-0000-0000-00000000000c') = 100);

\echo '--- who can read tips'
select t.ok('V1 the owner sees both tips', (select count(*) from public.cc_invoice_tips) = 2);
select t.as_other();
select t.ok('V2 a non-owner sees none', (select count(*) from public.cc_invoice_tips) = 0);
reset role;

\echo '--- rollback'
\ir ../../supabase/storefront-migrations/20261221_01_payment_tips_ROLLBACK.sql
select t.ok('K1 tip function gone', to_regprocedure('public.cc_record_payment_tip(uuid,numeric,numeric,text,date,text)') is null);
select t.ok('K2 tips table gone', to_regclass('public.cc_invoice_tips') is null);
select t.ok('K3 payments stay as ordinary payments', (select count(*) from public.invoice_payments) = 3);
select t.ok('K4 cc_record_deposit untouched', (select md5(pg_get_functiondef('public.cc_record_deposit(uuid,numeric,text,date,text)'::regprocedure))) = 'ce6d17607979538e5cecf4cf2e730817');
\ir ../../supabase/storefront-migrations/20261221_01_payment_tips.sql
select t.ok('K5 the migration applies again cleanly after a rollback', to_regclass('public.cc_invoice_tips') is not null);

\echo 'ALL TIP CHECKS PASSED'
\c postgres
drop database tipstest;
