-- Date-only staff requests, directional OT moves, and Webmaster-only Clear.
begin;
set local lock_timeout='5s';

do $baseline$
declare item record; fn regprocedure;
begin
 for item in select * from (values
  ('public.orl_clear_slot_checked(uuid,uuid,uuid)','d81fc7bdaff8988ee9d9c6ae4fd54f0e'),
  ('public.orl_ic_c1_clear(uuid,uuid,uuid,uuid)','c20411bf45e6a8576c25673e8f61afe6'),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)','3589a9e866155d91641accafb59ce01d'),
  ('orl_private.c1_read_orl_get_requests(uuid)','1e142a14f12b2e7841aff17f47a94337'),
  ('public.orl_booking_assign_view(uuid,uuid)','22512869668d90879f91082d9899ace9'),
  ('public.orl_ic_c1_resolve_create(uuid,uuid)','2a8a7418d887649186170a8ab89a8c43'),
  ('public.orl_db_import_locked(uuid,text,jsonb)','0f203f63646c343dbcdacbf77e7953da'),
  ('public.orl_ic_c1_create(uuid,uuid,jsonb,jsonb,jsonb,uuid)','8ba1afeb0fbb4cb176cb02633ffbf99f'),
  ('public.orl_ic_c1_create_072(uuid,uuid,jsonb,jsonb,jsonb,uuid)','7f2c4be56aa77df83fa13740db897d22'),
  ('public.orl_ic_c1_confirm(uuid,uuid,uuid)','101919461a97697be4e5b01bbc8399fb')
 ) as checked(signature,body_hash)
 loop
  fn:=to_regprocedure(item.signature);
  if not exists(select 1 from pg_proc where oid=fn and prosecdef and md5(replace(prosrc,chr(13),''))=item.body_hash) then
   raise exception '081: reviewed baseline differs: %.',item.signature;
  end if;
 end loop;
end $baseline$;

alter table public.orl_requests add column requested_ot_date date;

do $patch$
declare item record; target text; fn regprocedure; definition text; access_before aclitem[]; owner_before oid;
 definitions jsonb:='{}'::jsonb;
begin
 for item in select * from (values
  ('public.orl_clear_slot_checked(uuid,uuid,uuid)',
   $old$v_user.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.'$old$,
   $new$v_user.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'$new$),
  ('public.orl_ic_c1_clear(uuid,uuid,uuid,uuid)',
   $old$u.role not in ('ADMIN','WEBMASTER') then raise exception 'Admin access required.'$old$,
   $new$u.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'$new$),
  ('orl_private.c1_read_orl_get_requests(uuid)',
   $old$'ot_date',s.ot_date,'slot_type'$old$,
   $new$'ot_date',s.ot_date,'requested_ot_date',r.requested_ot_date,'slot_type'$new$),
  ('public.orl_booking_assign_view(uuid,uuid)',
   $old$'request_number',r.request_number,'status',r.status$old$,
   $new$'request_number',r.request_number,'status',r.status,'requested_ot_date',r.requested_ot_date$new$),
  ('public.orl_ic_c1_resolve_create(uuid,uuid)',
   $old$'status',r.status,'assigned',r.assigned_slot_id is not null$old$,
   $new$'status',r.status,'assigned',r.assigned_slot_id is not null,'requested_ot_date',r.requested_ot_date$new$),
  ('public.orl_db_import_locked(uuid,text,jsonb)',
   $old$insert into public.orl_requests(is_cancer,ot_hold,ot_hold_reason,$old$,
   $new$insert into public.orl_requests(requested_ot_date,is_cancer,ot_hold,ot_hold_reason,$new$),
  ('public.orl_db_import_locked(uuid,text,jsonb)',
   $old$values(coalesce(r.is_cancer,false),coalesce(r.ot_hold,false),$old$,
   $new$values(r.requested_ot_date,coalesce(r.is_cancer,false),coalesce(r.ot_hold,false),$new$),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)',
   $old$  if r.ot_hold and r.postpone_count>=999 then raise exception 'Postpone count has reached its maximum. No move was applied.'; end if;$old$,
   $new$$new$),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)',
   $old$  new_status:=case when u.role='STAFF' then 'RESERVED' else 'CONFIRMED' end;$old$,
   $new$  if old_date is null or new_date=old_date then
    raise exception 'Choose a different OT date. Use Reassign to change slots on the same date.' using errcode='22023';
  end if;
  if new_date>old_date and r.ot_hold and r.postpone_count>=999 then
    raise exception 'Postpone count has reached its maximum. No move was applied.';
  end if;
  new_status:=case when u.role='STAFF' then 'RESERVED' else 'CONFIRMED' end;$new$),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)',
   $old$    postpone_count=postpone_count+1,
    postpone_history=postpone_history||jsonb_build_array(jsonb_build_object($old$,
   $new$    postpone_count=postpone_count+case when new_date>old_date then 1 else 0 end,
    postpone_history=case when new_date>old_date then postpone_history||jsonb_build_array(jsonb_build_object($new$),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)',
   $old$      'reason',coalesce(p_reason,''))),updated_at=now()$old$,
   $new$      'reason',coalesce(p_reason,''))) else postpone_history end,updated_at=now()$new$),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)',
   $old$  values(u.id,u.display_name,u.role,'PATIENT_POSTPONED','REQUEST',r.id::text,old_date||' to '||new_date||' | '||coalesce(p_reason,''));$old$,
   $new$  values(u.id,u.display_name,u.role,case when new_date>old_date then 'PATIENT_POSTPONED' else 'PATIENT_REASSIGNED' end,
    'REQUEST',r.id::text,jsonb_build_object('from_date',old_date,'to_date',new_date,'reason',p_reason)::text);$new$),
  ('public.orl_move_postponed_checked(uuid,uuid,uuid,jsonb,text,uuid)',
   $old$'hold_reason',r.ot_hold_reason,'postpone_increment',1$old$,
   $new$'hold_reason',r.ot_hold_reason,'postpone_increment',case when new_date>old_date then 1 else 0 end$new$)
 ) as edits(signature,old_part,new_part) loop
  fn:=to_regprocedure(item.signature);
  definition:=coalesce(definitions->>item.signature,replace(pg_get_functiondef(fn),chr(13),''));
  if (length(definition)-length(replace(definition,item.old_part,'')))/length(item.old_part)<>1 then
   raise exception '081: reviewed patch differs: %.',item.signature;
  end if;
  definitions:=jsonb_set(definitions,array[item.signature],to_jsonb(replace(definition,item.old_part,item.new_part)));
 end loop;
 for target,definition in select * from jsonb_each_text(definitions) loop
  fn:=to_regprocedure(target);
  select proacl,proowner into strict access_before,owner_before from pg_proc where oid=fn;
  execute definition;
  if not exists(select 1 from pg_proc where oid=fn and proacl is not distinct from access_before and proowner=owner_before and prosecdef) then
   raise exception '081: function permissions changed: %.',target;
  end if;
 end loop;
