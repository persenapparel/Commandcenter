\set ON_ERROR_STOP 1
\c v7test
-- seed
insert into public.admin_users values('11111111-1111-1111-1111-111111111111');
insert into auth.users values('11111111-1111-1111-1111-111111111111','owner@x.com',now()),('22222222-2222-2222-2222-222222222222','cust@x.com',now()),('33333333-3333-3333-3333-333333333333','other@x.com',now());
insert into public.business_invoices(id,invoice_number,document_type,status,customer_name,customer_email,line_items,subtotal) values
 ('aaaaaaaa-0000-0000-0000-000000000001','PA-1','Invoice','Draft','Cust','cust@x.com','[{"name":"Tee","quantity":10,"unit_price":20}]',200),
 ('aaaaaaaa-0000-0000-0000-000000000002','PA-2','Estimate','Draft','Cust','cust@x.com','[{"name":"Hoodie","quantity":2,"unit_price":40}]',80),
 ('aaaaaaaa-0000-0000-0000-000000000003','PA-3','Invoice','Draft','Old','cust@x.com','[{"name":"Tee","quantity":1,"unit_price":10}]',10);
-- an old-style agreement already fully signed on PA-3 (legacy flow), to prove nothing old breaks
\i /var/tmp/pgtest/v7/cc_owner_approvals.sql
\set ON_ERROR_STOP 0
\echo '--- legacy agreement flow still works'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'L1 create', public.persen_create_invoice_agreement('aaaaaaaa-0000-0000-0000-000000000003','Standard terms for this order, thanks.') is not null;
select 'L2 owner sign', public.persen_sign_invoice_agreement((select id from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000003'),'Owner',true);
reset role;
\echo '--- PIN'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'P1 status before', public.cc_pin_status();
select 'P2 set', public.cc_set_pin(null,'63712');
select 'P3 change needs current', public.cc_set_pin('11111','22222')->>'error';
select 'P4 table hidden'; select * from public.cc_owner_pin;
select 'P5 pin_check not callable'; select public.cc_pin_check('63712');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false);
select 'P6 non-owner cannot set'; select public.cc_set_pin(null,'1234');
select 'P7 non-owner approve'; select public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000001','63712','Standard terms for this order, thanks.');
reset role;
set role anon; select 'P8 anon approve'; select public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000001','63712','Standard terms for this order, thanks.'); reset role;
\echo '--- approve'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'A1 wrong pin', public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000001','00000','Standard terms for this order, thanks.')->>'error';
select 'A1b failed counted (as postgres below)';
reset role; select 'A1c failed=2 (P3 + A1)', failed=2 from public.cc_owner_pin;
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'A2 approve invoice', public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000001','63712','Standard terms for this order, thanks.','Deposit: 50% to start')->>'ok';
select 'A3 agreement awaiting customer', status, owner_name from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000001';
select 'A4 deposit note saved + still Draft', public_notes, status from public.business_invoices where id='aaaaaaaa-0000-0000-0000-000000000001';
select 'A5 approve estimate', public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000002','63712','Standard terms for this order, thanks.')->>'ok';
select 'A6 estimate snapshot type', snapshot->>'document_type' from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000002';
select 'A7 approve again replaces (1 active, 1 voided)', public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000002','63712','Standard terms for this order, thanks.')->>'ok';
select 'A8 counts', status, count(*) from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000002' group by 2 order by 2;
select 'A9 direct edit blocked while approved'; update public.business_invoices set customer_name='X' where id='aaaaaaaa-0000-0000-0000-000000000001';
select 'A10 cannot mark Sent before customer signs'; update public.business_invoices set status='Sent' where id='aaaaaaaa-0000-0000-0000-000000000001';
select 'A11 payment blocked before signature'; insert into public.invoice_payments(invoice_id,amount) values('aaaaaaaa-0000-0000-0000-000000000001',10);
reset role;
\echo '--- pay link while waiting for signature'
insert into public.invoice_checkout_links(token,invoice_id,created_by) values(repeat('ab',24),'aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111'),(repeat('cd',24),'aaaaaaaa-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111');
insert into public.business_invoices(id,invoice_number,document_type,status,customer_name,customer_email,line_items,subtotal) values ('aaaaaaaa-0000-0000-0000-000000000004','PA-4','Invoice','Draft','N','cust@x.com','[{"name":"A","quantity":1,"unit_price":5}]',5);
insert into public.invoice_checkout_links(token,invoice_id,created_by) values(repeat('ef',24),'aaaaaaaa-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111');
set role anon;
select 'C1 approved draft opens, needs signature', (public.checkout_invoice(repeat('ab',24)))->>'needs_signature', (public.checkout_invoice(repeat('ab',24)))->>'signed';
select 'C2 unapproved draft does not open', public.checkout_invoice(repeat('ef',24)) is null;
select 'C3 I paid refused before signature', public.checkout_mark_sent(repeat('ab',24),'venmo') = false;
reset role;
\echo '--- customer signs'
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
select 'S1 customer sees it in portal', count(*) from public.customer_portal_agreements;
select 'S2 sign', public.persen_sign_invoice_agreement((select id from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000001' and status<>'Voided'),'Cust Omer',true);
select 'S3 sign estimate', public.persen_sign_invoice_agreement((select id from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000002' and status<>'Voided'),'Cust Omer',true);
reset role;
select 'S4 now Sent', invoice_number, status from public.business_invoices where id in ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002') order by 2;
set role anon;
select 'S5 pay link signed', (public.checkout_invoice(repeat('ab',24)))->>'signed';
select 'S6 I paid works now', public.checkout_mark_sent(repeat('ab',24),'venmo');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
with x as (insert into public.invoice_payments(invoice_id,amount) values('aaaaaaaa-0000-0000-0000-000000000001',100) returning 1) select 'S7 record payment', count(*) from x;
reset role;
select 'S8 receipt made', count(*) from public.payment_receipts where invoice_id='aaaaaaaa-0000-0000-0000-000000000001';
\echo '--- edit any time'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'E1 edit signed invoice', public.cc_edit_document('aaaaaaaa-0000-0000-0000-000000000001','{"line_items":[{"name":"Tee","quantity":12,"unit_price":20}],"discount_type":"Fixed","discount_value":5,"customer_name":"Cust Two"}');
select 'E2 back to Draft, new totals', status, subtotal, discount_amount, total, customer_name from public.business_invoices where id='aaaaaaaa-0000-0000-0000-000000000001';
select 'E3 old signature voided, payment kept', (select count(*) from public.invoice_agreements where invoice_id='aaaaaaaa-0000-0000-0000-000000000001' and status<>'Voided'), (select count(*) from public.invoice_payments where invoice_id='aaaaaaaa-0000-0000-0000-000000000001');
select 'E4 bad field'; select public.cc_edit_document('aaaaaaaa-0000-0000-0000-000000000001','{"total":1}');
select 'E5 bad item'; select public.cc_edit_document('aaaaaaaa-0000-0000-0000-000000000001','{"line_items":[{"name":"","quantity":0,"unit_price":1}]}');
select 'E6 edit unapproved draft keeps Draft', public.cc_edit_document('aaaaaaaa-0000-0000-0000-000000000004','{"shipping":7}')->>'needs_approval';
select 'E6b total 12', total, status from public.business_invoices where id='aaaaaaaa-0000-0000-0000-000000000004';
select 'E7 re-approve after edit', public.cc_approve_document('aaaaaaaa-0000-0000-0000-000000000001','63712','Standard terms for this order, thanks.')->>'ok';
with x as (update public.business_invoices set internal_notes='n' where id='aaaaaaaa-0000-0000-0000-000000000004' returning 1) select 'E8 direct edit of unapproved draft still works', count(*) from x;
reset role;
set role authenticated; select set_config('request.jwt.claim.sub','33333333-3333-3333-3333-333333333333',false);
select 'E9 non-owner edit'; select public.cc_edit_document('aaaaaaaa-0000-0000-0000-000000000004','{"shipping":1}');
reset role;
\echo '--- delete'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'D1 wrong pin', public.cc_delete_document('aaaaaaaa-0000-0000-0000-000000000001','12345')->>'error';
select 'D2 delete paid+signed invoice', public.cc_delete_document('aaaaaaaa-0000-0000-0000-000000000001','63712');
select 'D3 gone', (select count(*) from public.business_invoices where id='aaaaaaaa-0000-0000-0000-000000000001'),(select count(*) from public.invoice_payments where invoice_id='aaaaaaaa-0000-0000-0000-000000000001'),(select count(*) from public.invoice_checkout_links where invoice_id='aaaaaaaa-0000-0000-0000-000000000001');
select 'D4 copy kept', action, jsonb_array_length(detail->'payments'), jsonb_array_length(detail->'agreements') from public.cc_document_log where action='deleted';
select 'D5 delete again ok', public.cc_delete_document('aaaaaaaa-0000-0000-0000-000000000001','63712');
reset role;
\echo '--- lockout'
set role authenticated; select set_config('request.jwt.claim.sub','11111111-1111-1111-1111-111111111111',false);
select 'K1', public.cc_delete_document('aaaaaaaa-0000-0000-0000-000000000004','1') ->>'error' from generate_series(1,5);
select 'K2 right pin while locked', public.cc_delete_document('aaaaaaaa-0000-0000-0000-000000000004','63712')->>'error';
reset role;
select 'K3 still there', count(*) from public.business_invoices where id='aaaaaaaa-0000-0000-0000-000000000004';
set role authenticated; select set_config('request.jwt.claim.sub','22222222-2222-2222-2222-222222222222',false);
select 'X1 customer cannot read log', count(*) from public.cc_document_log;
reset role;
