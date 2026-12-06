-- REVIEW ONLY. Apply after showroom_preorder_pos_payment and settlement guard.
-- A trusted scheduler may call this once per independent transaction.
-- Bound POS holds and all online holds need channel-specific payment reconciliation.
begin;
create index showroom_expired_unbound_pos_scan
 on pos_internal.showroom_preorder_batches(expires_at,request_id)
 where channel='pos' and state='held';

create function pos_internal.showroom_expire_one_unbound_pos_hold()
returns boolean language plpgsql security invoker set search_path='' as $$
declare v_request uuid;
begin
 -- Use a single batch per transaction to avoid accumulating allocation locks
 -- across unrelated batches; skip an in-flight settlement or binding.
 select b.request_id into v_request
 from pos_internal.showroom_preorder_batches b
 where b.channel='pos' and b.state='held' and b.expires_at<=clock_timestamp()
 and not exists(select 1 from pos_internal.showroom_pos_payment_bindings p where p.request_id=b.request_id)
 order by b.expires_at,b.request_id
 limit 1 for update of b skip locked;
 if not found then return false; end if;
 -- Recheck binding after acquiring the batch lock. All existing binding
 -- writers take that same lock before inserting and reject expired holds.
 if exists(select 1 from pos_internal.showroom_pos_payment_bindings p where p.request_id=v_request)
 then return false; end if;
 return pos_internal.showroom_release_batch('pos',v_request,'expired');
end $$;
revoke all on function pos_internal.showroom_expire_one_unbound_pos_hold()
 from public,anon,authenticated,service_role;
commit;
