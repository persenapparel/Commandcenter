-- Production retail uses cash until external payment reconciliation is verified.
-- Existing checkout capabilities and row locks are retained. Legacy signature fields are ignored.
begin;
CREATE OR REPLACE FUNCTION public.pos_handoff_guest_submit(p_checkout uuid, p_capability text, p_answers jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_handoff public.pos_checkout_handoffs%rowtype;
 v_checkout public.pos_checkouts%rowtype;
 v_phone text; v_email text;
 v_marketing boolean;
begin
 if p_capability is null or p_capability !~ '^[0-9a-f]{64}$'
    or jsonb_typeof(p_answers) is distinct from 'object' then
   raise exception 'Checkout unavailable';
 end if;
 select * into v_handoff from public.pos_checkout_handoffs
 where checkout_id=p_checkout and phase='guest'
   and capability_expires_at>now()
   and capability_digest=extensions.digest(p_capability,'sha256')
 for update;
 if not found then raise exception 'Checkout unavailable'; end if;
 select * into v_checkout from public.pos_checkouts
 where id=p_checkout and status='awaiting_customer'
   and created_at>now()-interval '30 minutes'
 for update;
 if not found then raise exception 'Checkout unavailable'; end if;
 v_phone:=btrim(coalesce(p_answers->>'phone',''));
 v_email:=btrim(coalesce(p_answers->>'email',''));
 if jsonb_typeof(p_answers->'marketingConsent') not in ('boolean','null')
    and p_answers ? 'marketingConsent' then
  raise exception 'Invalid customer answer';
 end if;
 if p_answers ? 'paymentPreference' and
    p_answers->>'paymentPreference' is distinct from 'cash' then
  raise exception 'Only cash is available for retail checkout';
 end if;
 v_marketing:=coalesce((p_answers->>'marketingConsent')::boolean,false);
 if length(v_phone)>24 or (length(v_phone)>0 and
    length(regexp_replace(v_phone,'[^0-9]','','g')) not between 10 and 15)
   or length(v_email)>250
   or (v_email<>'' and v_email !~ '^[^ @]+@[^ @]+[.][^ @]+$') then
  raise exception 'Invalid customer answer';
 end if;
 update public.pos_checkouts
 set phone=nullif(v_phone,''),email=nullif(v_email,''),payment_preference='cash',
     marketing_opt_in=v_marketing,
     consent_updated_at=case when v_marketing then now() else null end,
     customer_step='review',progress_updated_at=now(),
     status='contact_received',updated_at=now()
 where id=p_checkout;
 update public.pos_checkout_handoffs
 set phase='customer_complete',capability_digest=null,capability_expires_at=null,
     updated_at=now()
 where checkout_id=p_checkout;
 return jsonb_build_object('accepted',true);
end $function$;
revoke execute on function public.pos_handoff_guest_submit(uuid,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.pos_handoff_guest_submit(uuid,text,jsonb) to service_role;
commit;
