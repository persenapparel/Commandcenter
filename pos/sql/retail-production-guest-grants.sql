-- Legacy display pairing must remain unavailable in production. Secure
-- checkout uses a short-lived capability and service-only guest RPCs.
begin;
revoke execute on function public.pos_customer_cart_preview(uuid),
  public.pos_customer_view(uuid),
  public.pos_set_customer_progress(uuid,uuid,text,boolean),
  public.pos_submit_customer(uuid,uuid,text,text,boolean,integer,text,text,boolean,boolean),
  public.pos_issue_display_pairing(uuid)
from public, anon, authenticated;
commit;
