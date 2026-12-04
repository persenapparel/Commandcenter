-- Disposable PostgreSQL fixture only. No hosted data or customer records.
begin;
insert into auth.users(id) values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
insert into public.pos_registers(id,owner_id,label,active) values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','11111111-1111-4111-8111-111111111111','Estimate CI A',true),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','11111111-1111-4111-8111-111111111111','Estimate CI B',true);
insert into public.pos_staff_credentials(auth_user_id,first_name,staff_role,badge_digest,pin_hash)
 values ('11111111-1111-4111-8111-111111111111','Synthetic owner','owner',extensions.digest(repeat('O',32),'sha256'),extensions.crypt('123456',extensions.gen_salt('bf'))),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','Synthetic cashier','cashier',extensions.digest(repeat('C',32),'sha256'),extensions.crypt('234567',extensions.gen_salt('bf')));
do $test$
declare
 owner_id uuid:='11111111-1111-4111-8111-111111111111';
 cashier_id uuid:='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 reg uuid:='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 reg_b uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 req uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
 req2 uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
 staff uuid; login jsonb; shift_id uuid; secret text; a jsonb; n text;
begin
 if has_table_privilege('authenticated','public.pos_estimate_release_state','update') or has_table_privilege('service_role','public.pos_estimate_release_state','update') or has_function_privilege('anon','public.pos_estimate_approve(uuid,text,uuid,uuid,text,text,text,text)','execute') or has_function_privilege('authenticated','public.pos_estimate_mark_confirmed(uuid,uuid,uuid,text,text)','execute') then
  raise exception 'Unsafe estimate privileges';
 end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if not public.pos_staff_set_register_access(reg,cashier_id,true) then raise exception 'Register grant failed'; end if;
 select id into staff from public.pos_staff_credentials where auth_user_id=cashier_id;
 insert into public.pos_estimate_staff_grants values(reg,staff,true);
 perform set_config('request.jwt.claim.sub',cashier_id::text,true);
 login:=public.pos_staff_start_shift(repeat('C',32),'234567',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'Cashier login failed'; end if;
 shift_id:=(login->>'shift_id')::uuid; secret:=login->>'shift_secret';
 a:=public.pos_estimate_approve(shift_id,secret,reg,req,repeat('a',64),repeat('O',32),'123456','Estimate');
 if a->>'approved' is distinct from 'false' or exists(select 1 from public.pos_estimate_owner_approvals) then raise exception 'Disabled database approved an estimate'; end if;
 -- Administrative enablement applies only inside this rolled-back fixture.
 update public.pos_estimate_release_state set enabled=true where singleton;
 begin
  perform public.pos_estimate_approve(shift_id,secret,reg_b,req,repeat('a',64),repeat('O',32),'123456','Estimate');
  raise exception 'Ungrantable register approved';
 exception when insufficient_privilege then null; end;
 a:=public.pos_estimate_approve(shift_id,secret,reg,req,repeat('a',64),repeat('O',32),'wrong!','Estimate');
 if a->>'approved' is distinct from 'false' then raise exception 'Wrong owner PIN approved'; end if;
 a:=public.pos_estimate_approve(shift_id,secret,reg,req,repeat('a',64),repeat('O',32),'123456','Estimate');
 if a->>'approved' is distinct from 'true' then raise exception 'Valid owner approval rejected'; end if;
 a:=public.pos_estimate_approve(shift_id,secret,reg,req,repeat('b',64),repeat('O',32),'123456','Estimate');
 if a->>'approved' is distinct from 'false' then raise exception 'Changed estimate snapshot approved'; end if;
 a:=public.pos_estimate_approve(shift_id,secret,reg,req,repeat('a',64),repeat('O',32),'123456','Invoice');
 if a->>'approved' is distinct from 'false' then raise exception 'Estimate approval reused for invoice'; end if;
 a:=public.pos_estimate_approve(shift_id,secret,reg,req2,repeat('a',64),repeat('O',32),'123456','Estimate');
 if a->>'recovery_required' is distinct from 'true' then raise exception 'Unresolved approval did not block second request'; end if;
 a:=public.pos_estimate_recovery_status(shift_id,secret,reg);
 if a->>'state' is distinct from 'uncertain' then raise exception 'Unconfirmed recovery state incorrect'; end if;
 n:=a->>'invoice_number';
 if public.pos_estimate_acknowledge(shift_id,secret,reg,req,n) is distinct from false then raise exception 'Unconfirmed document acknowledged'; end if;
 if public.pos_estimate_mark_confirmed(staff,reg,req,repeat('b',64),n) is distinct from false then raise exception 'Wrong confirmation hash accepted'; end if;
 if public.pos_estimate_mark_confirmed(staff,reg,req,repeat('a',64),n) is distinct from true then raise exception 'Correct confirmation failed'; end if;
 if public.pos_estimate_acknowledge(shift_id,secret,reg,req,n) is distinct from true then raise exception 'Confirmed recovery could not be acknowledged'; end if;
 if public.pos_estimate_recovery_status(shift_id,secret,reg)->>'state' is distinct from 'clear' then raise exception 'Recovery did not clear'; end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 if not public.pos_staff_set_register_access(reg,cashier_id,false) then raise exception 'Revoke failed'; end if;
 perform set_config('request.jwt.claim.sub',cashier_id::text,true);
 begin
  perform public.pos_estimate_approve(shift_id,secret,reg,req2,repeat('a',64),repeat('O',32),'123456','Estimate');
  raise exception 'Revoked register approved';
 exception when insufficient_privilege then null; end;
 raise notice 'PASS: default denial, register permissions, owner PIN, exact binding, unresolved recovery, confirmation, revocation';
end $test$;
rollback;
