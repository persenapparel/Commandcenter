-- REVIEW ONLY. Command Center project, not POS staging project.
-- Prerequisite: website estimate-customer-response branch migration
-- database/estimate-tracking-20261204-REVIEW-ONLY.sql, on a disposable clone.
begin;
-- Fail the migration rather than silently selecting one of existing duplicates.
create unique index if not exists business_invoices_one_per_source_estimate
 on public.business_invoices(source_estimate_id) where source_estimate_id is not null;

-- Enforce the same rule on every insertion path (including the existing admin
-- UI). An accepted POS estimate can create only a draft invoice, not a paid or
-- sent invoice. Existing agreement and payment constraints are not changed.
create or replace function public.guard_pos_estimate_conversion()
returns trigger language plpgsql security definer set search_path='' as $$
declare d public.business_invoices%rowtype;
begin
 if tg_op='UPDATE' then
  if new.source_estimate_id is distinct from old.source_estimate_id then
   raise exception 'Source estimate cannot be reassigned' using errcode='23514';
  end if;
  return new;
 end if;
 if new.source_estimate_id is null then return new; end if;
 select * into d from public.business_invoices where id=new.source_estimate_id for update;
 if not found or d.document_type<>'Estimate' then
  raise exception 'Source estimate unavailable' using errcode='23514';
 end if;
 if d.invoice_number !~ '^EST-POS-[A-F0-9]{48}$' then return new; end if;
 if lower(d.status::text) not in ('draft','sent') or not exists (
  select 1 from public.estimate_customer_responses r
   where r.invoice_id=d.id and r.response='accepted'
   and r.snapshot_hash=public.estimate_response_snapshot(d)
   and r.email_hash=encode(extensions.digest(lower(trim(d.customer_email)),'sha256'),'hex')
 ) then raise exception 'Current estimate has not been accepted' using errcode='23514'; end if;
 if new.document_type<>'Invoice' or new.status<>'Draft'
  or row(new.customer_name,new.customer_email,new.customer_organization,new.contact_id,new.line_items::jsonb,new.subtotal,new.shipping,new.tax_amount,new.discount_type,new.discount_value,new.discount_amount,new.total,new.public_notes)
   is distinct from row(d.customer_name,d.customer_email,d.customer_organization,d.contact_id,d.line_items::jsonb,d.subtotal,d.shipping,d.tax_amount,d.discount_type,d.discount_value,d.discount_amount,d.total,d.public_notes)
 then raise exception 'Converted draft must match accepted estimate' using errcode='23514'; end if;
 return new;
end $$;
revoke all on function public.guard_pos_estimate_conversion() from public,anon,authenticated;
drop trigger if exists guard_pos_estimate_conversion on public.business_invoices;
create trigger guard_pos_estimate_conversion before insert or update of source_estimate_id
 on public.business_invoices for each row execute function public.guard_pos_estimate_conversion();

-- Owner-only, atomic, idempotent conversion for the Command Center UI. The
-- staging POS must not call this via a browser service credential. A separately
-- authenticated and scoped server bridge is required before enabling POS access.
create or replace function public.convert_accepted_pos_estimate(p_estimate uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.business_invoices%rowtype; v public.business_invoices%rowtype; n text;
begin
 if auth.uid() is null or not public.is_persen_admin() then
  raise exception 'Owner authorization required' using errcode='42501';
 end if;
 select * into d from public.business_invoices where id=p_estimate and document_type='Estimate' and invoice_number ~ '^EST-POS-[A-F0-9]{48}$' for update;
 if not found then raise exception 'Estimate unavailable' using errcode='23514'; end if;
 select * into v from public.business_invoices where source_estimate_id=d.id;
 if found then
  if v.document_type<>'Invoice' then raise exception 'Conflicting source document' using errcode='23514'; end if;
  return jsonb_build_object('id',v.id,'invoice_number',v.invoice_number,'existing',true);
 end if;
 n:='INV-POS-'||upper(replace(d.id::text,'-',''));
 insert into public.business_invoices(document_type,status,source_estimate_id,contact_id,invoice_number,customer_name,customer_email,customer_organization,line_items,subtotal,shipping,tax_amount,discount_type,discount_value,discount_amount,total,due_date,public_notes)
 values('Invoice','Draft',d.id,d.contact_id,n,d.customer_name,d.customer_email,d.customer_organization,d.line_items,d.subtotal,d.shipping,d.tax_amount,d.discount_type,d.discount_value,d.discount_amount,d.total,null,d.public_notes)
 returning * into v;
 return jsonb_build_object('id',v.id,'invoice_number',v.invoice_number,'existing',false);
end $$;
revoke all on function public.convert_accepted_pos_estimate(uuid) from public,anon,authenticated;
grant execute on function public.convert_accepted_pos_estimate(uuid) to authenticated;
-- Owner-only current response summaries for the existing document tracker.
create or replace function public.list_pos_estimate_responses()
returns table(invoice_id uuid,response text,change_message text,responded_at timestamptz)
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_persen_admin() then
  raise exception 'Owner authorization required' using errcode='42501';
 end if;
 return query select r.invoice_id,r.response,r.change_message,r.responded_at
 from public.estimate_customer_responses r join public.business_invoices d on d.id=r.invoice_id
 where d.document_type='Estimate' and d.invoice_number ~ '^EST-POS-[A-F0-9]{48}$'
 and lower(d.status::text) in ('draft','sent')
 and r.snapshot_hash=public.estimate_response_snapshot(d)
 and r.email_hash=encode(extensions.digest(lower(trim(d.customer_email)),'sha256'),'hex')
 order by r.responded_at desc limit 300;
end $$;
revoke all on function public.list_pos_estimate_responses() from public,anon,authenticated;
grant execute on function public.list_pos_estimate_responses() to authenticated;
commit;
