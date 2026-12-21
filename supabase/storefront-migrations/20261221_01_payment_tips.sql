-- Storefront project (icxeuhkqxxhdkfdappio). Dec 21, 2026.
-- Tips on invoice payments: when a customer hands over more than they owe and means the extra as a
-- tip (Liam: $154 on a $153.50 invoice), the owner records the payment and the tip in one step.
--   * The payment goes in invoice_payments exactly as cc_record_deposit records it today (this
--     function calls cc_record_deposit, so every existing rule and receipt still applies).
--   * The tip goes in a new owner-only table, cc_invoice_tips, tied to that payment. It is never
--     added to the invoice total, the balance, sales, tax or Rewards spend.
-- Nothing existing is changed: no table, trigger or function is altered.
-- Rollback: 20261221_01_payment_tips_ROLLBACK.sql
begin;

create table if not exists public.cc_invoice_tips (
  id          uuid          primary key default gen_random_uuid(),
  invoice_id  uuid          not null references public.business_invoices(id) on delete restrict,
  payment_id  uuid          not null unique references public.invoice_payments(id) on delete cascade,
  amount      numeric(12,2) not null check (amount > 0 and amount <= 10000),
  method      text          not null check (method in ('Cash','Check','Bank transfer','Card (external)','Other')),
  received_on date          not null,
  recorded_by uuid,
  recorded_at timestamptz   not null default now()
);
create index if not exists cc_invoice_tips_invoice on public.cc_invoice_tips(invoice_id);
create index if not exists cc_invoice_tips_received on public.cc_invoice_tips(received_on);
comment on table public.cc_invoice_tips is 'Tips given with an invoice payment. Kept apart from the invoice total, balance, sales and tax. Owner-only. Written only by cc_record_payment_tip.';
alter table public.cc_invoice_tips enable row level security;
revoke all on public.cc_invoice_tips from public, anon, authenticated;
grant select on public.cc_invoice_tips to authenticated;
drop policy if exists cc_invoice_tips_owner_read on public.cc_invoice_tips;
create policy cc_invoice_tips_owner_read on public.cc_invoice_tips
  for select to authenticated using (public.is_persen_admin());

-- Record a payment toward the invoice plus a tip on top, in one transaction.
-- p_amount: the part that pays the invoice (same rules as cc_record_deposit: above $0, no more than owed).
-- p_tip:    the extra, kept as a tip. Above $0, cents only, no more than the payment itself (a typo guard).
create or replace function public.cc_record_payment_tip(p_id uuid, p_amount numeric, p_tip numeric,
  p_method text default 'Other', p_received_on date default current_date, p_notes text default '')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); out_ jsonb; pay_id uuid; m text := coalesce(nullif(p_method, ''), 'Other');
begin
  if uid is null or not public.is_persen_admin() then raise exception 'Owner permission required'; end if;
  if p_tip is null or p_tip <= 0 then return jsonb_build_object('ok', false, 'error', 'Enter a tip above $0, or save it as a plain payment.'); end if;
  if round(p_tip, 2) <> p_tip then return jsonb_build_object('ok', false, 'error', 'Use dollars and cents only for the tip.'); end if;
  if p_amount is not null and p_amount > 0 and p_tip > p_amount then
    return jsonb_build_object('ok', false, 'error', 'The tip is more than the payment itself. Check the two amounts.');
  end if;
  if p_tip > 10000 then return jsonb_build_object('ok', false, 'error', 'That tip is too large. Check the amount.'); end if;
  -- The payment, with every rule cc_record_deposit already has (owner, invoice, amount, method, date, balance).
  out_ := public.cc_record_deposit(p_id, p_amount, m, p_received_on, p_notes);
  if coalesce((out_->>'ok')::boolean, false) is not true then return out_; end if;
  pay_id := (out_->>'payment_id')::uuid;
  insert into public.cc_invoice_tips(invoice_id, payment_id, amount, method, received_on, recorded_by)
    values (p_id, pay_id, p_tip, m, p_received_on, uid);
  return out_ || jsonb_build_object('tip', p_tip);
end $$;
revoke all on function public.cc_record_payment_tip(uuid, numeric, numeric, text, date, text) from public, anon;
grant execute on function public.cc_record_payment_tip(uuid, numeric, numeric, text, date, text) to authenticated;

commit;
