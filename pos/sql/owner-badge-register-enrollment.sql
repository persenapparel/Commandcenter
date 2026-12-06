-- Roster management for the live POS on its original Supabase project.
-- Slot 1 remains Colleen's existing cashier identity. Use the free slot for
-- the next cashier. The owner authenticates in the existing register UI.
-- Adding these RPCs leaves credentials, shifts and all checkout functions intact.
CREATE OR REPLACE FUNCTION public.pos_owner_enroll_badge(p_slot integer, p_first_name text, p_badge text, p_pin text, p_owner_badge text, p_owner_pin text, p_register_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_uid uuid:=auth.uid();
 v_attempt public.pos_staff_auth_attempts%rowtype;
 v_owner public.pos_staff_credentials%rowtype;
 v_staff uuid;v_count integer;
 v_first text:=btrim(coalesce(p_first_name,''));
 v_badge text:=btrim(coalesce(p_badge,''));
 v_pin text:=coalesce(p_pin,'');
 v_owner_badge text:=btrim(coalesce(p_owner_badge,''));
 v_owner_pin text:=coalesce(p_owner_pin,'');
begin
 if v_uid is null or not public.is_persen_admin() then
  raise exception 'Owner authorization required';
 end if;
 if p_register_id is null or p_slot is null or p_slot not in (1,2) or length(v_first) not between 1 and 80
   or v_badge !~ '^[0-9]{8}$'
   or length(v_pin) not between 6 and 128
   or length(v_owner_badge) not between 8 and 256
   or length(v_owner_pin) not between 6 and 128 then
  raise exception 'Missing first name, valid badge, PIN or owner approval';
 end if;
 -- Owner authentication, with the same throttling used for their login.
 insert into public.pos_staff_auth_attempts(auth_user_id)
 values(v_uid) on conflict(auth_user_id) do nothing;
 select * into v_attempt from public.pos_staff_auth_attempts
 where auth_user_id=v_uid for update;
 if v_attempt.blocked_until>now() then
  return jsonb_build_object('saved',false,'reason','locked');
 end if;
 if v_attempt.window_started<now()-interval '15 minutes' then
  update public.pos_staff_auth_attempts
  set attempts=0,window_started=now(),blocked_until=null
  where auth_user_id=v_uid;
 end if;
 select * into v_owner from public.pos_staff_credentials
 where auth_user_id=v_uid and staff_role='owner' and enabled=true
   and badge_digest=extensions.digest(v_owner_badge,'sha256')
   and extensions.crypt(v_owner_pin,pin_hash)=pin_hash
 for update;
 if not found then
  update public.pos_staff_auth_attempts
  set attempts=least(attempts+1,5),
    blocked_until=case when attempts+1>=5 then now()+interval '15 minutes' else null end
  where auth_user_id=v_uid;
  return jsonb_build_object('saved',false,'reason','owner_auth');
 end if;
 if exists(select 1 from public.pos_owner_badge_slots
       where owner_id=v_uid and slot=p_slot)
    or exists(select 1 from public.pos_pending_employee_badges
       where owner_id=v_uid and slot=p_slot) then
  return jsonb_build_object('saved',false,'reason','slot_taken');
 end if;
 if exists(select 1 from public.pos_staff_credentials
      where badge_digest=extensions.digest(v_badge,'sha256'))
    or exists(select 1 from public.pos_pending_employee_badges
      where badge_digest=extensions.digest(v_badge,'sha256')) then
  return jsonb_build_object('saved',false,'reason','badge_taken');
 end if;
 perform 1 from public.pos_registers
 where owner_id=v_uid and active=true and id=p_register_id for update;
 if not found then raise exception 'No active register'; end if;
 insert into public.pos_staff_credentials
   (auth_user_id,first_name,staff_role,badge_digest,pin_hash,enabled,credential_version)
 values (v_uid,v_first,'cashier',
   extensions.digest(v_badge,'sha256'),
   extensions.crypt(v_pin,extensions.gen_salt('bf',12)),true,1)
 returning id into v_staff;
 insert into public.pos_staff_register_grants
   (register_id,staff_id,owner_id,granted_by,active)
 select id,v_staff,v_uid,v_uid,true from public.pos_registers
 where owner_id=v_uid and active=true and id=p_register_id;
 insert into public.pos_owner_badge_slots(owner_id,slot,staff_id)
 values(v_uid,p_slot,v_staff);
 update public.pos_staff_auth_attempts
 set attempts=0,window_started=now(),blocked_until=null
 where auth_user_id=v_uid;
 return jsonb_build_object('saved',true,'activated',true,
    'slot',p_slot,'firstName',v_first,'requiresEmployeeEmail',false,
    'mode','supervised-owner-paired-kiosk');
exception when unique_violation then
 return jsonb_build_object('saved',false,'reason','enrollment_conflict');
end;
$function$;

REVOKE ALL ON FUNCTION public.pos_owner_enroll_badge(integer,text,text,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pos_owner_enroll_badge(integer,text,text,text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pos_owner_enroll_badge(integer,text,text,text,text,text,uuid) TO authenticated;

-- Staging-only source. Apply only after independent security review, alongside
-- the reviewed register-scoped enrollment and credential-scoped grant RPCs.
-- Provides an authenticated owner with the unambiguous credential UUID and
-- current permission for ONE owned active register, never badge or PIN hashes.
-- The six-argument owner enroll RPC must be revoked before cashier enrollment.
create or replace function public.pos_owner_badge_slot_status(
 p_slot integer,p_register uuid
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
 v_owner uuid:=auth.uid();
 v_staff public.pos_staff_credentials%rowtype;
 v_allowed boolean:=false;
begin
 if v_owner is null or not public.is_persen_admin() or p_slot is null or p_slot not in (1,2)
   or p_register is null then
  raise exception 'Owner authorization required';
 end if;
 if not exists (select 1 from public.pos_registers r
                where r.id=p_register and r.owner_id=v_owner and r.active=true)
 then
  raise exception 'Authorized active register required';
 end if;
 select c.* into v_staff
 from public.pos_owner_badge_slots s
 join public.pos_staff_credentials c on c.id=s.staff_id
 where s.owner_id=v_owner and s.slot=p_slot
   and c.auth_user_id=v_owner and c.staff_role='cashier';
 if found then
  select coalesce(g.active,false) into v_allowed
  from public.pos_staff_register_grants g
  where g.register_id=p_register and g.staff_id=v_staff.id
    and g.owner_id=v_owner;
  if not found then v_allowed:=false; end if;
 end if;
 return jsonb_build_object(
   'slot',p_slot,
   'reserved',v_staff.id is not null or exists (select 1 from public.pos_pending_employee_badges p where p.owner_id=v_owner and p.slot=p_slot),
   'activated',coalesce(v_staff.enabled,false),
   'firstName',v_staff.first_name,
   'staffId',v_staff.id,
   'registerAllowed',v_allowed,
   'requiresEmployeeEmail',false
 );
end;
$$;
revoke all on function public.pos_owner_badge_slot_status(integer,uuid)
 from public,anon,authenticated;
grant execute on function public.pos_owner_badge_slot_status(integer,uuid)
 to authenticated;

create or replace function public.pos_owner_set_badge_register_access(
 p_register uuid, p_staff_id uuid, p_allowed boolean
) returns boolean
language plpgsql security definer set search_path=''
as $$
declare
 v_owner uuid := auth.uid();
 v_reg public.pos_registers%rowtype;
 v_staff public.pos_staff_credentials%rowtype;
begin
 if v_owner is null or not public.is_persen_admin() or p_allowed is null
    or p_staff_id is null or p_register is null then
  raise exception 'Unauthorized';
 end if;
 select * into v_reg from public.pos_registers
 where id=p_register and owner_id=v_owner and active=true for update;
 if not found then raise exception 'Register unavailable'; end if;
 select * into v_staff from public.pos_staff_credentials
 where id=p_staff_id and auth_user_id=v_owner
   and staff_role='cashier' and enabled=true for update;
 if not found then raise exception 'Employee unavailable'; end if;
 insert into public.pos_staff_register_grants(
  register_id,staff_id,owner_id,granted_by,active
 ) values(v_reg.id,v_staff.id,v_owner,v_owner,p_allowed)
 on conflict(register_id,staff_id) do update
 set active=excluded.active,granted_by=excluded.granted_by;
 if not p_allowed then
  -- Revoke before closing handoffs; a resumed shift must not remain valid.
  update public.pos_staff_shifts s
  set revoked_at=now()
  where s.staff_id=v_staff.id and s.revoked_at is null;
  update public.pos_checkout_handoffs h
  set phase='closed',capability_digest=null,capability_expires_at=null,
      closed_at=now(),updated_at=now()
  where h.register_id=v_reg.id and h.phase<>'closed'
    and h.shift_id in (select s.id from public.pos_staff_shifts s
                       where s.staff_id=v_staff.id);
 end if;
 return true;
end;
$$;
revoke all on function public.pos_owner_set_badge_register_access(uuid,uuid,boolean)
 from public,anon,authenticated;
grant execute on function public.pos_owner_set_badge_register_access(uuid,uuid,boolean)
 to authenticated;

revoke all on function public.pos_staff_set_register_access(uuid,uuid,boolean) from public,anon,authenticated;
notify pgrst, 'reload schema';
