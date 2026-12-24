-- Attach an existing approved request to a historical slot without creating another case.
begin;
set local lock_timeout='5s';

create function public.orl_ic_assign_past_ot(p_session_token uuid,p_password text,p_request_id uuid,
 p_slot_id uuid,p_ot_date date,p_reason text,p_generation uuid,p_expected_version timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor public.orl_users%rowtype;
 patient public.orl_requests%rowtype;
 target public.orl_ot_slots%rowtype;
 ot_day public.orl_ot_sessions%rowtype;
 revision timestamptz;
 case_key text;
 procedure_key text;
begin
 actor:=public.orl_require_session(p_session_token);
 if actor.role<>'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 if p_request_id is null or p_slot_id is null or p_ot_date is null or not isfinite(p_ot_date)
  or p_ot_date>=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date
  or p_expected_version is null or not isfinite(p_expected_version)
  or p_reason is null or p_reason !~ '[^[:space:]]' or length(p_reason)>2000 then
  raise exception 'Choose a past OT slot and enter a reason.';
 end if;
 perform public.orl_require_webmaster_password(p_session_token,p_password);
 perform orl_private.c1_check_generation(p_generation);
 lock table public.orl_requests in share row exclusive mode nowait;
 lock table public.orl_holidays in share mode nowait;
 select * into target from public.orl_ot_slots where id=p_slot_id for update nowait;
 select * into patient from public.orl_requests where id=p_request_id for update nowait;
 if not found or patient.status<>'APPROVED' or patient.assigned_slot_id is not null or patient.ot_hold
  or patient.deletion_status is distinct from '' or patient.updated_at is distinct from p_expected_version
  or exists(select 1 from public.orl_ot_slots where request_id=p_request_id) then
  raise exception 'The approved request has changed or is already assigned.';
 end if;
 if target.id is null or target.request_id is not null or target.status not in ('AVAILABLE','CLOSED')
  or exists(select 1 from public.orl_requests where assigned_slot_id=p_slot_id) then
  raise exception 'The selected historical slot is no longer empty.';
 end if;
 select * into ot_day from public.orl_ot_sessions where id=target.session_id for share nowait;
 if ot_day.ot_date is distinct from p_ot_date or ot_day.status is distinct from 'ACTIVE' or
  (not ot_day.holiday_override and exists(select 1 from public.orl_holidays where holiday_date=p_ot_date and is_active)) then
  raise exception 'The selected OT date is unavailable.';
 end if;

 case_key:=orl_private.case_booking_key(patient.id,patient.mrn,patient.patient_source,patient.referring_hospital,patient.external_mrn);
 procedure_key:=lower(regexp_replace(btrim(patient.surgery),'\s+',' ','g'));
 if case_key<>'' and not pg_try_advisory_xact_lock(hashtextextended(case_key||chr(31)||procedure_key,0)) then
  raise exception 'Another case update is in progress. Reload before retrying.';
 end if;
 if exists(select 1 from public.orl_requests other
  join public.orl_ot_slots occupied on occupied.request_id=other.id and occupied.id=other.assigned_slot_id
  join public.orl_ot_sessions other_day on other_day.id=occupied.session_id
  where other.id<>patient.id and other_day.ot_date=p_ot_date
   and lower(regexp_replace(btrim(other.surgery),'\s+',' ','g'))=procedure_key
   and ((case_key<>'' and orl_private.case_booking_key(other.id,other.mrn,other.patient_source,other.referring_hospital,other.external_mrn)=case_key)
    or exists(select 1 from orl_private.request_identity original
     join orl_private.request_identity candidate on candidate.request_id=other.id
      and candidate.search_key_id=original.search_key_id and candidate.normalization_version=original.normalization_version
      and candidate.search_hash=original.search_hash
     where original.request_id=patient.id))) then
  raise exception 'The same patient and procedure are already recorded on this OT date.';
 end if;

 revision:=greatest(clock_timestamp(),patient.updated_at+interval '1 microsecond');
 update public.orl_ot_slots set request_id=patient.id,status='CONFIRMED',updated_by=actor.id,updated_at=revision where id=target.id;
 update public.orl_requests set assigned_slot_id=target.id,status='SCHEDULED',updated_at=revision where id=patient.id;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(actor.id,actor.display_name,actor.role,'PAST_OT_ASSIGNED','REQUEST',patient.id::text,
  jsonb_build_object('ot_date',p_ot_date,'slot_id',target.id,'slot_label',target.slot_type||' Slot '||target.slot_number,
   'previous_slot_status',target.status,'reason',orl_private.c1_redact_text(btrim(p_reason)))::text);
 return jsonb_build_object('request_id',patient.id,'slot_id',target.id,'ot_date',p_ot_date,'status','SCHEDULED');
end $$;

revoke all on function public.orl_ic_assign_past_ot(uuid,text,uuid,uuid,date,text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_assign_past_ot(uuid,text,uuid,uuid,date,text,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
