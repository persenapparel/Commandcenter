-- Storefront project (icxeuhkqxxhdkfdappio). Lets the POS-project alert checker (which holds the
-- email key) read NEW quotes/orders, only with a long token kept in the vault.
-- Replaces the storefront 2-minute job (the POS project now runs it).
-- Rollback: drop function public.owner_alert_feed(text);
create or replace function public.owner_alert_feed(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_token is null or length(p_token) < 32 or not exists (
      select 1 from vault.decrypted_secrets where name = 'owner_alert_storefront_token' and decrypted_secret = p_token) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'quotes', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'email', q.email,
        'contact_phone', q.contact_phone, 'category', q.category, 'quantity', q.quantity,
        'design_summary', q.design_summary, 'details', left(q.details, 1500), 'created_at', q.created_at) order by q.created_at)
      from public.quote_requests q
      where q.created_at > now() - interval '72 hours'
        and not exists (select 1 from public.owner_order_alerts a where a.source = 'quote' and a.source_id = q.id and a.status = 'existing')), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'title', o.title, 'limited_item_title', o.limited_item_title,
        'item_size', o.item_size, 'item_quantity', o.item_quantity, 'item_subtotal', o.item_subtotal,
        'payment_status', o.payment_status, 'fulfillment', o.fulfillment, 'customer_name', o.customer_name,
        'customer_email', o.customer_email, 'customer_phone', o.customer_phone,
        'customer_notes', left(o.customer_notes, 1500), 'created_at', o.created_at) order by o.created_at)
      from public.customer_orders o
      where o.created_at > now() - interval '72 hours'
        and not exists (select 1 from public.owner_order_alerts a where a.source = 'order' and a.source_id = o.id and a.status = 'existing')), '[]'::jsonb));
end $$;
revoke all on function public.owner_alert_feed(text) from public, authenticated;
grant execute on function public.owner_alert_feed(text) to anon, service_role;
