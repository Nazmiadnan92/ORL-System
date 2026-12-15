-- Historical correction of a booked episode, with no changes to existing data at install.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $$
begin
 if orl_private.c1_recovery_ready() is distinct from true
  or (orl_private.c6_stats()->>'cutover_complete')::boolean is distinct from true
  or not exists(select 1 from pg_proc where oid='public.orl_require_session(uuid)'::regprocedure
   and prosecdef and proconfig @> array['search_path=""'] and md5(replace(prosrc,chr(13),''))='ba9d29923e7269729c8025bf1e266208')
  or not exists(select 1 from pg_proc where oid='orl_private.c1_check_generation(uuid)'::regprocedure
   and prosecdef and proconfig @> array['search_path=""'] and md5(replace(prosrc,chr(13),''))='5c654a99ad55c29ba66b9b74371c8239') then
  raise exception '074: the protected session and recovery baseline must be reviewed first.';
 end if;
end $$;

create function public.orl_ic_correct_ot_date(p_session_token uuid, p_request_id uuid,
 p_from_slot uuid, p_to_slot uuid, p_from_date date, p_to_date date, p_reason text,
 p_generation uuid, p_expected_version timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor public.orl_users%rowtype;
 patient public.orl_requests%rowtype;
 source_slot public.orl_ot_slots%rowtype;
 target_slot public.orl_ot_slots%rowtype;
 source_day public.orl_ot_sessions%rowtype;
 target_day public.orl_ot_sessions%rowtype;
 today date := (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date;
 revision timestamptz;
 source_status text;
 clean_reason text;
 case_mrn text;
 case_procedure text;
begin
 actor := public.orl_require_session(p_session_token);
 if actor.role not in ('ADMIN','WEBMASTER') then
  raise exception 'Admin or Webmaster access required.' using errcode='42501';
 end if;
 if p_request_id is null or p_from_slot is null or p_to_slot is null or p_from_slot=p_to_slot
  or p_from_date is null or not isfinite(p_from_date) or p_to_date is null or not isfinite(p_to_date)
  or p_to_date>=today or p_to_date>=p_from_date or p_expected_version is null or not isfinite(p_expected_version)
  or p_reason is null or length(p_reason)>2000 or p_reason !~ '[^[:space:]]' then
  raise exception 'Choose an earlier past OT date and enter a correction reason.';
 end if;
 perform orl_private.c1_check_generation(p_generation);
 -- Fence concurrent case writes while checking the historical duplicate key.
 lock table public.orl_requests in share row exclusive mode nowait;
 lock table public.orl_holidays in share mode nowait;
 perform 1 from public.orl_ot_slots where id in (p_from_slot,p_to_slot) order by id for update nowait;
 select * into source_slot from public.orl_ot_slots where id=p_from_slot;
 select * into target_slot from public.orl_ot_slots where id=p_to_slot;
 select * into patient from public.orl_requests where id=p_request_id for update nowait;
 if not found or patient.updated_at is distinct from p_expected_version
  or patient.assigned_slot_id is distinct from p_from_slot or source_slot.request_id is distinct from p_request_id
  or source_slot.status is distinct from 'CONFIRMED' or patient.status not in ('SCHEDULED','COMPLETED')
  or patient.deletion_status is distinct from '' then
  raise exception 'The original OT booking has changed. Reload and review the case.';
 end if;
 if target_slot.id is null or target_slot.request_id is not null or target_slot.status not in ('AVAILABLE','CLOSED')
  or exists(select 1 from public.orl_requests where assigned_slot_id=target_slot.id) then
  raise exception 'The selected historical slot is no longer empty.';
 end if;
 perform 1 from public.orl_ot_sessions where id in (source_slot.session_id,target_slot.session_id) order by id for share nowait;
 select * into source_day from public.orl_ot_sessions where id=source_slot.session_id;
 select * into target_day from public.orl_ot_sessions where id=target_slot.session_id;
 if source_day.ot_date is distinct from p_from_date or target_day.ot_date is distinct from p_to_date
  or target_day.status is distinct from 'ACTIVE' or (not target_day.holiday_override and exists(
   select 1 from public.orl_holidays where holiday_date=p_to_date and is_active)) then
  raise exception 'The selected OT date has changed or is blocked.';
 end if;
 case_mrn := lower(btrim(patient.mrn));
 case_procedure := lower(regexp_replace(btrim(patient.surgery),'\s+',' ','g'));
 -- The slot trigger acquires this key too. Fail fast if a create holds it.
 if not pg_try_advisory_xact_lock(hashtextextended(case_mrn||chr(31)||case_procedure,0)) then
  raise exception 'Another case update is in progress. Reload and review before retrying.';
 end if;
 if exists(select 1 from public.orl_requests other
  join public.orl_ot_slots slot on slot.id=other.assigned_slot_id and slot.request_id=other.id
  where slot.session_id=target_day.id and other.id<>patient.id
   and lower(btrim(other.mrn))=case_mrn
   and lower(regexp_replace(btrim(other.surgery),'\s+',' ','g'))=case_procedure) then
  raise exception 'Duplicate blocked: the same MRN and procedure already exist on the selected OT date.';
 end if;
 clean_reason := orl_private.c1_redact_text(btrim(p_reason));
 revision := greatest(clock_timestamp(),patient.updated_at+interval '1 microsecond');
 source_status := case when p_from_date>=today and source_day.status='ACTIVE'
  and (source_day.holiday_override or not exists(select 1 from public.orl_holidays where holiday_date=p_from_date and is_active))
  then 'AVAILABLE' else 'CLOSED' end;
 update public.orl_ot_slots set request_id=null,status=source_status,updated_by=actor.id,updated_at=revision where id=p_from_slot;
 update public.orl_ot_slots set request_id=patient.id,status='CONFIRMED',updated_by=actor.id,updated_at=revision where id=p_to_slot;
 update public.orl_requests set assigned_slot_id=p_to_slot,updated_at=revision where id=patient.id;
 update orl_private.booking_move_requests set status='INVALIDATED',updated_at=revision
  where request_id=patient.id and generation=p_generation and status='PENDING';
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(actor.id,actor.display_name,actor.role,'OT_DATE_CORRECTED','REQUEST',patient.id::text,
  jsonb_build_object('from_date',p_from_date,'to_date',p_to_date,'reason',clean_reason,
   'from_slot_id',p_from_slot,'to_slot_id',p_to_slot,'from_slot_label',source_slot.slot_type||' Slot '||source_slot.slot_number,
   'to_slot_label',target_slot.slot_type||' Slot '||target_slot.slot_number,'status',patient.status)::text);
 return jsonb_build_object('request_id',patient.id,'slot_id',p_to_slot,'ot_date',p_to_date);
end $$;

revoke all on function public.orl_ic_correct_ot_date(uuid,uuid,uuid,uuid,date,date,text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_correct_ot_date(uuid,uuid,uuid,uuid,date,date,text,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
