begin;
set local lock_timeout='5s';

create table orl_private.ot_clear_history (
 id uuid primary key default gen_random_uuid(),
 generation uuid not null,
 request_id uuid not null,
 slot_id uuid not null,
 session_id uuid not null,
 ot_date date not null,
 slot_type text not null,
 slot_number integer not null,
 prior_request_status text not null,
 prior_slot_status text not null,
 cleared_at timestamptz not null,
 cleared_by text not null,
 restored_at timestamptz
);
alter table orl_private.ot_clear_history enable row level security;
revoke all on orl_private.ot_clear_history from public,anon,authenticated,service_role;
create index ot_clear_history_generation_time_idx on orl_private.ot_clear_history(generation,cleared_at desc,id desc);

-- Extend the checked Clear operation in the same transaction as the unassignment.
do $patch$
declare fn regprocedure:='public.orl_clear_slot_checked(uuid,uuid,uuid)'::regprocedure;
 source text; definition text; item record;
begin
 select replace(prosrc,chr(13),''),replace(pg_get_functiondef(oid),chr(13),'')
 into source,definition from pg_proc where oid=fn and prosecdef and proconfig @> array['search_path=public, extensions'];
 if md5(source) is distinct from 'de1a33e33a8da63d3718f62d31158e02' then
  raise exception '079: checked Clear baseline differs.';
 end if;
 for item in select * from (values
  ($old$  update public.orl_requests set assigned_slot_id=null,status='APPROVED',updated_at=now() where id=v_slot.request_id;$old$,
   $new$  insert into orl_private.ot_clear_history(generation,request_id,slot_id,session_id,ot_date,slot_type,slot_number,
    prior_request_status,prior_slot_status,cleared_at,cleared_by)
  select g.generation,r.id,v_slot.id,v_slot.session_id,s.ot_date,v_slot.slot_type,v_slot.slot_number,
    r.status,v_slot.status,now(),v_user.display_name
  from public.orl_requests r join public.orl_ot_sessions s on s.id=v_slot.session_id
  cross join orl_private.c1_restore_generation g where r.id=v_slot.request_id and g.singleton;
  if not found then raise exception 'Clear history could not be recorded.'; end if;
  update public.orl_requests set assigned_slot_id=null,status='APPROVED',updated_at=now() where id=v_slot.request_id;$new$)
 ) v(before_part,after_part) loop
  if (length(source)-length(replace(source,item.before_part,'')))/length(item.before_part)<>1 then
   raise exception '079: checked Clear patch target missing or duplicated.';
  end if;
  definition:=replace(definition,item.before_part,item.after_part);
 end loop;
 execute definition;
end $patch$;

create function public.orl_db_clear_history(p_session_token uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; g uuid; items jsonb;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 perform orl_private.c1_check_generation(g);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.cleared_at desc,x.id desc),'[]'::jsonb) into items
 from (
  select h.id,h.ot_date,h.slot_type,h.slot_number,h.cleared_at,h.cleared_by,h.restored_at,
    r.request_number,r.patient_name,r.mrn,
    coalesce(h.restored_at is null and r.status='APPROVED' and r.assigned_slot_id is null
      and r.updated_at=h.cleared_at and r.deletion_status is distinct from 'PENDING' and not r.ot_hold
      and sl.status='AVAILABLE' and sl.request_id is null and sl.updated_at=h.cleared_at
      and sl.session_id=h.session_id and sl.slot_type=h.slot_type and sl.slot_number=h.slot_number
      and s.ot_date=h.ot_date and s.status='ACTIVE'
      and h.prior_slot_status in('CONFIRMED','RESERVED')
      and h.prior_request_status in('CONFIRMED','SCHEDULED','APPROVED'),false) as can_restore
  from orl_private.ot_clear_history h
  left join public.orl_requests r on r.id=h.request_id
  left join public.orl_ot_slots sl on sl.id=h.slot_id
  left join public.orl_ot_sessions s on s.id=h.session_id
  where h.generation=g order by h.cleared_at desc,h.id desc limit 100
 ) x;
 return jsonb_build_object('generation',g,'items',items);
end $$;

create function public.orl_db_restore_cleared_case(p_session_token uuid,p_event_id uuid,p_generation uuid)
returns text language plpgsql security definer set search_path='' as $$
declare u public.orl_users%rowtype; h orl_private.ot_clear_history%rowtype;
 s public.orl_ot_sessions%rowtype; sl public.orl_ot_slots%rowtype; r public.orl_requests%rowtype;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 perform orl_private.c1_check_generation(p_generation);
 select * into h from orl_private.ot_clear_history where id=p_event_id and generation=p_generation for update;
 if not found or h.restored_at is not null then raise exception 'Clear record unavailable or already restored.'; end if;
 select * into s from public.orl_ot_sessions where id=h.session_id for update;
 select * into sl from public.orl_ot_slots where id=h.slot_id for update;
 select * into r from public.orl_requests where id=h.request_id for update;
 if s.id is null or s.ot_date is distinct from h.ot_date or s.status is distinct from 'ACTIVE'
  or sl.id is null or sl.session_id is distinct from h.session_id or sl.slot_type is distinct from h.slot_type
  or sl.slot_number is distinct from h.slot_number or sl.status is distinct from 'AVAILABLE'
  or sl.request_id is not null or sl.updated_at is distinct from h.cleared_at
  or r.id is null or r.status is distinct from 'APPROVED' or r.assigned_slot_id is not null
  or r.updated_at is distinct from h.cleared_at or r.deletion_status='PENDING' or r.ot_hold
  or h.prior_slot_status not in('CONFIRMED','RESERVED')
  or h.prior_request_status not in('CONFIRMED','SCHEDULED','APPROVED') then
  raise exception 'The case or original slot has changed. Restore was not applied.';
 end if;
 update public.orl_requests set assigned_slot_id=sl.id,status=h.prior_request_status,updated_at=clock_timestamp() where id=r.id;
 update public.orl_ot_slots set request_id=r.id,status=h.prior_slot_status,updated_by=u.id,updated_at=clock_timestamp() where id=sl.id;
 update orl_private.ot_clear_history set restored_at=clock_timestamp() where id=h.id;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,'OT_CLEARED_CASE_RESTORED','REQUEST',r.id::text,
  jsonb_build_object('ot_date',h.ot_date,'slot_label',initcap(h.slot_type)||' Slot '||h.slot_number,'clear_event_id',h.id)::text);
 return 'RESTORED';
end $$;
revoke all on function public.orl_db_clear_history(uuid),public.orl_db_restore_cleared_case(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.orl_db_clear_history(uuid),public.orl_db_restore_cleared_case(uuid,uuid,uuid) to anon,authenticated;
notify pgrst,'reload schema';
commit;
