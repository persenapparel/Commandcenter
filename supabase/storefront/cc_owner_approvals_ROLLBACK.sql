-- Rollback for cc_owner_approvals.sql. Run only if the new approval flow must be removed.
-- Before running: if any document now has more than one agreement (an edited one has a voided + a new one),
-- the old unique constraint cannot come back until the extra voided rows are dealt with; check with:
--   select invoice_id, count(*) from public.invoice_agreements group by 1 having count(*) > 1;
drop trigger if exists cc_mark_sent_when_signed on public.invoice_agreements;
drop function if exists public.cc_mark_sent_when_signed();
drop function if exists public.cc_approve_document(uuid,text,text,text);
drop function if exists public.cc_edit_document(uuid,jsonb);
drop function if exists public.cc_delete_document(uuid,text);
drop function if exists public.cc_set_pin(text,text);
drop function if exists public.cc_pin_status();
drop function if exists public.cc_pin_check(text);
-- Then restore the previous bodies of persen_lock_agreed_invoice, persen_v56_invoice_totals,
-- persen_create_invoice_agreement, checkout_invoice and checkout_mark_sent (saved in
-- tests/sql/owner_approvals_base.sql (copied from production on 2026-12-10)), and if no document has two agreements:
--   drop index if exists public.invoice_agreements_one_active;
--   alter table public.invoice_agreements add constraint invoice_agreements_invoice_id_key unique (invoice_id);
-- cc_owner_pin and cc_document_log can stay (owner-only, unused) or be dropped.
