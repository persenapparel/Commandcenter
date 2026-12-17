-- Run after owner_approvals_base.sql:
--   psql -f tests/sql/owner_approvals_base.sql
--   psql -v mig=supabase/storefront-migrations/20261217_01_pickup_signatures_and_deposits.sql -f tests/sql/pickup_deposit_test.sql
-- Every line prints a label and the value it checks. "ERROR" lines are expected only where the label says "blocked".
\set ON_ERROR_STOP 1
\c v7test
alter table public.business_invoices add column if not exists production_stage text
  check (production_stage is null or production_stage in ('approved','printing','ready','picked_up','shipped'));
insert into public.admin_users values('11111111-1111-1111-1111-111111111111') on conflict do nothing;
insert into auth.users values('11111111-1111-1111-1111-111111111111','owner@x.com',now()),('33333333-3333-3333-3333-333333333333','other@x.com',now()) on conflict do nothing;
insert into public.business_invoices(id,invoice_number,document_type,status,customer_name,customer_email,line_items,subtotal) values
 ('bbbbbbbb-0000-0000-0000-000000000001','PD-1','Invoice','Draft','Cust','cust@x.com','[{"name":"Hoodie","quantity":10,"unit_price":20}]',200),
 ('bbbbbbbb-0000-0000-0000-000000000002','PD-2','Estimate','Draft','Cust','cust@x.com','[{"name":"Tee","quantity":2,"unit_price":10}]',20),
 ('bbbbbbbb-0000-0000-0000-000000000003','PD-3','Invoice','Draft','Cust','cust@x.com','[{"name":"Tee","quantity":3,"unit_price":10}]',30);
\i :mig
\set ON_ERROR_STOP 0
\echo '--- before: a plain payment on an unsigned invoice is still blocked'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'B1 blocked direct insert'; insert into public.invoice_payments(invoice_id,amount) values('bbbbbbbb-0000-0000-0000-000000000001',10);
\echo '--- deposits'
select 'D1 deposit 100 on unsigned', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000001',100,'Cash',current_date,'50% deposit');
select 'D2 too much', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000001',150)->>'error';
select 'D3 zero', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000001',0)->>'error';
select 'D4 estimate', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000002',5)->>'error';
select 'D5 bad method', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000001',5,'Bitcoin')->>'error';
select 'D5b cents only', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000001',1.005)->>'error';
select 'D6 still Draft after part payment', status from public.business_invoices where id='bbbbbbbb-0000-0000-0000-000000000001';
select 'D7 one receipt made', count(*) from public.payment_receipts where invoice_id='bbbbbbbb-0000-0000-0000-000000000001';
select 'D8 pay the rest', public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000001',100,'Check')->>'balance';
select 'D8b now Paid', status from public.business_invoices where id='bbbbbbbb-0000-0000-0000-000000000001';
select 'D9 escape does not leak to next statement'; insert into public.invoice_payments(invoice_id,amount) values('bbbbbbbb-0000-0000-0000-000000000003',1);
select 'D10 manual Paid still blocked'; update public.business_invoices set status='Paid' where id='bbbbbbbb-0000-0000-0000-000000000003';
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false);
select 'D11 non-owner blocked'; select public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000003',1);
reset role;
set role anon; select 'D12 anon blocked'; select public.cc_record_deposit('bbbbbbbb-0000-0000-0000-000000000003',1); reset role;
\echo '--- production push (plain column update by the owner)'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
update public.business_invoices set production_stage='approved' where id='bbbbbbbb-0000-0000-0000-000000000003';
select 'P1 pushed', production_stage, status from public.business_invoices where id='bbbbbbbb-0000-0000-0000-000000000003';
update public.business_invoices set production_stage=null where id='bbbbbbbb-0000-0000-0000-000000000003';
select 'P2 taken out', production_stage is null from public.business_invoices where id='bbbbbbbb-0000-0000-0000-000000000003';
\echo '--- pickup signatures'
select 'S1 empty name', public.cc_record_pickup('bbbbbbbb-0000-0000-0000-000000000003','  ','data:image/png;base64,'||repeat('A',300))->>'error';
select 'S2 empty sig', public.cc_record_pickup('bbbbbbbb-0000-0000-0000-000000000003','Josh','data:image/png;base64,AA')->>'error';
select 'S3 not png', public.cc_record_pickup('bbbbbbbb-0000-0000-0000-000000000003','Josh','<svg>'||repeat('A',300))->>'error';
select 'S4 ok', (public.cc_record_pickup('bbbbbbbb-0000-0000-0000-000000000003','Josh T','data:image/png;base64,'||repeat('A',300),'Took 3 tees'))->>'ok';
select 'S5 stage picked_up', production_stage from public.business_invoices where id='bbbbbbbb-0000-0000-0000-000000000003';
select 'S6 owner reads', signer_name, note, recorded_by is not null from public.cc_pickup_signatures;
select 'S7 owner cannot insert directly'; insert into public.cc_pickup_signatures(invoice_id,signer_name,signature) values('bbbbbbbb-0000-0000-0000-000000000003','x','data:image/png;base64,'||repeat('A',300));
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false);
select 'S8 non-owner sees none', count(*) from public.cc_pickup_signatures;
select 'S9 non-owner blocked'; select public.cc_record_pickup('bbbbbbbb-0000-0000-0000-000000000003','x','data:image/png;base64,'||repeat('A',300));
reset role;
set role anon; select 'S10 anon blocked'; select count(*) from public.cc_pickup_signatures; reset role;
\echo '--- signed flow unchanged'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'U1 legacy agreement', public.persen_create_invoice_agreement('bbbbbbbb-0000-0000-0000-000000000003','Standard terms for this order, thanks.') is not null;
reset role;
\echo '--- delete cascades signatures'
delete from public.invoice_payments where invoice_id='bbbbbbbb-0000-0000-0000-000000000003';
delete from public.invoice_agreement_events; delete from public.invoice_agreements where invoice_id='bbbbbbbb-0000-0000-0000-000000000003';
delete from public.business_invoices where id='bbbbbbbb-0000-0000-0000-000000000003';
select 'X1 signatures gone', count(*) from public.cc_pickup_signatures;
\echo '--- rollback file runs'
\i :rb
select 'R1 rpc gone', count(*) from pg_proc where proname in ('cc_record_pickup','cc_record_deposit');
