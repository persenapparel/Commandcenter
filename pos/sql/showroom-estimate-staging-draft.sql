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

-- Fresh owner credentials for every estimate attempt, including owner-created estimates.
-- No approval token is issued. The immutable request binding is an audit record,
-- not a credential. A retry requires both owner factors again.
create table if not exists public.pos_estimate_owner_approvals (
 staff_id uuid not null references public.pos_staff_credentials(id),
 register_id uuid not null references public.pos_registers(id),
 request_id uuid not null,
 shift_id uuid not null references public.pos_staff_shifts(id),
 owner_id uuid not null references auth.users(id),
 owner_staff_id uuid not null references public.pos_staff_credentials(id),
 details_sha256 text not null check(details_sha256 ~ '^[0-9a-f]{64}
 approved_at timestamptz not null default now(),
 confirmed_number text,
 confirmed_at timestamptz,
 acknowledged_at timestamptz,
 check ((confirmed_number is null)=(confirmed_at is null)),
 check (acknowledged_at is null or confirmed_at is not null),
 primary key(staff_id,register_id,request_id)
);
alter table public.pos_estimate_owner_approvals add column if not exists document_kind text not null default 'Estimate' check(document_kind in ('Estimate','Invoice'));
alter table public.pos_estimate_owner_approvals enable row level security;
revoke all on public.pos_estimate_owner_approvals from public,anon,authenticated;
-- One unacknowledged estimate per register, including across browser reloads.
create unique index if not exists pos_estimate_one_unresolved_per_register on public.pos_estimate_owner_approvals(register_id) where acknowledged_at is null;

drop function if exists public.pos_estimate_approve(uuid,text,uuid,uuid,text,text,text);
create or replace function public.pos_estimate_approve(
 p_shift uuid,p_secret text,p_register uuid,p_request uuid,p_details_sha256 text,
 p_owner_badge text,p_owner_pin text,p_document_kind text default 'Estimate'
) returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb; v_staff uuid; v_owner uuid; v_credential uuid;
 v_attempt public.pos_staff_auth_attempts%rowtype;
 v_previous public.pos_estimate_owner_approvals%rowtype;
begin
 a:=public.pos_estimate_authorize(p_shift,p_secret,p_register);
 v_staff:=(a->>'staff_id')::uuid; v_owner:=(a->>'owner_id')::uuid;
 if p_document_kind is null or p_document_kind not in ('Estimate','Invoice') or p_request is null or p_details_sha256 is null or p_details_sha256 !~ '^[0-9a-f]{64}$'
  then return jsonb_build_object('approved',false); end if;
 -- Share the owner's existing authentication throttle across registers and
 -- employees; a failed guess must be committed, not rolled back by RAISE.
 insert into public.pos_staff_auth_attempts(auth_user_id) values(v_owner) on conflict(auth_user_id) do nothing;
 select * into v_attempt from public.pos_staff_auth_attempts where auth_user_id=v_owner for update;
 if v_attempt.blocked_until>now() then return jsonb_build_object('approved',false); end if;
 if v_attempt.window_started<now()-interval '15 minutes' then
  update public.pos_staff_auth_attempts set attempts=0,window_started=now(),blocked_until=null where auth_user_id=v_owner;
 end if;
 if length(coalesce(p_owner_badge,'')) between 8 and 256 and length(coalesce(p_owner_pin,'')) between 6 and 128 then
  select c.id into v_credential from public.pos_staff_credentials c
   where c.auth_user_id=v_owner and c.staff_role='owner' and c.enabled
   and c.badge_digest=extensions.digest(btrim(p_owner_badge),'sha256')
   and extensions.crypt(p_owner_pin,c.pin_hash)=c.pin_hash for update;
 end if;
 if v_credential is null then
  update public.pos_staff_auth_attempts set attempts=attempts+1,
   blocked_until=case when attempts+1>=5 then now()+interval '15 minutes' else null end
   where auth_user_id=v_owner;
  return jsonb_build_object('approved',false);
 end if;
 -- The authorization RPC holds the register row lock. No new request may
 -- displace an approved but unacknowledged request, even in a new shift.
 if exists(select 1 from public.pos_estimate_owner_approvals x where x.register_id=p_register and x.acknowledged_at is null and (x.staff_id<>v_staff or x.request_id<>p_request)) then
  return jsonb_build_object('approved',false,'recovery_required',true);
 end if;
 -- Serialize by the immutable request key. A different snapshot, owner, or
 -- shift cannot repurpose an already approved request, even with a valid PIN.
 insert into public.pos_estimate_owner_approvals(staff_id,register_id,request_id,shift_id,owner_id,owner_staff_id,details_sha256,document_kind)
 values(v_staff,p_register,p_request,p_shift,v_owner,v_credential,p_details_sha256,p_document_kind)
 on conflict(staff_id,register_id,request_id) do nothing;
 select * into v_previous from public.pos_estimate_owner_approvals
  where staff_id=v_staff and register_id=p_register and request_id=p_request for update;
 if v_previous.document_kind is distinct from p_document_kind or v_previous.details_sha256 is distinct from p_details_sha256 or
    v_previous.shift_id is distinct from p_shift or v_previous.owner_id is distinct from v_owner or
    v_previous.owner_staff_id is distinct from v_credential
 then return jsonb_build_object('approved',false); end if;
 -- Do not reset shared failure counter on estimate approval. Otherwise a valid
 -- approval would silently reset unrelated staff authentication throttling.
 return a||jsonb_build_object('approved',true,'request_id',p_request,'details_sha256',p_details_sha256,'document_kind',p_document_kind);
end $$;
revoke all on function public.pos_estimate_approve(uuid,text,uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.pos_estimate_approve(uuid,text,uuid,uuid,text,text,text,text) to authenticated;

-- Recovery data never includes contact details, owner credentials or a shift secret.
-- The deterministic reference is safe to use for an owner Command Center lookup.
create or replace function public.pos_estimate_recovery_status(p_shift uuid,p_secret text,p_register uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb; x public.pos_estimate_owner_approvals%rowtype; n text;
begin
 a:=public.pos_estimate_authorize(p_shift,p_secret,p_register);
 select * into x from public.pos_estimate_owner_approvals where register_id=p_register and acknowledged_at is null for update;
 if not found then return jsonb_build_object('state','clear'); end if;
 if x.staff_id<>(a->>'staff_id')::uuid and a->>'role'<>'owner' then
  return jsonb_build_object('state','owner_required');
 end if;
 n:=(case x.document_kind when 'Invoice' then 'INV-POS-' else 'EST-POS-' end)||upper(substr(encode(extensions.digest('persen-pos-estimate-v1:'||x.staff_id::text||':'||x.register_id::text||':'||x.request_id::text,'sha256'),'hex'),1,48));
 return jsonb_build_object('state',case when x.confirmed_at is null then 'uncertain' else 'confirmed' end,
   'request_id',x.request_id,'invoice_number',n,'same_shift',x.shift_id=p_shift);
end $$;
-- Only the trusted Edge service may mark an estimate confirmed, and only after
-- comparing the persisted Command Center document to its normalized snapshot.
create or replace function public.pos_estimate_mark_confirmed(p_staff uuid,p_register uuid,p_request uuid,p_details_sha256 text,p_number text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n text; k text;
begin
 select document_kind into k from public.pos_estimate_owner_approvals where staff_id=p_staff and register_id=p_register and request_id=p_request and details_sha256=p_details_sha256 for update;
 if not found then return false; end if;
 n:=(case k when 'Invoice' then 'INV-POS-' else 'EST-POS-' end)||upper(substr(encode(extensions.digest('persen-pos-estimate-v1:'||p_staff::text||':'||p_register::text||':'||p_request::text,'sha256'),'hex'),1,48));
 if p_number is distinct from n then return false; end if;
 update public.pos_estimate_owner_approvals set confirmed_number=n,confirmed_at=coalesce(confirmed_at,now())
 where staff_id=p_staff and register_id=p_register and request_id=p_request and details_sha256=p_details_sha256
 and (confirmed_number is null or confirmed_number=n);
 return found;
end $$;
-- Explicit acknowledgement can only clear confirmed documents; an absent
-- Command Center record is not proof that a remote write cannot still commit.
create or replace function public.pos_estimate_acknowledge(p_shift uuid,p_secret text,p_register uuid,p_request uuid,p_number text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a jsonb;
begin
 a:=public.pos_estimate_authorize(p_shift,p_secret,p_register);
 update public.pos_estimate_owner_approvals set acknowledged_at=coalesce(acknowledged_at,now())
 where register_id=p_register and request_id=p_request and confirmed_number=p_number and confirmed_at is not null
 and (staff_id=(a->>'staff_id')::uuid or a->>'role'='owner');
 return found;
end $$;
revoke all on function public.pos_estimate_recovery_status(uuid,text,uuid),public.pos_estimate_acknowledge(uuid,text,uuid,uuid,text),public.pos_estimate_mark_confirmed(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.pos_estimate_recovery_status(uuid,text,uuid),public.pos_estimate_acknowledge(uuid,text,uuid,uuid,text) to authenticated;
grant execute on function public.pos_estimate_mark_confirmed(uuid,uuid,uuid,text,text) to service_role;

-- Service-only delivery ledger. A claimed email with unknown provider outcome
-- is never automatically sent again, including after a browser reload.
create table if not exists public.pos_estimate_email_jobs (
 estimate_number text primary key check(estimate_number ~ '^EST-POS-[A-F0-9]{48}$'),
 owner_id uuid not null references auth.users(id),
 register_id uuid not null references public.pos_registers(id),
 state text not null default 'claimed' check(state in ('claimed','submitted','failed')),
 provider_id text,
 created_at timestamptz not null default now(),
 finished_at timestamptz
);
alter table public.pos_estimate_email_jobs enable row level security;
revoke all on public.pos_estimate_email_jobs from public,anon,authenticated;
grant select,insert,update on public.pos_estimate_email_jobs to service_role;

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
),
 document_kind text not null default 'Estimate' check(document_kind in ('Estimate','Invoice')),
 approved_at timestamptz not null default now(),
 confirmed_number text,
 confirmed_at timestamptz,
 acknowledged_at timestamptz,
 check ((confirmed_number is null)=(confirmed_at is null)),
 check (acknowledged_at is null or confirmed_at is not null),
 primary key(staff_id,register_id,request_id)
);
alter table public.pos_estimate_owner_approvals enable row level security;
revoke all on public.pos_estimate_owner_approvals from public,anon,authenticated;
-- One unacknowledged estimate per register, including across browser reloads.
create unique index if not exists pos_estimate_one_unresolved_per_register on public.pos_estimate_owner_approvals(register_id) where acknowledged_at is null;

create or replace function public.pos_estimate_approve(
 p_shift uuid,p_secret text,p_register uuid,p_request uuid,p_details_sha256 text,
 p_owner_badge text,p_owner_pin text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb; v_staff uuid; v_owner uuid; v_credential uuid;
 v_attempt public.pos_staff_auth_attempts%rowtype;
 v_previous public.pos_estimate_owner_approvals%rowtype;
begin
 a:=public.pos_estimate_authorize(p_shift,p_secret,p_register);
 v_staff:=(a->>'staff_id')::uuid; v_owner:=(a->>'owner_id')::uuid;
 if p_request is null or p_details_sha256 is null or p_details_sha256 !~ '^[0-9a-f]{64}$'
  then return jsonb_build_object('approved',false); end if;
 -- Share the owner's existing authentication throttle across registers and
 -- employees; a failed guess must be committed, not rolled back by RAISE.
 insert into public.pos_staff_auth_attempts(auth_user_id) values(v_owner) on conflict(auth_user_id) do nothing;
 select * into v_attempt from public.pos_staff_auth_attempts where auth_user_id=v_owner for update;
 if v_attempt.blocked_until>now() then return jsonb_build_object('approved',false); end if;
 if v_attempt.window_started<now()-interval '15 minutes' then
  update public.pos_staff_auth_attempts set attempts=0,window_started=now(),blocked_until=null where auth_user_id=v_owner;
 end if;
 if length(coalesce(p_owner_badge,'')) between 8 and 256 and length(coalesce(p_owner_pin,'')) between 6 and 128 then
  select c.id into v_credential from public.pos_staff_credentials c
   where c.auth_user_id=v_owner and c.staff_role='owner' and c.enabled
   and c.badge_digest=extensions.digest(btrim(p_owner_badge),'sha256')
   and extensions.crypt(p_owner_pin,c.pin_hash)=c.pin_hash for update;
 end if;
 if v_credential is null then
  update public.pos_staff_auth_attempts set attempts=attempts+1,
   blocked_until=case when attempts+1>=5 then now()+interval '15 minutes' else null end
   where auth_user_id=v_owner;
  return jsonb_build_object('approved',false);
 end if;
 -- The authorization RPC holds the register row lock. No new request may
 -- displace an approved but unacknowledged request, even in a new shift.
 if exists(select 1 from public.pos_estimate_owner_approvals x where x.register_id=p_register and x.acknowledged_at is null and (x.staff_id<>v_staff or x.request_id<>p_request)) then
  return jsonb_build_object('approved',false,'recovery_required',true);
 end if;
 -- Serialize by the immutable request key. A different snapshot, owner, or
 -- shift cannot repurpose an already approved request, even with a valid PIN.
 insert into public.pos_estimate_owner_approvals(staff_id,register_id,request_id,shift_id,owner_id,owner_staff_id,details_sha256)
 values(v_staff,p_register,p_request,p_shift,v_owner,v_credential,p_details_sha256)
 on conflict(staff_id,register_id,request_id) do nothing;
 select * into v_previous from public.pos_estimate_owner_approvals
  where staff_id=v_staff and register_id=p_register and request_id=p_request for update;
 if v_previous.details_sha256 is distinct from p_details_sha256 or
    v_previous.shift_id is distinct from p_shift or v_previous.owner_id is distinct from v_owner or
    v_previous.owner_staff_id is distinct from v_credential
 then return jsonb_build_object('approved',false); end if;
 -- Do not reset shared failure counter on estimate approval. Otherwise a valid
 -- approval would silently reset unrelated staff authentication throttling.
 return a||jsonb_build_object('approved',true,'request_id',p_request,'details_sha256',p_details_sha256);
end $$;
revoke all on function public.pos_estimate_approve(uuid,text,uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.pos_estimate_approve(uuid,text,uuid,uuid,text,text,text,text) to authenticated;

-- Recovery data never includes contact details, owner credentials or a shift secret.
-- The deterministic reference is safe to use for an owner Command Center lookup.
create or replace function public.pos_estimate_recovery_status(p_shift uuid,p_secret text,p_register uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a jsonb; x public.pos_estimate_owner_approvals%rowtype; n text;
begin
 a:=public.pos_estimate_authorize(p_shift,p_secret,p_register);
 select * into x from public.pos_estimate_owner_approvals where register_id=p_register and acknowledged_at is null for update;
 if not found then return jsonb_build_object('state','clear'); end if;
 if x.staff_id<>(a->>'staff_id')::uuid and a->>'role'<>'owner' then
  return jsonb_build_object('state','owner_required');
 end if;
 n:='EST-POS-'||upper(substr(encode(extensions.digest('persen-pos-estimate-v1:'||x.staff_id::text||':'||x.register_id::text||':'||x.request_id::text,'sha256'),'hex'),1,48));
 return jsonb_build_object('state',case when x.confirmed_at is null then 'uncertain' else 'confirmed' end,
   'request_id',x.request_id,'invoice_number',n,'same_shift',x.shift_id=p_shift);
end $$;
-- Only the trusted Edge service may mark an estimate confirmed, and only after
-- comparing the persisted Command Center document to its normalized snapshot.
create or replace function public.pos_estimate_mark_confirmed(p_staff uuid,p_register uuid,p_request uuid,p_details_sha256 text,p_number text)
returns boolean language plpgsql security definer set search_path='' as $$
declare n text;
begin
 n:='EST-POS-'||upper(substr(encode(extensions.digest('persen-pos-estimate-v1:'||p_staff::text||':'||p_register::text||':'||p_request::text,'sha256'),'hex'),1,48));
 if p_number is distinct from n then return false; end if;
 update public.pos_estimate_owner_approvals set confirmed_number=n,confirmed_at=coalesce(confirmed_at,now())
 where staff_id=p_staff and register_id=p_register and request_id=p_request and details_sha256=p_details_sha256
 and (confirmed_number is null or confirmed_number=n);
 return found;
end $$;
-- Explicit acknowledgement can only clear confirmed documents; an absent
-- Command Center record is not proof that a remote write cannot still commit.
create or replace function public.pos_estimate_acknowledge(p_shift uuid,p_secret text,p_register uuid,p_request uuid,p_number text)
returns boolean language plpgsql security definer set search_path='' as $$
declare a jsonb;
begin
 a:=public.pos_estimate_authorize(p_shift,p_secret,p_register);
 update public.pos_estimate_owner_approvals set acknowledged_at=coalesce(acknowledged_at,now())
 where register_id=p_register and request_id=p_request and confirmed_number=p_number and confirmed_at is not null
 and (staff_id=(a->>'staff_id')::uuid or a->>'role'='owner');
 return found;
end $$;
revoke all on function public.pos_estimate_recovery_status(uuid,text,uuid),public.pos_estimate_acknowledge(uuid,text,uuid,uuid,text),public.pos_estimate_mark_confirmed(uuid,uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.pos_estimate_recovery_status(uuid,text,uuid),public.pos_estimate_acknowledge(uuid,text,uuid,uuid,text) to authenticated;
grant execute on function public.pos_estimate_mark_confirmed(uuid,uuid,uuid,text,text) to service_role;

-- Service-only delivery ledger. A claimed email with unknown provider outcome
-- is never automatically sent again, including after a browser reload.
create table if not exists public.pos_estimate_email_jobs (
 estimate_number text primary key check(estimate_number ~ '^EST-POS-[A-F0-9]{48}$'),
 owner_id uuid not null references auth.users(id),
 register_id uuid not null references public.pos_registers(id),
 state text not null default 'claimed' check(state in ('claimed','submitted','failed')),
 provider_id text,
 created_at timestamptz not null default now(),
 finished_at timestamptz
);
alter table public.pos_estimate_email_jobs enable row level security;
revoke all on public.pos_estimate_email_jobs from public,anon,authenticated;
grant select,insert,update on public.pos_estimate_email_jobs to service_role;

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
