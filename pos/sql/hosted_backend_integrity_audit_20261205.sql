-- Read-only aggregate checks; run on the identified POS project, not core production.
-- Zero failures is necessary but not sufficient for a live release.
select 'duplicate_sale_checkout' as check_name,count(*)::bigint as failures from (select checkout_id from public.pos_sales where checkout_id is not null group by checkout_id having count(*)>1) d
union all select 'duplicate_receipt_channel',count(*) from (select sale_id,channel from public.pos_receipt_delivery_jobs group by sale_id,channel having count(*)>1) d
union all select 'orphan_receipt',count(*) from public.pos_receipt_delivery_jobs j left join public.pos_sales s on s.id=j.sale_id where s.id is null
union all select 'external_approval_mismatch',count(*) from public.pos_external_payment_approvals a left join public.pos_sales s on s.id=a.sale_id where s.id is null or s.checkout_id is distinct from a.checkout_id or s.total_cents is distinct from a.total_cents or s.owner_id is distinct from a.owner_id or s.payment_method is distinct from a.method
union all select 'negative_sale_total',count(*) from public.pos_sales where total_cents<0
union all select 'duplicate_holiday_request',count(*) from (select request_id from holiday_shop.orders where request_id is not null group by request_id having count(*)>1) d;