end $patch$;

create function public.orl_ic_c1_create_date_request(p_session_token uuid,p_request_id uuid,p_data jsonb,
 p_envelope jsonb,p_search jsonb,p_generation uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare actor public.orl_users%rowtype; wanted date; day_id uuid; saved uuid; clinical jsonb;
begin
 actor:=public.orl_require_session(p_session_token);
 if actor.role is distinct from 'STAFF' then raise exception 'Staff access required.' using errcode='42501'; end if;
 perform orl_private.c1_check_generation(p_generation);
 if jsonb_typeof(p_data->'requested_ot_date') is distinct from 'string'
  or p_data->>'requested_ot_date' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
  raise exception 'Choose a valid OT date.' using errcode='22023';
 end if;
 wanted:=(p_data->>'requested_ot_date')::date;
 if wanted<(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
  raise exception 'Past OT dates are closed to new requests.' using errcode='22023';
 end if;
 lock table public.orl_settings,public.orl_holidays in share mode nowait;
 select s.id into day_id from public.orl_ot_sessions s
 where s.ot_date=wanted and s.status='ACTIVE' and (s.holiday_override or not exists (
  select 1 from public.orl_holidays h where h.holiday_date=wanted and h.is_active
 )) for share;
 if not found then raise exception 'The selected OT date is closed.'; end if;
 perform 1 from public.orl_ot_slots where session_id=day_id order by id for update nowait;
 if not exists(select 1 from public.orl_ot_slots where session_id=day_id and slot_type='MAIN')
  or exists(select 1 from public.orl_ot_slots where session_id=day_id and slot_type='MAIN' and status='AVAILABLE' and request_id is null)
  or not exists(select 1 from public.orl_ot_slots where session_id=day_id and slot_type='SPECIAL' and status='AVAILABLE' and request_id is null) then
  raise exception 'Date-only requests require full Main slots and an available Special slot. Reload the OT Schedule.';
 end if;
 if wanted<(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
  raise exception 'Past OT dates are closed to new requests.' using errcode='22023';
 end if;
 clinical:=p_data-'requested_ot_date';
 if clinical ? 'is_cancer' then
  saved:=public.orl_ic_c1_create_072(p_session_token,p_request_id,clinical,p_envelope,p_search,p_generation);
 else
  saved:=public.orl_ic_c1_create(p_session_token,p_request_id,clinical,p_envelope,p_search,p_generation);
 end if;
 if saved is distinct from p_request_id then raise exception 'Create result was not confirmed.'; end if;
 update public.orl_requests set requested_ot_date=wanted where id=saved;
 if public.orl_ic_c1_confirm(p_session_token,saved,p_generation) is distinct from 'CONFIRMED' then
  raise exception 'Pending request was not confirmed.';
 end if;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(actor.id,actor.display_name,actor.role,'OT_DATE_REQUESTED','REQUEST',saved::text,jsonb_build_object('ot_date',wanted)::text);
 return saved;
end $$;
revoke all on function public.orl_ic_c1_create_date_request(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_c1_create_date_request(uuid,uuid,jsonb,jsonb,jsonb,uuid) to service_role;

notify pgrst,'reload schema';
commit;
