-- Online invoice signing: customers draw their signature with a finger or mouse.
-- Adds an optional drawn signature (PNG data URL) to invoice_agreements, a signing RPC that
-- records it together with the existing typed-name signature, and exposes it to the customer view.
-- Existing typed-only signatures are untouched and keep displaying as before.
alter table public.invoice_agreements add column if not exists customer_signature_png text;
alter table public.invoice_agreements drop constraint if exists invoice_agreements_customer_signature_png_check;
alter table public.invoice_agreements add constraint invoice_agreements_customer_signature_png_check
  check (customer_signature_png is null or (customer_signature_png ~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' and length(customer_signature_png) between 200 and 400000));

create or replace view public.customer_portal_agreements with (security_invoker=true) as
 select id, snapshot, snapshot_sha256, agreement_terms, status, created_at,
        owner_name, owner_signed_at, customer_name, customer_signed_at, customer_signature_png
   from public.invoice_agreements
  where (select auth.uid()) is not null and public.persen_verified_invoice_customer(customer_email)
    and status <> 'Awaiting Persen Signature';

create or replace function public.persen_sign_invoice_agreement_drawn(p_agreement_id uuid, p_typed_name text, p_consent boolean, p_signature_png text)
returns text language plpgsql security definer set search_path = public, extensions, pg_temp as $fn$
declare st text; res text;
begin
  if (select auth.uid()) is null then raise exception 'Sign in to sign this agreement'; end if;
  if p_signature_png is null or p_signature_png !~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$'
     or length(p_signature_png) not between 200 and 400000 then
    raise exception 'Draw your signature in the box before signing';
  end if;
  select status into st from public.invoice_agreements where id = p_agreement_id;
  if not found then raise exception 'Agreement not found'; end if;
  if st is distinct from 'Awaiting Customer Signature' then raise exception 'This agreement is not waiting for a customer signature'; end if;
  -- Same checks as before: confirmed customer email, consent, name, locked-document digest.
  res := public.persen_sign_invoice_agreement(p_agreement_id, p_typed_name, p_consent);
  update public.invoice_agreements set customer_signature_png = p_signature_png
   where id = p_agreement_id and status = 'Fully Signed' and customer_signed_by = (select auth.uid());
  if not found then raise exception 'Signature could not be recorded'; end if;
  return res;
end $fn$;
revoke all on function public.persen_sign_invoice_agreement_drawn(uuid, text, boolean, text) from public, anon;
grant execute on function public.persen_sign_invoice_agreement_drawn(uuid, text, boolean, text) to authenticated;
