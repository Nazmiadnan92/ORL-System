-- Record browser printing authorization separately from the audited Excel route.
begin;
set local lock_timeout='5s';

do $$
begin
 if not exists(select 1 from pg_proc
   where oid=to_regprocedure('public.orl_ic_ot_export_commit(uuid,text,uuid,uuid,uuid)')
    and prosecdef and proconfig @> array['search_path=""']
    and md5(replace(prosrc,chr(13),''))='8e4b4c3a740d9843bdeed94cf805089c')
  or not exists(select 1 from pg_proc where oid=to_regprocedure('orl_private.ot_export_snapshot(uuid)')
    and md5(replace(prosrc,chr(13),''))='c4d1e0156ccd8b1c936daf46c2000bde') then
  raise exception '078: the reviewed OT export and held-case filter are required.';
 end if;
end $$;

create function public.orl_ic_ot_print_commit(p_session_token uuid,p_password text,p_lease_id uuid,p_ot_session_id uuid,p_generation uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; l orl_private.ot_export_lease%rowtype; snapshot jsonb; n integer;
begin
 u:=orl_private.c3_require_password(p_session_token,p_password);
 if u.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 perform orl_private.c1_check_generation(p_generation);
 select * into l from orl_private.ot_export_lease where lease_id=p_lease_id for update;
 if not found or l.owner_id<>u.id or l.session_hash<>encode(extensions.digest(p_session_token::text,'sha256'),'hex')
  or l.ot_session_id<>p_ot_session_id or l.generation<>p_generation
  or l.committed_at is not null or l.expires_at<=clock_timestamp() then
  raise exception 'Print authorization expired or changed';
 end if;
 lock table public.orl_ot_sessions,public.orl_ot_slots,public.orl_requests,orl_private.request_identity in share mode nowait;
 snapshot:=orl_private.ot_export_snapshot(p_ot_session_id);
 if snapshot is null or encode(extensions.digest(snapshot::text,'sha256'),'hex') is distinct from l.revision then
  raise exception 'OT list changed; reopen and review';
 end if;
 n:=jsonb_array_length(snapshot->'patients');
 update orl_private.ot_export_lease set committed_at=clock_timestamp() where lease_id=p_lease_id;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(u.id,u.display_name,u.role,'OT_LIST_FULL_IC_PRINT_AUTHORIZED','OT_SESSION',p_ot_session_id::text,
   jsonb_build_object('ot_date',snapshot#>>'{session,ot_date}','patient_count',n,'authorization_id',p_lease_id)::text);
 return jsonb_build_object('lease_id',p_lease_id,'generation',p_generation,'session_id',p_ot_session_id,
  'patient_count',n,'expires_at',clock_timestamp()+interval '60 seconds');
end $$;

revoke all on function public.orl_ic_ot_print_commit(uuid,text,uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_ot_print_commit(uuid,text,uuid,uuid,uuid) to service_role;
notify pgrst,'reload schema';
commit;
