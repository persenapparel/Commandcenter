drop function if exists public.persen_sign_invoice_agreement_drawn(uuid, text, boolean, text);
create or replace view public.customer_portal_agreements with (security_invoker=true) as
 select id, snapshot, snapshot_sha256, agreement_terms, status, created_at,
        owner_name, owner_signed_at, customer_name, customer_signed_at
   from public.invoice_agreements
  where (select auth.uid()) is not null and public.persen_verified_invoice_customer(customer_email)
    and status <> 'Awaiting Persen Signature';
-- CREATE OR REPLACE VIEW can't drop a column; if the line above errors, drop and recreate the view and re-grant SELECT to authenticated.
alter table public.invoice_agreements drop constraint if exists invoice_agreements_customer_signature_png_check;
alter table public.invoice_agreements drop column if exists customer_signature_png;
