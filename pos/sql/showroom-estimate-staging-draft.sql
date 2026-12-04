-- DRAFT / STAGING POS PROJECT ONLY. Do not apply during this sprint.
-- Estimate permission is separate from sales permission. Owner default; cashiers
-- require an explicit grant issued by an authorized administrator.
begin;
create table if not exists public.pos_estimate_staff_grants (
 register_id uuid not null references public.pos_registers(id),
 staff_id uuid not null references public.pos_staff_credentials(id),
 active boolean not null default false,
 primary key(register_id,staff_id)
);
alter table public.pos_estimate_staff_grants enable row level security;
revoke all on public.pos_estimate_staff_grants from public,anon,authenticated;

create or replace function public.pos_estimate_authorize(p_shift uuid,p_secret text,p_register uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_staff uuid; v_owner uuid; v_role text;
begin
 if auth.uid() is null or p_shift is null or p_register is null or
    p_secret is null or p_secret !~ '^[0-9a-fA-F]{64}$' then
  raise exception 'Estimate access denied' using errcode='42501';
 end if;
 select c.id,r.owner_id,c.staff_role into v_staff,v_owner,v_role
 from public.pos_staff_shifts s
 join public.pos_staff_credentials c on c.id=s.staff_id
 join public.pos_registers r on r.id=p_register and r.active
 where s.id=p_shift and s.auth_user_id=auth.uid()
   and c.auth_user_id=auth.uid() and c.enabled
   and s.revoked_at is null and s.expires_at>now()
   and c.credential_version=s.credential_version
   and s.secret_digest=extensions.digest(p_secret,'sha256')
   and (
    (c.staff_role='owner' and r.owner_id=auth.uid() and public.is_persen_admin())
    or (c.staff_role='cashier' and exists (
      select 1 from public.pos_staff_register_grants g
      join public.pos_estimate_staff_grants e on e.register_id=g.register_id and e.staff_id=g.staff_id and e.active
      where g.register_id=r.id and g.owner_id=r.owner_id and g.staff_id=c.id and g.active
    ))
   ) for update of s,c,r;
 if not found then raise exception 'Estimate access denied' using errcode='42501'; end if;
 return jsonb_build_object('staff_id',v_staff,'owner_id',v_owner,'role',v_role,'register_id',p_register);
end $$;
revoke all on function public.pos_estimate_authorize(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.pos_estimate_authorize(uuid,text,uuid) to authenticated;

-- No sale foreign key, no POS receipt or cash drawer trigger. Only the trusted
-- bridge can insert a server-verified estimate snapshot.
create table if not exists public.pos_estimate_print_jobs (
 id uuid primary key default gen_random_uuid(),
 estimate_number text not null unique check(length(estimate_number) between 1 and 70),
 owner_id uuid not null references auth.users(id),
 register_id uuid not null references public.pos_registers(id),
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 state text not null default 'queued' check(state in ('queued','claimed','submitted','failed')),
 created_at timestamptz not null default now(),
 claimed_at timestamptz,
 finished_at timestamptz
);
alter table public.pos_estimate_print_jobs enable row level security;
revoke all on public.pos_estimate_print_jobs from public,anon,authenticated;
grant select,insert on public.pos_estimate_print_jobs to service_role;
-- Claims are owner-account and active-register scoped. No automatic retries
-- once claimed: a crash after physical printing must not cause duplicate paper.
create or replace function public.pos_claim_estimate_print_job()
returns jsonb language plpgsql security definer set search_path='' as $$
declare j public.pos_estimate_print_jobs%rowtype;
begin
 if auth.uid() is null or not public.is_persen_admin() then
  raise exception 'Print access denied' using errcode='42501';
 end if;
 select q.* into j from public.pos_estimate_print_jobs q
 join public.pos_registers r on r.id=q.register_id and r.owner_id=q.owner_id and r.active
 where q.owner_id=auth.uid() and q.state='queued' and q.created_at>now()-interval '24 hours'
 order by q.created_at limit 1 for update of q skip locked;
 if not found then return null; end if;
 update public.pos_estimate_print_jobs set state='claimed',claimed_at=now() where id=j.id;
 return jsonb_build_object('id',j.id,'payload',j.payload);
end $$;
create or replace function public.pos_finish_estimate_print_job(p_job uuid,p_submitted boolean)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_persen_admin() or p_submitted is null then
  raise exception 'Print access denied' using errcode='42501';
 end if;
 update public.pos_estimate_print_jobs set state=case when p_submitted then 'submitted' else 'failed' end,finished_at=now()
 where id=p_job and owner_id=auth.uid() and state='claimed';
 return found;
end $$;
revoke all on function public.pos_claim_estimate_print_job() from public,anon,authenticated;
revoke all on function public.pos_finish_estimate_print_job(uuid,boolean) from public,anon,authenticated;
grant execute on function public.pos_claim_estimate_print_job(),public.pos_finish_estimate_print_job(uuid,boolean) to authenticated;
commit;
