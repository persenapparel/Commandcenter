-- Legacy display pairing remains unavailable. Secure checkout uses a
-- short-lived capability and service-only guest RPCs.
revoke execute on function public.pos_customer_cart_preview(uuid),
  public.pos_customer_view(uuid),
  public.pos_set_customer_progress(uuid,uuid,text,boolean),
  public.pos_submit_customer(uuid,uuid,text,text,boolean,integer,text,text,boolean,boolean),
  public.pos_submit_customer_v2(uuid,uuid,text,text,text,integer,text,text,boolean,boolean),
  public.pos_issue_display_pairing(uuid)
from public, anon, authenticated;

-- This migration is for a new POS namespace. Supabase default grants must
-- not make newly created cashier or helper RPCs callable anonymously.
do $$
declare target record;
begin
  for target in
    select p.oid::regprocedure::text as signature
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and left(p.proname,4)='pos_'
  loop
    execute format('revoke execute on function %s from public, anon',target.signature);
  end loop;
end $$;
