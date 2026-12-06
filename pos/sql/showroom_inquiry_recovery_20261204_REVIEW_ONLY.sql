-- REVIEW ONLY: apply after showroom_preorder_backend_20261204_REVIEW_ONLY.sql.
-- Durable inquiry recovery, NOT a paid checkout or general register lock.
-- No live/hosted execution. All customer data remains in the existing inquiry.
begin;
create table pos_internal.showroom_inquiry_recovery(
 register_id uuid not null references public.pos_registers(id),
 request_id uuid not null,
 owner_id uuid not null references auth.users(id),
 staff_id uuid not null references public.pos_staff_credentials(id),
 event_id uuid references public.pos_events(id),
 state text not null default 'prepared' check(state in ('prepared','saved','acknowledged','cancelled')),
 inquiry_id uuid unique references pos_internal.showroom_preorder_inquiries(id),
 created_at timestamptz not null default now(),
 resolved_at timestamptz,
 primary key(register_id,request_id),
 check((state='prepared' and inquiry_id is null and resolved_at is null)
 or (state='saved' and inquiry_id is not null and resolved_at is null)
 or (state='acknowledged' and inquiry_id is not null and resolved_at is not null)
 or (state='cancelled' and inquiry_id is null and resolved_at is not null))
);
create unique index showroom_one_unresolved_inquiry_per_register
 on pos_internal.showroom_inquiry_recovery(register_id) where state in ('prepared','saved');
alter table pos_internal.showroom_inquiry_recovery enable row level security;
revoke all on pos_internal.showroom_inquiry_recovery from public,anon,authenticated,service_role;

-- Only the new wrapper can invoke the old inquiry mutation. Existing SQL
-- tests apply the first draft in isolation; after this draft clients cannot
-- bypass the intent/recovery protocol via the old RPC.
revoke execute on function public.pos_showroom_submit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid)
 from public,anon,authenticated,service_role;

-- Prepare a durable opaque request before attempting the inquiry mutation.
-- The staff guard locks the register for transaction serialization.
create function public.pos_showroom_prepare_inquiry(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_request_id uuid,p_event uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_row pos_internal.showroom_inquiry_recovery%rowtype;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,p_event) s;
 if p_request_id is null then raise exception 'Inquiry request required'; end if;
 select * into v_row from pos_internal.showroom_inquiry_recovery
 where register_id=p_register and request_id=p_request_id for update;
 if found then
  if v_row.owner_id is distinct from v_owner or v_row.staff_id is distinct from v_staff
   or v_row.event_id is distinct from p_event then raise exception 'Inquiry recovery scope mismatch'; end if;
  if v_row.state not in ('prepared','saved') then raise exception 'Inquiry request already resolved'; end if;
 else
  if exists(select 1 from pos_internal.showroom_inquiry_recovery
    where register_id=p_register and state in ('prepared','saved'))
   then raise exception 'Unresolved inquiry requires recovery'; end if;
  insert into pos_internal.showroom_inquiry_recovery(register_id,request_id,owner_id,staff_id,event_id)
  values(p_register,p_request_id,v_owner,v_staff,p_event) returning * into v_row;
 end if;
 return jsonb_build_object('request_id',v_row.request_id,'state',v_row.state,'paid',false,'reserved',false);
end $$;
revoke all on function public.pos_showroom_prepare_inquiry(uuid,text,uuid,uuid,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_prepare_inquiry(uuid,text,uuid,uuid,uuid) to authenticated;

-- Exact intent and original staff required, even after a fresh badge shift.
-- Inquiry save and transition to saved commit in ONE database transaction.
create function public.pos_showroom_commit_inquiry(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_request_id uuid,
 p_items jsonb,p_fulfillment text,p_name text,p_email text,p_phone text,p_event uuid default null
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_row pos_internal.showroom_inquiry_recovery%rowtype; v_result jsonb; v_id uuid;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,p_event) s;
 select * into v_row from pos_internal.showroom_inquiry_recovery
 where register_id=p_register and request_id=p_request_id for update;
 if not found or v_row.owner_id is distinct from v_owner or v_row.staff_id is distinct from v_staff
 or v_row.event_id is distinct from p_event or v_row.state not in ('prepared','saved')
 then raise exception 'Active inquiry intent required'; end if;
 v_result:=public.pos_showroom_submit_inquiry(p_shift_id,p_shift_secret,p_register,p_request_id,
 p_items,p_fulfillment,p_name,p_email,p_phone,p_event);
 v_id:=(v_result->>'inquiry_id')::uuid;
 if v_id is null or (v_row.inquiry_id is not null and v_row.inquiry_id is distinct from v_id)
 then raise exception 'Inquiry recovery mismatch'; end if;
 update pos_internal.showroom_inquiry_recovery set state='saved',inquiry_id=v_id
 where register_id=p_register and request_id=p_request_id;
 return v_result||jsonb_build_object('request_id',p_request_id,'recovery_state','saved');
end $$;
revoke all on function public.pos_showroom_commit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_commit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid) to authenticated;

