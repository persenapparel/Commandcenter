-- Disposable PostgreSQL only, after inquiry recovery draft. Fake credentials.
begin;
insert into auth.users(id) values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd'),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
insert into public.pos_registers(id,owner_id,label) values
 ('abababab-abab-4aba-8aba-abababababab','11111111-1111-4111-8111-111111111111','Recovery CI');
insert into public.pos_staff_credentials(auth_user_id,first_name,staff_role,badge_digest,pin_hash)
 values
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','First CI','cashier',extensions.digest(repeat('Z',32),'sha256'),extensions.crypt('867530',extensions.gen_salt('bf'))),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','Second CI','cashier',extensions.digest(repeat('Y',32),'sha256'),extensions.crypt('867531',extensions.gen_salt('bf')));
do $test$
declare
 u uuid:='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 other_staff uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 owner uuid:='11111111-1111-4111-8111-111111111111';
 reg uuid:='abababab-abab-4aba-8aba-abababababab';
 req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid();
 shift uuid; secret text; other_shift uuid; other_secret text; owner_shift uuid; owner_secret text;
 login jsonb; result jsonb; inquiry uuid;
 items jsonb:='[{"family":"hoodie","color":"Red","size":"M","qty":2}]';
begin
 perform set_config('request.jwt.claim.sub',owner::text,true);
 if public.pos_staff_set_register_access(reg,u,true) is distinct from true
 or public.pos_staff_set_register_access(reg,other_staff,true) is distinct from true then raise exception 'fixture grant failed'; end if;
 result:=public.pos_owner_enroll_staff_self(repeat('O',32),'123456','Recovery CI Owner');
 if result->>'enrolled' is distinct from 'true' then raise exception 'Owner fixture enrollment failed'; end if;
 login:=public.pos_staff_start_shift(repeat('O',32),'123456',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'Owner fixture login failed'; end if;
 owner_shift:=(login->>'shift_id')::uuid;owner_secret:=login->>'shift_secret';
 perform set_config('request.jwt.claim.sub',u::text,true);
 login:=public.pos_staff_start_shift(repeat('Z',32),'867530',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'fixture login failed'; end if;
 shift:=(login->>'shift_id')::uuid;secret:=login->>'shift_secret';
 result:=public.pos_showroom_inquiry_recovery_status(shift,secret,reg);
 if result is distinct from '{"blocked":false}'::jsonb then raise exception 'Initial recovery status incorrect'; end if;
 begin
  perform public.pos_showroom_commit_inquiry(shift,secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Active inquiry intent required' then raise; end if; end;
 result:=public.pos_showroom_prepare_inquiry(shift,secret,reg,req);
 if result->>'state' is distinct from 'prepared' or result->>'paid' is distinct from 'false' then raise exception 'Prepare incorrect'; end if;
 if public.pos_showroom_prepare_inquiry(shift,secret,reg,req) is distinct from result then raise exception 'Prepare replay incorrect'; end if;
 begin
  perform public.pos_showroom_prepare_inquiry(shift,secret,reg,req2);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Unresolved inquiry requires recovery' then raise; end if; end;
 result:=public.pos_showroom_inquiry_recovery_status(shift,secret,reg);
 if result->>'request_id' is distinct from req::text or result->>'state' is distinct from 'prepared' or result->>'can_cancel' is distinct from 'false' then raise exception 'Prepared recovery incorrect'; end if;
 begin
  perform public.pos_showroom_resolve_inquiry(shift,secret,reg,req,'cancel');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Owner authorization required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',other_staff::text,true);
 login:=public.pos_staff_start_shift(repeat('Y',32),'867531',reg);
 if login->>'ok' is distinct from 'true' then raise exception 'Second fixture login failed'; end if;
 other_shift:=(login->>'shift_id')::uuid;other_secret:=login->>'shift_secret';
 result:=public.pos_showroom_inquiry_recovery_status(other_shift,other_secret,reg);
 if result is distinct from '{"blocked":true,"state":"owner_recovery_required"}'::jsonb then raise exception 'Other cashier received recovery identity'; end if;
 begin
  perform public.pos_showroom_commit_inquiry(other_shift,other_secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Active inquiry intent required' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',u::text,true);
 result:=public.pos_showroom_commit_inquiry(shift,secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null);
 inquiry:=(result->>'inquiry_id')::uuid;
 if inquiry is null or result->>'estimated_total_cents' is distinct from '9895' or result->>'recovery_state' is distinct from 'saved' then raise exception 'Commit incorrect'; end if;
 if public.pos_showroom_commit_inquiry(shift,secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null) is distinct from result then raise exception 'Commit retry changed'; end if;
 result:=public.pos_showroom_inquiry_recovery_status(shift,secret,reg);
 if result->>'inquiry_id' is distinct from inquiry::text or result->>'state' is distinct from 'saved'
 or result ? 'payload' or result ? 'email' or result ? 'phone' then raise exception 'Lost response recovery incorrect'; end if;
 begin
  perform public.pos_showroom_commit_inquiry(shift,secret,reg,req,items,'pickup','CI Customer','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Inquiry request conflict' then raise; end if; end;
 perform set_config('request.jwt.claim.sub',owner::text,true);
 begin
  perform public.pos_showroom_resolve_inquiry(owner_shift,owner_secret,reg,req,'cancel');
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Inquiry recovery action not allowed' then raise; end if; end;
 result:=public.pos_showroom_resolve_inquiry(owner_shift,owner_secret,reg,req,'acknowledge');
 if result->>'state' is distinct from 'acknowledged' then raise exception 'Ack incorrect'; end if;
 if public.pos_showroom_resolve_inquiry(owner_shift,owner_secret,reg,req,'acknowledge') is distinct from result then raise exception 'Ack replay incorrect'; end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin
  perform public.pos_showroom_commit_inquiry(shift,secret,reg,req,items,'shipping','CI Customer','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Active inquiry intent required' then raise; end if; end;
 perform public.pos_showroom_prepare_inquiry(shift,secret,reg,req2);
 perform set_config('request.jwt.claim.sub',owner::text,true);
 result:=public.pos_showroom_resolve_inquiry(owner_shift,owner_secret,reg,req2,'cancel');
 if result->>'state' is distinct from 'cancelled' then raise exception 'Cancel incorrect'; end if;
 perform set_config('request.jwt.claim.sub',u::text,true);
 begin
  perform public.pos_showroom_commit_inquiry(shift,secret,reg,req2,items,'shipping','CI Customer','ci@example.invalid',null);
  raise exception 'expected rejection';
 exception when others then if sqlerrm<>'Active inquiry intent required' then raise; end if; end;
 if public.pos_showroom_inquiry_recovery_status(shift,secret,reg) is distinct from '{"blocked":false}'::jsonb
 or (select count(*) from pos_internal.showroom_preorder_inquiries where register_id=reg)<>1
 then raise exception 'Recovery did not preserve exactly one inquiry'; end if;
 if has_function_privilege('authenticated','public.pos_showroom_submit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid)','execute')
 or has_function_privilege('anon','public.pos_showroom_commit_inquiry(uuid,text,uuid,uuid,jsonb,text,text,text,text,uuid)','execute')
 or has_table_privilege('authenticated','pos_internal.showroom_inquiry_recovery','select')
 then raise exception 'Unexpected privileges'; end if;
end $test$;
rollback;
