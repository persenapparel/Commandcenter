create or replace function public.pos_estimate_register_enabled(p_shift uuid,p_secret text,p_register uuid)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 perform public.pos_estimate_authorize(p_shift,p_secret,p_register);
 return exists(select 1 from public.pos_estimate_release_state where singleton and enabled);
end $$;
revoke all on function public.pos_estimate_register_enabled(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.pos_estimate_register_enabled(uuid,text,uuid) to authenticated;
