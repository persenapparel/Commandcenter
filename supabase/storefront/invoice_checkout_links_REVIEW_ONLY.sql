-- REVIEW ONLY — not applied anywhere. Shareable checkout links for invoices.
-- Target: the STOREFRONT Supabase project (icxeuh…), where business_invoices,
-- invoice_payments and admin_users live. NOT the POS project.
--
-- What it does: the owner creates a long random link for one invoice. Anyone
-- with that exact link can see that one invoice as a checkout-style page
-- (items, totals, paid, balance, how to pay) and tap "I paid with Venmo /
-- Apple Cash / cash or check", which the owner then sees in the dashboard
-- and confirms by recording the payment as today. No card details anywhere.
--
-- What the public can do: only call checkout_invoice(token) and
-- checkout_mark_sent(token, method). Neither returns email, phone, internal
-- notes, payments detail or any other invoice. The table itself is not
-- readable by the public. Links can be revoked and expire after 60 days.
--
-- Before applying (approval process: reason → tables → rollback → staging test → owner approval):
--   1. Take the P1-5 schema-only dump and check the business_invoices and
--      invoice_payments column names used below against it.
--   2. Test in a disposable database restored from the schema dump.
--   3. The dashboard works before and after: until this runs, the
--      "Checkout link" button says links are not set up yet.

begin;

create table if not exists public.invoice_checkout_links (
  token text primary key check (token ~ '^[a-f0-9]{48}$'),
  invoice_id uuid not null references public.business_invoices(id) on delete cascade,
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '60 days',
  revoked_at timestamptz,
  claimed_method text check (claimed_method in ('venmo','apple_cash','cash_check')),
  claimed_at timestamptz,
  opened_at timestamptz
);
create index if not exists invoice_checkout_links_invoice_idx on public.invoice_checkout_links(invoice_id);
alter table public.invoice_checkout_links enable row level security;
revoke all on public.invoice_checkout_links from public, anon;

-- Owner (admin_users) can create, list and revoke links from the dashboard.
drop policy if exists checkout_links_admin_all on public.invoice_checkout_links;
create policy checkout_links_admin_all on public.invoice_checkout_links
  for all to authenticated
  using (exists (select 1 from public.admin_users a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admin_users a where a.user_id = auth.uid()));
grant select, insert, update on public.invoice_checkout_links to authenticated;

-- Public: read one invoice by its link, customer-safe fields only.
create or replace function public.checkout_invoice(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_link public.invoice_checkout_links;
  v_inv public.business_invoices;
  v_paid numeric;
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48}$' then return null; end if;
  select * into v_link from public.invoice_checkout_links
   where token = p_token and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_inv from public.business_invoices where id = v_link.invoice_id;
  if not found or v_inv.status in ('Void','Draft') then return null; end if;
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
    'claimed_method', v_link.claimed_method,
    'claimed_at', v_link.claimed_at
  );
end;
$$;

-- Public: "I paid with …". Records the customer's note only; the owner still
-- confirms by recording a real payment on the invoice.
create or replace function public.checkout_mark_sent(p_token text, p_method text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token is null or p_token !~ '^[a-f0-9]{48}$' or p_method not in ('venmo','apple_cash','cash_check') then return false; end if;
  update public.invoice_checkout_links
     set claimed_method = p_method, claimed_at = now()
   where token = p_token and revoked_at is null and expires_at > now()
     and (claimed_at is null or claimed_at < now() - interval '1 minute');
  return found;
end;
$$;

revoke all on function public.checkout_invoice(text) from public;
revoke all on function public.checkout_mark_sent(text, text) from public;
grant execute on function public.checkout_invoice(text) to anon, authenticated;
grant execute on function public.checkout_mark_sent(text, text) to anon, authenticated;

commit;

-- Rollback (the dashboard and checkout page fall back to "not set up yet"):
-- begin;
-- drop function if exists public.checkout_mark_sent(text, text);
-- drop function if exists public.checkout_invoice(text);
-- drop table if exists public.invoice_checkout_links;
-- commit;