-- Query after reload or lost response: only opaque IDs/state and no PII.
-- Another cashier learns that recovery is required, not its request identity.
-- Closed events do not block recovery; current register grant still required.
create function public.pos_showroom_inquiry_recovery_status(
 p_shift_id uuid,p_shift_secret text,p_register uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_row pos_internal.showroom_inquiry_recovery%rowtype; v_is_owner boolean;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,null) s;
 select * into v_row from pos_internal.showroom_inquiry_recovery
 where register_id=p_register and state in ('prepared','saved') for update;
 if not found then return jsonb_build_object('blocked',false); end if;
 v_is_owner:=auth.uid()=v_owner and coalesce(public.is_persen_admin(),false)
 and exists(select 1 from public.pos_staff_credentials c where c.id=v_staff and c.staff_role='owner');
 if v_row.owner_id is distinct from v_owner or (v_row.staff_id is distinct from v_staff and not v_is_owner)
 then return jsonb_build_object('blocked',true,'state','owner_recovery_required'); end if;
 return jsonb_build_object('blocked',true,'state',v_row.state,'request_id',v_row.request_id,
 'inquiry_id',v_row.inquiry_id,'paid',false,'reserved',false,'can_cancel',v_is_owner and v_row.state='prepared');
end $$;
revoke all on function public.pos_showroom_inquiry_recovery_status(uuid,text,uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_inquiry_recovery_status(uuid,text,uuid) to authenticated;

-- Saved records are acknowledged, never deleted; only owner may abandon
-- a prepared (not saved) intent. Tombstones reject delayed network writes.
create function public.pos_showroom_resolve_inquiry(
 p_shift_id uuid,p_shift_secret text,p_register uuid,p_request_id uuid,p_action text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_row pos_internal.showroom_inquiry_recovery%rowtype; v_is_owner boolean; v_target text;
begin
 select s.staff_id,s.owner_id into strict v_staff,v_owner
 from pos_internal.showroom_staff_scope(p_shift_id,p_shift_secret,p_register,null) s;
 if p_action is null or p_action not in ('acknowledge','cancel') then raise exception 'Invalid recovery action'; end if;
 select * into v_row from pos_internal.showroom_inquiry_recovery
 where register_id=p_register and request_id=p_request_id for update;
 v_is_owner:=auth.uid()=v_owner and coalesce(public.is_persen_admin(),false)
 and exists(select 1 from public.pos_staff_credentials c where c.id=v_staff and c.staff_role='owner');
 if v_row.request_id is null or v_row.owner_id is distinct from v_owner
 or (v_row.staff_id is distinct from v_staff and not v_is_owner)
 then raise exception 'Inquiry recovery unavailable'; end if;
 if p_action='cancel' and not v_is_owner then raise exception 'Owner authorization required'; end if;
 v_target:=case when p_action='acknowledge' then 'acknowledged' else 'cancelled' end;
 if v_row.state=v_target then
  return jsonb_build_object('request_id',p_request_id,'state',v_target,'paid',false,'reserved',false);
 end if;
 if (p_action='acknowledge' and v_row.state<>'saved') or (p_action='cancel' and v_row.state<>'prepared')
 then raise exception 'Inquiry recovery action not allowed'; end if;
 update pos_internal.showroom_inquiry_recovery set state=v_target,resolved_at=clock_timestamp()
 where register_id=p_register and request_id=p_request_id;
 return jsonb_build_object('request_id',p_request_id,'state',v_target,'paid',false,'reserved',false);
end $$;
revoke all on function public.pos_showroom_resolve_inquiry(uuid,text,uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.pos_showroom_resolve_inquiry(uuid,text,uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
