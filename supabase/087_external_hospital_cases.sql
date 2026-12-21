-- 087: external hospital cases without a fabricated HSB MRN.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
alter table public.orl_requests add column patient_source text not null default 'HSB',
 add column referring_hospital text not null default '',
 add column external_mrn text not null default '';
alter table public.orl_requests add constraint orl_patient_source_valid check (
 patient_source in ('HSB','EXTERNAL') and length(referring_hospital)<=120 and length(external_mrn)<=120
 and (patient_source='HSB' and referring_hospital='' and external_mrn=''
 or patient_source='EXTERNAL' and btrim(referring_hospital)<>'' and (btrim(mrn)<>'' or btrim(external_mrn)<>'' or btrim(patient_ic)<>'')));
create function orl_private.case_mrn_key(p_mrn text,p_source text,p_hospital text,p_external text)
returns text language sql immutable set search_path='' as $$
select case when btrim(coalesce(p_mrn,''))<>'' then lower(btrim(p_mrn))
 when p_source='EXTERNAL' and btrim(coalesce(p_external,''))<>'' then 'external:'||lower(btrim(p_hospital))||chr(31)||lower(btrim(p_external))
 else '' end
$$;
revoke all on function orl_private.case_mrn_key(text,text,text,text) from public,anon,authenticated,service_role;

create function orl_private.case_booking_key(p_id uuid,p_mrn text,p_source text,p_hospital text,p_external text)
returns text language sql stable set search_path='' as $$
select coalesce(nullif(orl_private.case_mrn_key(p_mrn,p_source,p_hospital,p_external),''),
 case when p_source='EXTERNAL' then (select 'ic:'||search_key_id||':'||encode(search_hash,'hex') from orl_private.request_identity where request_id=p_id) end,'')
$$;
revoke all on function orl_private.case_booking_key(uuid,text,text,text,text) from public,anon,authenticated,service_role;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='booking_same_date_guard' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.booking_same_date_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare case_mrn text;case_surgery text;target_date date;
begin
 if new.request_id is null or new.status not in('RESERVED','CONFIRMED') then return new; end if;
 select lower(btrim(mrn)),lower(regexp_replace(btrim(surgery),'\s+',' ','g')) into case_mrn,case_surgery
 from public.orl_requests where id=new.request_id and status not in('CANCELLED','COMPLETED','REJECTED');
 if case_mrn is null or case_mrn='' or case_surgery is null or case_surgery='' then return new; end if;
 select ot_date into target_date from public.orl_ot_sessions where id=new.session_id;
 perform pg_advisory_xact_lock(hashtextextended(case_mrn||chr(31)||case_surgery,0));
 if exists(select 1 from public.orl_ot_slots slot join public.orl_ot_sessions session on session.id=slot.session_id
  join public.orl_requests r on r.id=slot.request_id where slot.id<>new.id and slot.request_id<>new.request_id
   and session.ot_date=target_date and slot.status in('RESERVED','CONFIRMED') and r.status not in('CANCELLED','COMPLETED','REJECTED')
   and lower(btrim(r.mrn))=case_mrn and lower(regexp_replace(btrim(r.surgery),'\s+',' ','g'))=case_surgery) then
  raise exception 'Duplicate booking rejected: the same MRN and procedure already has an active booking on this date. Keep the original case and use Request move.';
 end if;
 return new;
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.booking_same_date_guard'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.booking_same_date_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare case_mrn text;case_surgery text;target_date date;
begin
 if new.request_id is null or new.status not in('RESERVED','CONFIRMED') then return new; end if;
 select orl_private.case_booking_key(id,mrn,patient_source,referring_hospital,external_mrn),lower(regexp_replace(btrim(surgery),'\s+',' ','g')) into case_mrn,case_surgery
 from public.orl_requests where id=new.request_id and status not in('CANCELLED','COMPLETED','REJECTED');
 if case_mrn is null or case_mrn='' or case_surgery is null or case_surgery='' then return new; end if;
 select ot_date into target_date from public.orl_ot_sessions where id=new.session_id;
 perform pg_advisory_xact_lock(hashtextextended(case_mrn||chr(31)||case_surgery,0));
 if exists(select 1 from public.orl_ot_slots slot join public.orl_ot_sessions session on session.id=slot.session_id
  join public.orl_requests r on r.id=slot.request_id where slot.id<>new.id and slot.request_id<>new.request_id
   and session.ot_date=target_date and slot.status in('RESERVED','CONFIRMED') and r.status not in('CANCELLED','COMPLETED','REJECTED')
   and orl_private.case_booking_key(r.id,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn)=case_mrn and lower(regexp_replace(btrim(r.surgery),'\s+',' ','g'))=case_surgery) then
  raise exception 'Duplicate booking rejected: the same MRN and procedure already has an active booking on this date. Keep the original case and use Request move.';
 end if;
 return new;
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_create_core' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_create_core(p_session_token uuid, p_request_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
  v_id uuid; v_number text; v_age integer; calculated_age integer; v_months integer; parts jsonb;
  ic text:=trim(coalesce(p_data->>'patient_ic',''));
  doctor_name text;
  v_mrn text:=lower(trim(coalesce(p_data->>'mrn','')));
  v_surgery text:=lower(regexp_replace(trim(coalesce(p_data->>'surgery','')),'\s+',' ','g'));
  v_allow_duplicate boolean:=lower(coalesce(p_data->>'allow_duplicate','false')) in('true','1','yes','on');
  v_override_reason text:=trim(coalesce(p_data->>'duplicate_reason',''));
  v_existing_id uuid; v_existing_number text;
begin
  v_user:=public.orl_require_session(p_session_token);
  begin v_age:=nullif(trim(p_data->>'age'),'')::integer;
  exception when invalid_text_representation then raise exception 'Age must be a whole number.';
  end;
  v_months:=public.orl_valid_age_months(p_data->>'age_months');
  parts:=public.orl_age_parts(ic,current_date);
  if parts is not null then v_age:=(parts->>'years')::integer; v_months:=(parts->>'months')::integer; end if;
  if v_age is null or v_age not between 0 and 130 then raise exception 'Enter an age between 0 and 130.'; end if;
  if v_mrn='' then raise exception 'MRN is required.'; end if;
  if nullif(trim(p_data->>'patient_name'),'') is null then raise exception 'Patient Name is required.'; end if;
  if v_surgery='' then raise exception 'Surgery is required.'; end if;
  if nullif(trim(p_data->>'diagnosis'),'') is null then raise exception 'Diagnosis is required.'; end if;
  if nullif(initcap(trim(p_data->>'specialist')),'') is null then raise exception 'Specialist is required.'; end if;
  if nullif(trim(p_data->>'sub_specialty'),'') is null then raise exception 'Sub-specialty is required.'; end if;
  if nullif(trim(p_data->>'phone'),'') is null then raise exception 'Phone is required.'; end if;

  -- Serialise equal MRN + procedure submissions so double-clicks cannot create two rows.
  perform pg_advisory_xact_lock(hashtextextended(v_mrn||chr(31)||v_surgery,0));
  select r.id,r.request_number into v_existing_id,v_existing_number
  from public.orl_requests r
  where lower(trim(r.mrn))=v_mrn
    and lower(regexp_replace(trim(r.surgery),'\s+',' ','g'))=v_surgery
    and r.status not in('CANCELLED','COMPLETED','REJECTED')
  order by r.created_at desc limit 1;

  if v_existing_id is not null then
    if v_user.role not in('ADMIN','WEBMASTER') or not v_allow_duplicate then
      raise exception 'Duplicate blocked: active request % already has the same MRN and procedure.',v_existing_number;
    end if;
    if v_override_reason='' then raise exception 'An override reason is required for a duplicate request.'; end if;
  end if;

  doctor_name:=coalesce(nullif(trim(p_data->>'doctor'),''),v_user.display_name);
  v_number:='REQ-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.orl_request_number_seq')::text,6,'0');
  insert into public.orl_requests(
    id,request_number,patient_ic,age,age_months,mrn,patient_name,surgery,diagnosis,doctor,
    specialist,sub_specialty,phone,remark,created_by
  ) values(
    p_request_id,v_number,ic,v_age,v_months,trim(p_data->>'mrn'),trim(p_data->>'patient_name'),
    trim(p_data->>'surgery'),trim(p_data->>'diagnosis'),initcap(doctor_name),
    initcap(trim(p_data->>'specialist')),trim(p_data->>'sub_specialty'),trim(p_data->>'phone'),
    coalesce(p_data->>'remark',''),v_user.id
  ) returning id into v_id;

  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(v_user.id,v_user.display_name,v_user.role,'REQUEST_CREATED','REQUEST',v_id::text,'Draft request created');
  if v_existing_id is not null then
    insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(v_user.id,v_user.display_name,v_user.role,'DUPLICATE_OVERRIDE','REQUEST',v_id::text,
      'Override of '||v_existing_number||' | Reason: '||v_override_reason);
  end if;
  return v_id;
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_create_core'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_create_core(p_session_token uuid, p_request_id uuid, p_data jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
  v_id uuid; v_number text; v_age integer; calculated_age integer; v_months integer; parts jsonb;
  ic text:=trim(coalesce(p_data->>'patient_ic',''));
  doctor_name text;
  v_mrn text:=orl_private.case_mrn_key(p_data->>'mrn',coalesce(p_data->>'patient_source','HSB'),p_data->>'referring_hospital',p_data->>'external_mrn');
  v_surgery text:=lower(regexp_replace(trim(coalesce(p_data->>'surgery','')),'\s+',' ','g'));
  v_allow_duplicate boolean:=lower(coalesce(p_data->>'allow_duplicate','false')) in('true','1','yes','on');
  v_external_key text:=orl_private.case_mrn_key('',coalesce(p_data->>'patient_source','HSB'),p_data->>'referring_hospital',p_data->>'external_mrn');
  v_override_reason text:=trim(coalesce(p_data->>'duplicate_reason',''));
  v_existing_id uuid; v_existing_number text;
begin
  v_user:=public.orl_require_session(p_session_token);
  begin v_age:=nullif(trim(p_data->>'age'),'')::integer;
  exception when invalid_text_representation then raise exception 'Age must be a whole number.';
  end;
  v_months:=public.orl_valid_age_months(p_data->>'age_months');
  parts:=public.orl_age_parts(ic,current_date);
  if parts is not null then v_age:=(parts->>'years')::integer; v_months:=(parts->>'months')::integer; end if;
  if v_age is null or v_age not between 0 and 130 then raise exception 'Enter an age between 0 and 130.'; end if;
  if coalesce(p_data->>'patient_source','HSB')='HSB' and v_mrn='' then raise exception 'MRN is required.'; end if;
  if nullif(trim(p_data->>'patient_name'),'') is null then raise exception 'Patient Name is required.'; end if;
  if v_surgery='' then raise exception 'Surgery is required.'; end if;
  if nullif(trim(p_data->>'diagnosis'),'') is null then raise exception 'Diagnosis is required.'; end if;
  if nullif(initcap(trim(p_data->>'specialist')),'') is null then raise exception 'Specialist is required.'; end if;
  if nullif(trim(p_data->>'sub_specialty'),'') is null then raise exception 'Sub-specialty is required.'; end if;
  if nullif(trim(p_data->>'phone'),'') is null then raise exception 'Phone is required.'; end if;

  -- Serialise equal MRN + procedure submissions so double-clicks cannot create two rows.
  if v_external_key<>'' then perform pg_advisory_xact_lock(hashtextextended(v_external_key||chr(31)||v_surgery,0)); end if;
  perform pg_advisory_xact_lock(hashtextextended(v_mrn||chr(31)||v_surgery,0));
  select r.id,r.request_number into v_existing_id,v_existing_number
  from public.orl_requests r
  where ((v_mrn<>'' and orl_private.case_mrn_key(r.mrn,r.patient_source,r.referring_hospital,r.external_mrn)=v_mrn)
    or (v_external_key<>'' and orl_private.case_mrn_key('',r.patient_source,r.referring_hospital,r.external_mrn)=v_external_key))
    and lower(regexp_replace(trim(r.surgery),'\s+',' ','g'))=v_surgery
    and r.status not in('CANCELLED','COMPLETED','REJECTED')
  order by r.created_at desc limit 1;

  if v_existing_id is not null then
    if v_user.role not in('ADMIN','WEBMASTER') or not v_allow_duplicate then
      raise exception 'Duplicate blocked: active request % already has the same MRN and procedure.',v_existing_number;
    end if;
    if v_override_reason='' then raise exception 'An override reason is required for a duplicate request.'; end if;
  end if;

  doctor_name:=coalesce(nullif(trim(p_data->>'doctor'),''),v_user.display_name);
  v_number:='REQ-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.orl_request_number_seq')::text,6,'0');
  insert into public.orl_requests(
    patient_source,referring_hospital,external_mrn,id,request_number,patient_ic,age,age_months,mrn,patient_name,surgery,diagnosis,doctor,
    specialist,sub_specialty,phone,remark,created_by
  ) values(
    coalesce(p_data->>'patient_source','HSB'),coalesce(p_data->>'referring_hospital',''),coalesce(p_data->>'external_mrn',''),p_request_id,v_number,ic,v_age,v_months,trim(coalesce(p_data->>'mrn','')),trim(p_data->>'patient_name'),
    trim(p_data->>'surgery'),trim(p_data->>'diagnosis'),initcap(doctor_name),
    initcap(trim(p_data->>'specialist')),trim(p_data->>'sub_specialty'),trim(p_data->>'phone'),
    coalesce(p_data->>'remark',''),v_user.id
  ) returning id into v_id;

  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(v_user.id,v_user.display_name,v_user.role,'REQUEST_CREATED','REQUEST',v_id::text,'Draft request created');
  if v_existing_id is not null then
    insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(v_user.id,v_user.display_name,v_user.role,'DUPLICATE_OVERRIDE','REQUEST',v_id::text,
      'Override of '||v_existing_number||' | Reason: '||v_override_reason);
  end if;
  return v_id;
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_db_duplicates' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_db_duplicates(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role is distinct from 'WEBMASTER' then
  raise exception 'Webmaster access required.' using errcode='42501';
 end if;
 -- Never fall back to a display mask or report a complete negative scan when
 -- some identities cannot be compared. Key rotation requires reconciliation.
 if exists(
  select 1 from public.orl_requests r
  left join orl_private.request_identity i on i.request_id=r.id
  where (trim(coalesce(r.patient_ic,''))<>'' and i.request_id is null)
   or (i.request_id is not null and (trim(coalesce(r.patient_ic,''))=''
    or i.normalization_version<>1 or octet_length(i.search_hash)<>32))
 ) or (select count(*) from (
  select distinct i.search_key_id,i.normalization_version
  from orl_private.request_identity i join public.orl_requests r on r.id=i.request_id
 ) domains)>1 then
  raise exception 'Unable to verify full IC matches safely. Protected identity data needs review.';
 end if;
 return coalesce((
  with records as (
   select r.id,trim(r.mrn) mrn,orl_private.c1_mask_ic(r.patient_ic) display_ic,r.created_at,
    jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,
     'patient_ic',orl_private.c1_mask_ic(r.patient_ic),'mrn',r.mrn,'surgery',r.surgery,
     'diagnosis',r.diagnosis,'status',r.status,'created_at',r.created_at) payload
   from public.orl_requests r
  ), groups as (
   select 'MRN'::text match_type,r.mrn match_value,count(*) record_count,
    jsonb_agg(r.payload order by r.created_at,r.id) records
   from records r where r.mrn<>'' group by r.mrn having count(*)>1
   union all
   select 'PATIENT IC'::text,min(r.display_ic),count(*),
    jsonb_agg(r.payload order by r.created_at,r.id)
   from records r join orl_private.request_identity i on i.request_id=r.id
   group by i.search_key_id,i.normalization_version,i.search_hash having count(*)>1
  )
  -- No search hash, key ID, encrypted envelope or full identifier leaves SQL.
  select jsonb_agg(to_jsonb(g) order by g.record_count desc,g.match_type,g.match_value,g.records->0->>'id')
  from groups g
 ),'[]'::jsonb);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_read_orl_db_duplicates'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_db_duplicates(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role is distinct from 'WEBMASTER' then
  raise exception 'Webmaster access required.' using errcode='42501';
 end if;
 -- Never fall back to a display mask or report a complete negative scan when
 -- some identities cannot be compared. Key rotation requires reconciliation.
 if exists(
  select 1 from public.orl_requests r
  left join orl_private.request_identity i on i.request_id=r.id
  where (trim(coalesce(r.patient_ic,''))<>'' and i.request_id is null)
   or (i.request_id is not null and (trim(coalesce(r.patient_ic,''))=''
    or i.normalization_version<>1 or octet_length(i.search_hash)<>32))
 ) or (select count(*) from (
  select distinct i.search_key_id,i.normalization_version
  from orl_private.request_identity i join public.orl_requests r on r.id=i.request_id
 ) domains)>1 then
  raise exception 'Unable to verify full IC matches safely. Protected identity data needs review.';
 end if;
 return coalesce((
  with records as (
   select r.id,trim(r.mrn) mrn,orl_private.c1_mask_ic(r.patient_ic) display_ic,r.created_at,
    jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,
     'patient_ic',orl_private.c1_mask_ic(r.patient_ic),'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'surgery',r.surgery,
     'diagnosis',r.diagnosis,'status',r.status,'created_at',r.created_at) payload
   from public.orl_requests r
  ), groups as (
   select 'MRN'::text match_type,r.mrn match_value,count(*) record_count,
    jsonb_agg(r.payload order by r.created_at,r.id) records
   from records r where r.mrn<>'' group by r.mrn having count(*)>1
   union all
   select 'PATIENT IC'::text,min(r.display_ic),count(*),
    jsonb_agg(r.payload order by r.created_at,r.id)
   from records r join orl_private.request_identity i on i.request_id=r.id
   group by i.search_key_id,i.normalization_version,i.search_hash having count(*)>1
  )
  -- No search hash, key ID, encrypted envelope or full identifier leaves SQL.
  select jsonb_agg(to_jsonb(g) order by g.record_count desc,g.match_type,g.match_value,g.records->0->>'id')
  from groups g
 ),'[]'::jsonb);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_get_requests' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_requests(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_user public.orl_users%rowtype;
begin
  v_user:=public.orl_require_session(p_session_token);
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'mrn',r.mrn,'surgery',r.surgery,'doctor',r.doctor,'status',r.status,'created_at',r.created_at,'postpone_count',r.postpone_count,'deletion_status',r.deletion_status,'assigned_slot_id',r.assigned_slot_id,'ot_date',s.ot_date,'requested_ot_date',r.requested_ot_date,'slot_type',sl.slot_type,'slot_number',sl.slot_number) order by r.created_at desc) from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id left join public.orl_ot_sessions s on s.id=sl.session_id where v_user.role<>'STAFF' or r.created_by=v_user.id),'[]'::jsonb);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_read_orl_get_requests'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_requests(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_user public.orl_users%rowtype;
begin
  v_user:=public.orl_require_session(p_session_token);
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'surgery',r.surgery,'doctor',r.doctor,'status',r.status,'created_at',r.created_at,'postpone_count',r.postpone_count,'deletion_status',r.deletion_status,'assigned_slot_id',r.assigned_slot_id,'ot_date',s.ot_date,'requested_ot_date',r.requested_ot_date,'slot_type',sl.slot_type,'slot_number',sl.slot_number) order by r.created_at desc) from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id left join public.orl_ot_sessions s on s.id=sl.session_id where v_user.role<>'STAFF' or r.created_by=v_user.id),'[]'::jsonb);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_schedule' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_schedule(p_session_token uuid, p_year integer, p_month integer)
 RETURNS TABLE(session_id uuid, ot_date date, day_name text, status text, note text, special_title text, holiday_name text, slots jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
begin
  v_user:=public.orl_require_session(p_session_token);
  perform public.orl_prepare_schedule(p_session_token,p_year,p_month);

  return query
  select
    s.id,s.ot_date,s.day_name,
    case when h.id is not null and s.status='ACTIVE' and not s.holiday_override
      then 'HOLIDAY' else s.status end,
    s.note,s.special_title,coalesce(h.title,''),
    coalesce(jsonb_agg(jsonb_build_object(
      'id',sl.id,
      'type',sl.slot_type,
      'number',sl.slot_number,
      'status',sl.status,
      'request_id',sl.request_id,
      'request_status',r.status,
      'deletion_status',r.deletion_status,
      'created_by',r.created_by,
      'created_by_role',creator.role,
      'patient_name',r.patient_name,
      'patient_ic',r.patient_ic,
      'age',coalesce((public.orl_age_parts(r.patient_ic,s.ot_date)->>'years')::integer,r.age),
      'age_months',coalesce((public.orl_age_parts(r.patient_ic,s.ot_date)->>'months')::integer,r.age_months),
      'mrn',r.mrn,
      'surgery',r.surgery,
      'diagnosis',r.diagnosis,
      'doctor',initcap(r.doctor),
      'specialist',initcap(r.specialist),
      'sub_specialty',r.sub_specialty,
      'phone',r.phone,
      'remark',r.remark,
      'postpone_count',r.postpone_count
    ) order by case when sl.slot_type='MAIN' then 0 else 1 end,sl.slot_number),'[]'::jsonb)
  from public.orl_ot_sessions s
  left join public.orl_holidays h on h.holiday_date=s.ot_date and h.is_active
  left join public.orl_ot_slots sl
    on sl.session_id=s.id
  left join public.orl_requests r on r.id=sl.request_id
  left join public.orl_users creator on creator.id=r.created_by
  where extract(year from s.ot_date)=p_year
    and extract(month from s.ot_date)=p_month
  group by s.id,h.id,h.title
  order by s.ot_date;
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_read_schedule'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_schedule(p_session_token uuid, p_year integer, p_month integer)
 RETURNS TABLE(session_id uuid, ot_date date, day_name text, status text, note text, special_title text, holiday_name text, slots jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
begin
  v_user:=public.orl_require_session(p_session_token);
  perform public.orl_prepare_schedule(p_session_token,p_year,p_month);

  return query
  select
    s.id,s.ot_date,s.day_name,
    case when h.id is not null and s.status='ACTIVE' and not s.holiday_override
      then 'HOLIDAY' else s.status end,
    s.note,s.special_title,coalesce(h.title,''),
    coalesce(jsonb_agg(jsonb_build_object(
      'id',sl.id,
      'type',sl.slot_type,
      'number',sl.slot_number,
      'status',sl.status,
      'request_id',sl.request_id,
      'request_status',r.status,
      'deletion_status',r.deletion_status,
      'created_by',r.created_by,
      'created_by_role',creator.role,
      'patient_name',r.patient_name,
      'patient_ic',r.patient_ic,
      'age',coalesce((public.orl_age_parts(r.patient_ic,s.ot_date)->>'years')::integer,r.age),
      'age_months',coalesce((public.orl_age_parts(r.patient_ic,s.ot_date)->>'months')::integer,r.age_months),
      'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,
      'surgery',r.surgery,
      'diagnosis',r.diagnosis,
      'doctor',initcap(r.doctor),
      'specialist',initcap(r.specialist),
      'sub_specialty',r.sub_specialty,
      'phone',r.phone,
      'remark',r.remark,
      'postpone_count',r.postpone_count
    ) order by case when sl.slot_type='MAIN' then 0 else 1 end,sl.slot_number),'[]'::jsonb)
  from public.orl_ot_sessions s
  left join public.orl_holidays h on h.holiday_date=s.ot_date and h.is_active
  left join public.orl_ot_slots sl
    on sl.session_id=s.id
  left join public.orl_requests r on r.id=sl.request_id
  left join public.orl_users creator on creator.id=r.created_by
  where extract(year from s.ot_date)=p_year
    and extract(month from s.ot_date)=p_month
  group by s.id,h.id,h.title
  order by s.ot_date;
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='past_case_record' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.past_case_record(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select orl_private.c6_redact_json(jsonb_build_object(
  'patient_name',r.patient_name,'mrn',r.mrn,'patient_ic',orl_private.c1_mask_ic(r.patient_ic),
  'age',r.age,'age_months',r.age_months,'diagnosis',r.diagnosis,'is_cancer',r.is_cancer,'surgery',r.surgery,
  'doctor',r.doctor,'specialist',r.specialist,'sub_specialty',r.sub_specialty,
  'phone',r.phone,'remark',r.remark)) from public.orl_requests r where r.id=p_request_id
$function$
$baseline$) then raise exception '087 baseline differs: orl_private.past_case_record'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.past_case_record(p_request_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select orl_private.c6_redact_json(jsonb_build_object(
  'patient_name',r.patient_name,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'patient_ic',orl_private.c1_mask_ic(r.patient_ic),
  'age',r.age,'age_months',r.age_months,'diagnosis',r.diagnosis,'is_cancer',r.is_cancer,'surgery',r.surgery,
  'doctor',r.doctor,'specialist',r.specialist,'sub_specialty',r.sub_specialty,
  'phone',r.phone,'remark',r.remark)) from public.orl_requests r where r.id=p_request_id
$function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_edit_scheduled_request_checked' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_edit_scheduled_request_checked(p_session_token uuid, p_slot_id uuid, p_data jsonb, p_action text, p_expected_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
  v_slot public.orl_ot_slots%rowtype;
  v_req public.orl_requests%rowtype;
  act text:=upper(p_action); reason text; v_age integer; calculated_age integer; new_ic text; v_months integer; parts jsonb;
begin
  v_user:=public.orl_require_session(p_session_token);
  if act is null or act not in('CONFIRM','POSTPONE','CANCEL') then raise exception 'Invalid status action.'; end if;
  perform 1 from public.orl_ot_slots
  where session_id=(select session_id from public.orl_ot_slots where id=p_slot_id)
  order by id for update;
  select * into v_slot from public.orl_ot_slots where id=p_slot_id for update;
  if p_expected_request_id is null or v_slot.request_id is distinct from p_expected_request_id then
    raise exception 'The selected OT patient has changed. Refresh the schedule and select again.';
  end if;
  if not found or v_slot.request_id is null then raise exception 'Assigned request not found.'; end if;
  select * into v_req from public.orl_requests where id=v_slot.request_id for update;
  if not found then raise exception 'Assigned request not found.'; end if;
  if v_req.status='COMPLETED' then raise exception 'Completed operations are read-only.'; end if;
  if v_req.ot_hold and act='CANCEL' then raise exception 'Remove OT Hold before cancelling this booking.'; end if;
  if v_req.assigned_slot_id is distinct from v_slot.id or v_req.status='CANCELLED' then
    raise exception 'OT slot links are inconsistent. No changes applied; contact Admin.';
  end if;
  if v_user.role='STAFF' and v_req.created_by is distinct from v_user.id and act<>'CANCEL' then raise exception 'You do not have access.'; end if;

  if v_user.role='STAFF' then
    -- Cancellation requests must not double as edits to clinical details.
    if act<>'CANCEL' then
    update public.orl_requests set
      surgery=coalesce(nullif(trim(p_data->>'surgery'),''),surgery),
      diagnosis=coalesce(nullif(trim(p_data->>'diagnosis'),''),diagnosis),updated_at=now()
    where id=v_req.id;
    end if;
  else
    new_ic:=coalesce(p_data->>'patient_ic',v_req.patient_ic);
    begin v_age:=coalesce(nullif(trim(p_data->>'age'),'')::integer,v_req.age);
    exception when invalid_text_representation then raise exception 'Age must be a whole number.';
    end;
    v_months:=case when p_data ? 'age_months' then public.orl_valid_age_months(p_data->>'age_months') else v_req.age_months end;
    parts:=public.orl_age_parts(new_ic,current_date);
    if parts is not null then v_age:=(parts->>'years')::integer; v_months:=(parts->>'months')::integer; end if;
    if v_age is null or v_age not between 0 and 130 then raise exception 'Enter an age between 0 and 130.'; end if;
    update public.orl_requests set
      patient_ic=new_ic,age=v_age,age_months=v_months,mrn=coalesce(p_data->>'mrn',mrn),
      patient_name=coalesce(p_data->>'patient_name',patient_name),
      surgery=coalesce(p_data->>'surgery',surgery),diagnosis=coalesce(p_data->>'diagnosis',diagnosis),
      doctor=initcap(coalesce(p_data->>'doctor',doctor)),specialist=initcap(coalesce(p_data->>'specialist',specialist)),
      sub_specialty=coalesce(p_data->>'sub_specialty',sub_specialty),phone=coalesce(p_data->>'phone',phone),
      remark=coalesce(p_data->>'remark',remark),updated_at=now()
    where id=v_req.id;
  end if;

  if act='CANCEL' and v_user.role='STAFF' then
    if v_req.deletion_status='PENDING' then raise exception 'A cancellation request is already pending review.'; end if;
    reason:=coalesce(nullif(trim(p_data->>'cancel_reason'),''),'Cancellation requested by Staff');
    update public.orl_requests set deletion_status='PENDING',deletion_reason=reason,
      deletion_requested_by=v_user.id,deletion_requested_at=now(),updated_at=now()
    where id=v_req.id;
    insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(v_user.id,v_user.display_name,v_user.role,'STAFF_CANCELLATION_REQUESTED','REQUEST',v_req.id::text,reason);
    return;
  end if;
  if act='CONFIRM' and v_user.role in('ADMIN','WEBMASTER') then
    update public.orl_requests set status='SCHEDULED',updated_at=now() where id=v_req.id;
    update public.orl_ot_slots set status='CONFIRMED',updated_by=v_user.id,updated_at=now() where id=p_slot_id;
  elsif act='CANCEL' then
    reason:=coalesce(nullif(trim(p_data->>'cancel_reason'),''),nullif(trim(p_data->>'remark'),''),'Cancelled by '||v_user.display_name);
    update public.orl_requests set status='CANCELLED',assigned_slot_id=null,
      deletion_status='APPROVED',deletion_reason=reason,deletion_requested_by=v_user.id,
      deletion_requested_at=now(),updated_at=now() where id=v_req.id;
    update public.orl_ot_slots set request_id=null,status='AVAILABLE',updated_by=v_user.id,updated_at=now() where id=p_slot_id;
    if v_slot.slot_type='MAIN' then perform public.orl_compact_main(v_slot.session_id,v_user.id); end if;
  end if;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(v_user.id,v_user.display_name,v_user.role,'SLOT_EDIT_'||act,'REQUEST',v_req.id::text,
    case when act='CANCEL' then 'Patient cancelled by Admin/Webmaster; OT slot released; cancellation record retained'
         when v_user.role='STAFF' then 'Staff updated Surgery / Procedure and Diagnosis'
         else 'Patient details updated' end);
end $function$
$baseline$) then raise exception '087 baseline differs: public.orl_edit_scheduled_request_checked'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_edit_scheduled_request_checked(p_session_token uuid, p_slot_id uuid, p_data jsonb, p_action text, p_expected_request_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
  v_slot public.orl_ot_slots%rowtype;
  v_req public.orl_requests%rowtype;
  act text:=upper(p_action); reason text; v_age integer; calculated_age integer; new_ic text; v_months integer; parts jsonb;
begin
  v_user:=public.orl_require_session(p_session_token);
  if act is null or act not in('CONFIRM','POSTPONE','CANCEL') then raise exception 'Invalid status action.'; end if;
  perform 1 from public.orl_ot_slots
  where session_id=(select session_id from public.orl_ot_slots where id=p_slot_id)
  order by id for update;
  select * into v_slot from public.orl_ot_slots where id=p_slot_id for update;
  if p_expected_request_id is null or v_slot.request_id is distinct from p_expected_request_id then
    raise exception 'The selected OT patient has changed. Refresh the schedule and select again.';
  end if;
  if not found or v_slot.request_id is null then raise exception 'Assigned request not found.'; end if;
  select * into v_req from public.orl_requests where id=v_slot.request_id for update;
  if not found then raise exception 'Assigned request not found.'; end if;
  if v_req.status='COMPLETED' then raise exception 'Completed operations are read-only.'; end if;
  if v_req.ot_hold and act='CANCEL' then raise exception 'Remove OT Hold before cancelling this booking.'; end if;
  if v_req.assigned_slot_id is distinct from v_slot.id or v_req.status='CANCELLED' then
    raise exception 'OT slot links are inconsistent. No changes applied; contact Admin.';
  end if;
  if v_user.role='STAFF' and v_req.created_by is distinct from v_user.id and act<>'CANCEL' then raise exception 'You do not have access.'; end if;

  if v_user.role='STAFF' then
    -- Cancellation requests must not double as edits to clinical details.
    if act<>'CANCEL' then
    update public.orl_requests set
      surgery=coalesce(nullif(trim(p_data->>'surgery'),''),surgery),
      diagnosis=coalesce(nullif(trim(p_data->>'diagnosis'),''),diagnosis),updated_at=now()
    where id=v_req.id;
    end if;
  else
    new_ic:=coalesce(p_data->>'patient_ic',v_req.patient_ic);
    begin v_age:=coalesce(nullif(trim(p_data->>'age'),'')::integer,v_req.age);
    exception when invalid_text_representation then raise exception 'Age must be a whole number.';
    end;
    v_months:=case when p_data ? 'age_months' then public.orl_valid_age_months(p_data->>'age_months') else v_req.age_months end;
    parts:=public.orl_age_parts(new_ic,current_date);
    if parts is not null then v_age:=(parts->>'years')::integer; v_months:=(parts->>'months')::integer; end if;
    if v_age is null or v_age not between 0 and 130 then raise exception 'Enter an age between 0 and 130.'; end if;
    update public.orl_requests set
      patient_source=coalesce(p_data->>'patient_source',patient_source),referring_hospital=coalesce(p_data->>'referring_hospital',referring_hospital),external_mrn=coalesce(p_data->>'external_mrn',external_mrn),patient_ic=new_ic,age=v_age,age_months=v_months,mrn=coalesce(p_data->>'mrn',mrn),
      patient_name=coalesce(p_data->>'patient_name',patient_name),
      surgery=coalesce(p_data->>'surgery',surgery),diagnosis=coalesce(p_data->>'diagnosis',diagnosis),
      doctor=initcap(coalesce(p_data->>'doctor',doctor)),specialist=initcap(coalesce(p_data->>'specialist',specialist)),
      sub_specialty=coalesce(p_data->>'sub_specialty',sub_specialty),phone=coalesce(p_data->>'phone',phone),
      remark=coalesce(p_data->>'remark',remark),updated_at=now()
    where id=v_req.id;
  end if;

  if act='CANCEL' and v_user.role='STAFF' then
    if v_req.deletion_status='PENDING' then raise exception 'A cancellation request is already pending review.'; end if;
    reason:=coalesce(nullif(trim(p_data->>'cancel_reason'),''),'Cancellation requested by Staff');
    update public.orl_requests set deletion_status='PENDING',deletion_reason=reason,
      deletion_requested_by=v_user.id,deletion_requested_at=now(),updated_at=now()
    where id=v_req.id;
    insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(v_user.id,v_user.display_name,v_user.role,'STAFF_CANCELLATION_REQUESTED','REQUEST',v_req.id::text,reason);
    return;
  end if;
  if act='CONFIRM' and v_user.role in('ADMIN','WEBMASTER') then
    update public.orl_requests set status='SCHEDULED',updated_at=now() where id=v_req.id;
    update public.orl_ot_slots set status='CONFIRMED',updated_by=v_user.id,updated_at=now() where id=p_slot_id;
  elsif act='CANCEL' then
    reason:=coalesce(nullif(trim(p_data->>'cancel_reason'),''),nullif(trim(p_data->>'remark'),''),'Cancelled by '||v_user.display_name);
    update public.orl_requests set status='CANCELLED',assigned_slot_id=null,
      deletion_status='APPROVED',deletion_reason=reason,deletion_requested_by=v_user.id,
      deletion_requested_at=now(),updated_at=now() where id=v_req.id;
    update public.orl_ot_slots set request_id=null,status='AVAILABLE',updated_by=v_user.id,updated_at=now() where id=p_slot_id;
    if v_slot.slot_type='MAIN' then perform public.orl_compact_main(v_slot.session_id,v_user.id); end if;
  end if;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(v_user.id,v_user.display_name,v_user.role,'SLOT_EDIT_'||act,'REQUEST',v_req.id::text,
    case when act='CANCEL' then 'Patient cancelled by Admin/Webmaster; OT slot released; cancellation record retained'
         when v_user.role='STAFF' then 'Staff updated Surgery / Procedure and Diagnosis'
         else 'Patient details updated' end);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_ic_c1_create' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_ic_c1_create(p_session_token uuid, p_request_id uuid, p_data jsonb, p_envelope jsonb, p_search jsonb, p_generation uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;raw text;display text;parts jsonb;result uuid;
begin
  u:=public.orl_require_session(p_session_token);
  if p_request_id is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid input.'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('orl_ic_restore_generation',0));
  if p_generation is distinct from(select generation from orl_private.c1_restore_generation where singleton)
    then raise exception 'Restore changed the save generation. Resolve the previous attempt.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('orl_ic_create:'||p_request_id::text,0));
  insert into orl_private.c1_creation_receipts(request_id,owner_id,outcome) values(p_request_id,u.id,'CREATED');
  raw:=trim(coalesce(p_data->>'patient_ic',''));
  if raw='' then
    if p_envelope is not null or p_search is not null then raise exception 'Unexpected identity.'; end if;
    display:='';
  else
    if length(raw)>128 or raw~'[^ -~]' or raw!~'[A-Za-z0-9]'
       or jsonb_typeof(p_envelope) is distinct from 'object' or jsonb_typeof(p_search) is distinct from 'object'
       or p_envelope->'version' is distinct from '1'::jsonb or p_search->'normalization_version' is distinct from '1'::jsonb
      then raise exception 'Invalid identity envelope.'; end if;
    display:=orl_private.c1_mask_ic(raw);parts:=public.orl_age_parts(raw,current_date);
    if parts is not null then p_data:=p_data||jsonb_build_object('age',parts->>'years','age_months',parts->>'months'); end if;
  end if;
  p_data:=jsonb_set(p_data,'{patient_ic}',to_jsonb(display));
  result:=orl_private.c1_create_core(p_session_token,p_request_id,p_data);
  if raw<>'' then perform orl_private.c1_store_identity(result,raw,p_envelope,p_search); end if;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(u.id,u.display_name,u.role,'IC_ENCRYPTED_CREATED','REQUEST',result::text,
      case when raw='' then 'Optional IC absent' else 'Encrypted identity saved; operational value masked' end);
  return result;
end $function$
$baseline$) then raise exception '087 baseline differs: public.orl_ic_c1_create'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_ic_c1_create(p_session_token uuid, p_request_id uuid, p_data jsonb, p_envelope jsonb, p_search jsonb, p_generation uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;raw text;display text;parts jsonb;result uuid;
begin
  u:=public.orl_require_session(p_session_token);
  if p_request_id is null or jsonb_typeof(p_data) is distinct from 'object' then raise exception 'Invalid input.'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('orl_ic_restore_generation',0));
  if p_generation is distinct from(select generation from orl_private.c1_restore_generation where singleton)
    then raise exception 'Restore changed the save generation. Resolve the previous attempt.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('orl_ic_create:'||p_request_id::text,0));
  insert into orl_private.c1_creation_receipts(request_id,owner_id,outcome) values(p_request_id,u.id,'CREATED');
  raw:=trim(coalesce(p_data->>'patient_ic',''));
  if raw='' then
    if p_envelope is not null or p_search is not null then raise exception 'Unexpected identity.'; end if;
    display:='';
  else
    if length(raw)>128 or raw~'[^ -~]' or raw!~'[A-Za-z0-9]'
       or jsonb_typeof(p_envelope) is distinct from 'object' or jsonb_typeof(p_search) is distinct from 'object'
       or p_envelope->'version' is distinct from '1'::jsonb or p_search->'normalization_version' is distinct from '1'::jsonb
      then raise exception 'Invalid identity envelope.'; end if;
    display:=orl_private.c1_mask_ic(raw);parts:=public.orl_age_parts(raw,current_date);
    if parts is not null then p_data:=p_data||jsonb_build_object('age',parts->>'years','age_months',parts->>'months'); end if;
  end if;
  if raw<>'' then
    perform pg_advisory_xact_lock(hashtextextended('external-case:'||(p_search->>'hash'),0));
    if exists(select 1 from public.orl_requests r join orl_private.request_identity i on i.request_id=r.id
      where i.search_key_id=p_search->>'key_id' and i.search_hash=decode(p_search->>'hash','base64') and i.normalization_version=1
      and lower(regexp_replace(btrim(r.surgery),'\s+',' ','g'))=lower(regexp_replace(btrim(p_data->>'surgery'),'\s+',' ','g'))
      and (r.patient_source='EXTERNAL' or coalesce(p_data->>'patient_source','HSB')='EXTERNAL')
      and r.status not in('CANCELLED','COMPLETED','REJECTED')) then
      raise exception 'Duplicate blocked: this identity already has an active request for the procedure.';
    end if;
  end if;
  p_data:=jsonb_set(p_data,'{patient_ic}',to_jsonb(display));
  result:=orl_private.c1_create_core(p_session_token,p_request_id,p_data);
  if raw<>'' then perform orl_private.c1_store_identity(result,raw,p_envelope,p_search); end if;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(u.id,u.display_name,u.role,'IC_ENCRYPTED_CREATED','REQUEST',result::text,
      case when raw='' then 'Optional IC absent' else 'Encrypted identity saved; operational value masked' end);
  return result;
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_db_cancelled' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_db_cancelled(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype;
begin
  u:=public.orl_require_session(p_session_token); if u.role<>'WEBMASTER' then raise exception 'Webmaster access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_ic',r.patient_ic,'mrn',r.mrn,'surgery',r.surgery,'diagnosis',r.diagnosis,'cancelled_at',r.updated_at,'created_at',r.created_at,'postpone_count',r.postpone_count) order by r.updated_at desc) from public.orl_requests r where r.status='CANCELLED'),'[]'::jsonb);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_read_orl_db_cancelled'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_db_cancelled(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype;
begin
  u:=public.orl_require_session(p_session_token); if u.role<>'WEBMASTER' then raise exception 'Webmaster access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_ic',r.patient_ic,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'surgery',r.surgery,'diagnosis',r.diagnosis,'cancelled_at',r.updated_at,'created_at',r.created_at,'postpone_count',r.postpone_count) order by r.updated_at desc) from public.orl_requests r where r.status='CANCELLED'),'[]'::jsonb);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_db_find_patient' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_db_find_patient(p_session_token uuid, p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; q text:=trim(coalesce(p_query,''));
begin
  u:=public.orl_require_session(p_session_token); if u.role<>'WEBMASTER' then raise exception 'Webmaster access required.'; end if;
  if length(q)<2 then raise exception 'Enter at least 2 characters.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_ic',r.patient_ic,'mrn',r.mrn,'surgery',r.surgery,'diagnosis',r.diagnosis,'status',r.status,'postpone_count',r.postpone_count,'created_at',r.created_at,'ot_date',s.ot_date,'slot_type',sl.slot_type,'slot_number',sl.slot_number) order by r.created_at desc) from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id left join public.orl_ot_sessions s on s.id=sl.session_id where r.mrn ilike '%'||q||'%' or r.patient_ic ilike '%'||q||'%' or r.patient_name ilike '%'||q||'%' or r.request_number ilike '%'||q||'%'),'[]'::jsonb);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_read_orl_db_find_patient'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_db_find_patient(p_session_token uuid, p_query text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; q text:=trim(coalesce(p_query,''));
begin
  u:=public.orl_require_session(p_session_token); if u.role<>'WEBMASTER' then raise exception 'Webmaster access required.'; end if;
  if length(q)<2 then raise exception 'Enter at least 2 characters.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_ic',r.patient_ic,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'surgery',r.surgery,'diagnosis',r.diagnosis,'status',r.status,'postpone_count',r.postpone_count,'created_at',r.created_at,'ot_date',s.ot_date,'slot_type',sl.slot_type,'slot_number',sl.slot_number) order by r.created_at desc) from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id left join public.orl_ot_sessions s on s.id=sl.session_id where r.mrn ilike '%'||q||'%' or (r.patient_source='EXTERNAL' and r.external_mrn ilike '%'||q||'%') or r.patient_ic ilike '%'||q||'%' or r.patient_name ilike '%'||q||'%' or r.request_number ilike '%'||q||'%'),'[]'::jsonb);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_get_postponed' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_postponed(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_user public.orl_users%rowtype;
begin
  v_user:=public.orl_require_session(p_session_token); if v_user.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_ic',r.patient_ic,'mrn',r.mrn,'surgery',r.surgery,'diagnosis',r.diagnosis,'sub_specialty',r.sub_specialty,'doctor',r.doctor,'specialist',r.specialist,'status',r.status,'postpone_count',r.postpone_count,'history',r.postpone_history,'first_postponed',r.postpone_history->0->>'date','last_postponed',r.postpone_history->(jsonb_array_length(r.postpone_history)-1)->>'date') order by r.postpone_history->0->>'date') from public.orl_requests r where r.postpone_count>0),'[]'::jsonb);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_private.c1_read_orl_get_postponed'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_postponed(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare v_user public.orl_users%rowtype;
begin
  v_user:=public.orl_require_session(p_session_token); if v_user.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_ic',r.patient_ic,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'surgery',r.surgery,'diagnosis',r.diagnosis,'sub_specialty',r.sub_specialty,'doctor',r.doctor,'specialist',r.specialist,'status',r.status,'postpone_count',r.postpone_count,'history',r.postpone_history,'first_postponed',r.postpone_history->0->>'date','last_postponed',r.postpone_history->(jsonb_array_length(r.postpone_history)-1)->>'date') order by r.postpone_history->0->>'date') from public.orl_requests r where r.postpone_count>0),'[]'::jsonb);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_db_import_locked' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_db_import_locked(p_session_token uuid, p_password text, p_backup jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  u public.orl_users%rowtype; item jsonb; mapped_user uuid; mapped_reviewer uuid; mapped_deleter uuid; mapped_holder uuid; mapped_completer uuid; booking_name text; section_name text;
  h public.orl_holidays%rowtype; s public.orl_ot_sessions%rowtype;
  r public.orl_requests%rowtype; sl public.orl_ot_slots%rowtype; a public.orl_audit_log%rowtype;
  request_total integer:=0; slot_total integer:=0; audit_total integer:=0; max_seq bigint:=0;
begin
  if not pg_try_advisory_xact_lock(hashtext('orl_db_import')) then
    raise exception 'Restore is already running. Do not queue another Restore.';
  end if;
  u:=public.orl_require_webmaster_password(p_session_token,p_password);
  if jsonb_typeof(p_backup) is distinct from 'object'
     or (p_backup->>'format') is distinct from 'ORLOMS_BACKUP'
     or (p_backup->'version') is distinct from '1'::jsonb then
    raise exception 'Invalid or unsupported ORL backup file.';
  end if;
  -- Every section emitted by the version-1 exporter must be present.
  -- Missing JSON keys yield SQL NULL, so use IS DISTINCT FROM (not <>).
  foreach section_name in array array['users','settings','holidays','ot_sessions','requests','ot_slots','audit_log'] loop
    if jsonb_typeof(p_backup->section_name) is distinct from 'array' then
      raise exception 'Backup file is incomplete: % must be an array.',section_name;
    end if;
    if exists(select 1 from jsonb_array_elements(p_backup->section_name) entry
              where jsonb_typeof(entry) is distinct from 'object') then
      raise exception 'Backup file is invalid: % entries must be objects.',section_name;
    end if;
  end loop;
  if length(p_backup::text)>104857600 then raise exception 'Backup exceeds the 100 MB restore limit.'; end if;
  -- Refuse to overlap any active transaction touching operational tables.
  begin
    lock table public.orl_users,public.orl_sessions,public.orl_settings,public.orl_holidays,
      public.orl_ot_sessions,public.orl_requests,public.orl_ot_slots,public.orl_audit_log
      in access exclusive mode nowait;
  exception when lock_not_available then
    raise exception 'System is busy. Restore was not started. Ask users to finish their actions first.';
  end;
  if exists (
    select 1 from jsonb_to_recordset(p_backup->'requests') as br(id uuid,assigned_slot_id uuid)
    left join jsonb_to_recordset(p_backup->'ot_slots') as bs(id uuid,request_id uuid) on bs.id=br.assigned_slot_id
    where br.assigned_slot_id is not null and (bs.id is null or bs.request_id is distinct from br.id)
  ) or exists (
    select 1 from jsonb_to_recordset(p_backup->'ot_slots') as bs(id uuid,request_id uuid)
    left join jsonb_to_recordset(p_backup->'requests') as br(id uuid,assigned_slot_id uuid) on br.id=bs.request_id
    where bs.request_id is not null and (br.id is null or br.assigned_slot_id is distinct from bs.id)
  ) then raise exception 'Backup slot/request links are inconsistent. No data changed.'; end if;

  -- Older v3 backups omit lifecycle fields. New metadata must describe a valid linked episode.
  if exists(select 1 from jsonb_array_elements(p_backup->'requests') br where
    (br ? 'ot_hold' and jsonb_typeof(br->'ot_hold') is distinct from 'boolean')
    or (coalesce((br->>'ot_hold')::boolean,false) and (
      br->>'status' not in('SCHEDULED','CONFIRMED') or coalesce(br->>'deletion_status','')<>''
      or nullif(br->>'ot_hold_at','') is null or coalesce(br->>'ot_hold_reason','') !~ '[^[:space:]]'
      or not exists(select 1 from jsonb_array_elements(p_backup->'ot_slots') bs
        where bs->>'id'=br->>'assigned_slot_id' and bs->>'request_id'=br->>'id' and bs->>'status' in('RESERVED','CONFIRMED'))))
    or (nullif(br->>'completed_at','') is not null and (br->>'status' is distinct from 'COMPLETED'
      or not exists(select 1 from jsonb_array_elements(p_backup->'ot_slots') bs
        where bs->>'id'=br->>'assigned_slot_id' and bs->>'request_id'=br->>'id' and bs->>'status' in('RESERVED','CONFIRMED'))))) then
    raise exception 'Backup lifecycle metadata or slot links are inconsistent. No data changed.';
  end if;

  -- Reject malformed new note metadata before replacing any stored record.
  if exists(select 1 from jsonb_array_elements(p_backup->'ot_sessions') bs where
    (bs ? 'day_note' and (jsonb_typeof(bs->'day_note') is distinct from 'string'
      or length(bs->>'day_note')>500 or (bs->>'day_note') ~ E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'))
    or (bs ? 'day_note_revision' and (jsonb_typeof(bs->'day_note_revision') is distinct from 'number'
      or (bs->>'day_note_revision') !~ '^[0-9]+$'
      or length(bs->>'day_note_revision')>16
      or (bs->>'day_note_revision')::numeric>9007199254740991))) then
    raise exception 'Backup Day Note metadata is invalid. No data changed.';
  end if;

  if exists(select 1 from jsonb_array_elements(p_backup->'requests') br
   where br ? 'is_cancer' and jsonb_typeof(br->'is_cancer') is distinct from 'boolean') then
   raise exception 'Backup Cancer case marker must be true or false. No data changed.';
  end if;
  delete from public.orl_ot_slots where true;
  delete from public.orl_requests where true;
  delete from public.orl_holidays where true;
  delete from public.orl_ot_sessions where true;
  delete from public.orl_audit_log where true;
  delete from public.orl_settings where true;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'settings','[]'::jsonb)) loop
    insert into public.orl_settings(setting_key,setting_value,updated_at)
    values(item->>'setting_key',item->>'setting_value',coalesce((item->>'updated_at')::timestamptz,now()));
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'holidays','[]'::jsonb)) loop
    h:=jsonb_populate_record(null::public.orl_holidays,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=h.created_by limit 1;
    insert into public.orl_holidays(id,holiday_date,title,description,is_active,created_by,created_at,updated_at)
    values(h.id,h.holiday_date,h.title,h.description,h.is_active,mapped_user,h.created_at,h.updated_at);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'ot_sessions','[]'::jsonb)) loop
    s:=jsonb_populate_record(null::public.orl_ot_sessions,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=s.updated_by limit 1;
    insert into public.orl_ot_sessions(day_note,day_note_revision,id,ot_date,day_name,status,note,special_title,holiday_override,updated_by,created_at,updated_at)
    values(orl_private.c1_redact_text(coalesce(s.day_note,'')),coalesce(s.day_note_revision,0),s.id,s.ot_date,s.day_name,s.status,s.note,s.special_title,coalesce(s.holiday_override,false),mapped_user,s.created_at,s.updated_at);
  end loop;

  for item in select * from jsonb_array_elements(p_backup->'requests') loop
    r:=jsonb_populate_record(null::public.orl_requests,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=r.created_by limit 1;
    select cu.id into mapped_reviewer from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.reviewed_by limit 1;
    select cu.id into mapped_deleter from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.deletion_requested_by limit 1;
    select cu.id into mapped_holder from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.ot_hold_by limit 1;
    select cu.id into mapped_completer from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.completed_by limit 1;
    -- Never substitute the editable Doctor field for the original submitter.
    booking_name:=coalesce(nullif(trim(item->>'booked_by_name'),''),
      (select nullif(trim(ba->>'user_name'),'') from jsonb_array_elements(p_backup->'audit_log') ba
       where ba->>'record_type'='REQUEST' and ba->>'record_id'=r.id::text and ba->>'action'='REQUEST_CREATED'
         and nullif(trim(ba->>'user_name'),'') is not null
       order by (ba->>'occurred_at')::timestamptz limit 1),
      (select nullif(trim(bu->>'display_name'),'') from jsonb_array_elements(p_backup->'users') bu
       where bu->>'id'=r.created_by::text limit 1),'');
    insert into public.orl_requests(requested_ot_date,is_cancer,ot_hold,ot_hold_reason,ot_hold_at,ot_hold_by,completed_at,completed_by,booked_by_name,id,request_number,patient_ic,age,age_months,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,remark,status,confirmed_at,reviewed_by,reviewed_at,review_note,requested_year,requested_month,postpone_count,postpone_history,deletion_status,deletion_reason,deletion_requested_by,deletion_requested_at,created_by,created_at,updated_at,assigned_slot_id)
    values(r.requested_ot_date,coalesce(r.is_cancer,false),coalesce(r.ot_hold,false),orl_private.c1_redact_text(coalesce(r.ot_hold_reason,'')),r.ot_hold_at,mapped_holder,
      r.completed_at,mapped_completer,booking_name,r.id,r.request_number,r.patient_ic,r.age,r.age_months,r.mrn,r.patient_name,r.surgery,r.diagnosis,r.doctor,r.specialist,r.sub_specialty,r.phone,r.remark,r.status,r.confirmed_at,mapped_reviewer,r.reviewed_at,r.review_note,r.requested_year,r.requested_month,r.postpone_count,r.postpone_history,r.deletion_status,r.deletion_reason,mapped_deleter,r.deletion_requested_at,mapped_user,r.created_at,r.updated_at,null);
    request_total:=request_total+1;
  end loop;

  for item in select * from jsonb_array_elements(p_backup->'ot_slots') loop
    sl:=jsonb_populate_record(null::public.orl_ot_slots,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=sl.updated_by limit 1;
    insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status,updated_by,created_at,updated_at)
    values(sl.id,sl.session_id,sl.slot_type,sl.slot_number,sl.request_id,sl.status,mapped_user,sl.created_at,sl.updated_at);
    slot_total:=slot_total+1;
  end loop;

  for item in select * from jsonb_array_elements(p_backup->'requests') loop
    r:=jsonb_populate_record(null::public.orl_requests,item);
    update public.orl_requests set assigned_slot_id=r.assigned_slot_id where id=r.id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'audit_log','[]'::jsonb)) loop
    a:=jsonb_populate_record(null::public.orl_audit_log,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=a.user_id limit 1;
    insert into public.orl_audit_log(occurred_at,user_id,user_name,user_role,action,record_type,record_id,details)
    values(a.occurred_at,mapped_user,a.user_name,a.user_role,a.action,a.record_type,a.record_id,a.details);
    audit_total:=audit_total+1;
  end loop;

  select coalesce(max((regexp_match(request_number,'([0-9]+)$'))[1]::bigint),0) into max_seq from public.orl_requests;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,details)
  values(u.id,u.display_name,u.role,'DATABASE_BACKUP_IMPORTED','DATABASE',request_total||' requests and '||slot_total||' slots restored');
  -- Never rewind: setval itself does not roll back. A harmless gap is safer.
  perform setval('public.orl_request_number_seq',greatest(max_seq,(select last_value from public.orl_request_number_seq),1),true);
  return jsonb_build_object('status','COMPLETED','requests',request_total,'slots',slot_total,'audit',audit_total);
end $function$
$baseline$) then raise exception '087 baseline differs: public.orl_db_import_locked'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_db_import_locked(p_session_token uuid, p_password text, p_backup jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  u public.orl_users%rowtype; item jsonb; mapped_user uuid; mapped_reviewer uuid; mapped_deleter uuid; mapped_holder uuid; mapped_completer uuid; booking_name text; section_name text;
  h public.orl_holidays%rowtype; s public.orl_ot_sessions%rowtype;
  r public.orl_requests%rowtype; sl public.orl_ot_slots%rowtype; a public.orl_audit_log%rowtype;
  request_total integer:=0; slot_total integer:=0; audit_total integer:=0; max_seq bigint:=0;
begin
  if not pg_try_advisory_xact_lock(hashtext('orl_db_import')) then
    raise exception 'Restore is already running. Do not queue another Restore.';
  end if;
  u:=public.orl_require_webmaster_password(p_session_token,p_password);
  if jsonb_typeof(p_backup) is distinct from 'object'
     or (p_backup->>'format') is distinct from 'ORLOMS_BACKUP'
     or (p_backup->'version') is distinct from '1'::jsonb then
    raise exception 'Invalid or unsupported ORL backup file.';
  end if;
  -- Every section emitted by the version-1 exporter must be present.
  -- Missing JSON keys yield SQL NULL, so use IS DISTINCT FROM (not <>).
  foreach section_name in array array['users','settings','holidays','ot_sessions','requests','ot_slots','audit_log'] loop
    if jsonb_typeof(p_backup->section_name) is distinct from 'array' then
      raise exception 'Backup file is incomplete: % must be an array.',section_name;
    end if;
    if exists(select 1 from jsonb_array_elements(p_backup->section_name) entry
              where jsonb_typeof(entry) is distinct from 'object') then
      raise exception 'Backup file is invalid: % entries must be objects.',section_name;
    end if;
  end loop;
  if length(p_backup::text)>104857600 then raise exception 'Backup exceeds the 100 MB restore limit.'; end if;
  -- Refuse to overlap any active transaction touching operational tables.
  begin
    lock table public.orl_users,public.orl_sessions,public.orl_settings,public.orl_holidays,
      public.orl_ot_sessions,public.orl_requests,public.orl_ot_slots,public.orl_audit_log
      in access exclusive mode nowait;
  exception when lock_not_available then
    raise exception 'System is busy. Restore was not started. Ask users to finish their actions first.';
  end;
  if exists (
    select 1 from jsonb_to_recordset(p_backup->'requests') as br(id uuid,assigned_slot_id uuid)
    left join jsonb_to_recordset(p_backup->'ot_slots') as bs(id uuid,request_id uuid) on bs.id=br.assigned_slot_id
    where br.assigned_slot_id is not null and (bs.id is null or bs.request_id is distinct from br.id)
  ) or exists (
    select 1 from jsonb_to_recordset(p_backup->'ot_slots') as bs(id uuid,request_id uuid)
    left join jsonb_to_recordset(p_backup->'requests') as br(id uuid,assigned_slot_id uuid) on br.id=bs.request_id
    where bs.request_id is not null and (br.id is null or br.assigned_slot_id is distinct from bs.id)
  ) then raise exception 'Backup slot/request links are inconsistent. No data changed.'; end if;

  -- Older v3 backups omit lifecycle fields. New metadata must describe a valid linked episode.
  if exists(select 1 from jsonb_array_elements(p_backup->'requests') br where
    (br ? 'ot_hold' and jsonb_typeof(br->'ot_hold') is distinct from 'boolean')
    or (coalesce((br->>'ot_hold')::boolean,false) and (
      br->>'status' not in('SCHEDULED','CONFIRMED') or coalesce(br->>'deletion_status','')<>''
      or nullif(br->>'ot_hold_at','') is null or coalesce(br->>'ot_hold_reason','') !~ '[^[:space:]]'
      or not exists(select 1 from jsonb_array_elements(p_backup->'ot_slots') bs
        where bs->>'id'=br->>'assigned_slot_id' and bs->>'request_id'=br->>'id' and bs->>'status' in('RESERVED','CONFIRMED'))))
    or (nullif(br->>'completed_at','') is not null and (br->>'status' is distinct from 'COMPLETED'
      or not exists(select 1 from jsonb_array_elements(p_backup->'ot_slots') bs
        where bs->>'id'=br->>'assigned_slot_id' and bs->>'request_id'=br->>'id' and bs->>'status' in('RESERVED','CONFIRMED'))))) then
    raise exception 'Backup lifecycle metadata or slot links are inconsistent. No data changed.';
  end if;

  -- Reject malformed new note metadata before replacing any stored record.
  if exists(select 1 from jsonb_array_elements(p_backup->'ot_sessions') bs where
    (bs ? 'day_note' and (jsonb_typeof(bs->'day_note') is distinct from 'string'
      or length(bs->>'day_note')>500 or (bs->>'day_note') ~ E'[\\x01-\\x08\\x0B\\x0C\\x0E-\\x1F\\x7F]'))
    or (bs ? 'day_note_revision' and (jsonb_typeof(bs->'day_note_revision') is distinct from 'number'
      or (bs->>'day_note_revision') !~ '^[0-9]+$'
      or length(bs->>'day_note_revision')>16
      or (bs->>'day_note_revision')::numeric>9007199254740991))) then
    raise exception 'Backup Day Note metadata is invalid. No data changed.';
  end if;

  if exists(select 1 from jsonb_array_elements(p_backup->'requests') br
   where br ? 'is_cancer' and jsonb_typeof(br->'is_cancer') is distinct from 'boolean') then
   raise exception 'Backup Cancer case marker must be true or false. No data changed.';
  end if;
  delete from public.orl_ot_slots where true;
  delete from public.orl_requests where true;
  delete from public.orl_holidays where true;
  delete from public.orl_ot_sessions where true;
  delete from public.orl_audit_log where true;
  delete from public.orl_settings where true;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'settings','[]'::jsonb)) loop
    insert into public.orl_settings(setting_key,setting_value,updated_at)
    values(item->>'setting_key',item->>'setting_value',coalesce((item->>'updated_at')::timestamptz,now()));
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'holidays','[]'::jsonb)) loop
    h:=jsonb_populate_record(null::public.orl_holidays,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=h.created_by limit 1;
    insert into public.orl_holidays(id,holiday_date,title,description,is_active,created_by,created_at,updated_at)
    values(h.id,h.holiday_date,h.title,h.description,h.is_active,mapped_user,h.created_at,h.updated_at);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'ot_sessions','[]'::jsonb)) loop
    s:=jsonb_populate_record(null::public.orl_ot_sessions,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=s.updated_by limit 1;
    insert into public.orl_ot_sessions(day_note,day_note_revision,id,ot_date,day_name,status,note,special_title,holiday_override,updated_by,created_at,updated_at)
    values(orl_private.c1_redact_text(coalesce(s.day_note,'')),coalesce(s.day_note_revision,0),s.id,s.ot_date,s.day_name,s.status,s.note,s.special_title,coalesce(s.holiday_override,false),mapped_user,s.created_at,s.updated_at);
  end loop;

  for item in select * from jsonb_array_elements(p_backup->'requests') loop
    r:=jsonb_populate_record(null::public.orl_requests,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=r.created_by limit 1;
    select cu.id into mapped_reviewer from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.reviewed_by limit 1;
    select cu.id into mapped_deleter from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.deletion_requested_by limit 1;
    select cu.id into mapped_holder from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.ot_hold_by limit 1;
    select cu.id into mapped_completer from public.orl_users cu
      join jsonb_array_elements(p_backup->'users') bu on lower(bu->>'username')=lower(cu.username)
      where (bu->>'id')::uuid=r.completed_by limit 1;
    -- Never substitute the editable Doctor field for the original submitter.
    booking_name:=coalesce(nullif(trim(item->>'booked_by_name'),''),
      (select nullif(trim(ba->>'user_name'),'') from jsonb_array_elements(p_backup->'audit_log') ba
       where ba->>'record_type'='REQUEST' and ba->>'record_id'=r.id::text and ba->>'action'='REQUEST_CREATED'
         and nullif(trim(ba->>'user_name'),'') is not null
       order by (ba->>'occurred_at')::timestamptz limit 1),
      (select nullif(trim(bu->>'display_name'),'') from jsonb_array_elements(p_backup->'users') bu
       where bu->>'id'=r.created_by::text limit 1),'');
    insert into public.orl_requests(patient_source,referring_hospital,external_mrn,requested_ot_date,is_cancer,ot_hold,ot_hold_reason,ot_hold_at,ot_hold_by,completed_at,completed_by,booked_by_name,id,request_number,patient_ic,age,age_months,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,remark,status,confirmed_at,reviewed_by,reviewed_at,review_note,requested_year,requested_month,postpone_count,postpone_history,deletion_status,deletion_reason,deletion_requested_by,deletion_requested_at,created_by,created_at,updated_at,assigned_slot_id)
    values(coalesce(r.patient_source,'HSB'),coalesce(r.referring_hospital,''),coalesce(r.external_mrn,''),r.requested_ot_date,coalesce(r.is_cancer,false),coalesce(r.ot_hold,false),orl_private.c1_redact_text(coalesce(r.ot_hold_reason,'')),r.ot_hold_at,mapped_holder,
      r.completed_at,mapped_completer,booking_name,r.id,r.request_number,r.patient_ic,r.age,r.age_months,r.mrn,r.patient_name,r.surgery,r.diagnosis,r.doctor,r.specialist,r.sub_specialty,r.phone,r.remark,r.status,r.confirmed_at,mapped_reviewer,r.reviewed_at,r.review_note,r.requested_year,r.requested_month,r.postpone_count,r.postpone_history,r.deletion_status,r.deletion_reason,mapped_deleter,r.deletion_requested_at,mapped_user,r.created_at,r.updated_at,null);
    request_total:=request_total+1;
  end loop;

  for item in select * from jsonb_array_elements(p_backup->'ot_slots') loop
    sl:=jsonb_populate_record(null::public.orl_ot_slots,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=sl.updated_by limit 1;
    insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status,updated_by,created_at,updated_at)
    values(sl.id,sl.session_id,sl.slot_type,sl.slot_number,sl.request_id,sl.status,mapped_user,sl.created_at,sl.updated_at);
    slot_total:=slot_total+1;
  end loop;

  for item in select * from jsonb_array_elements(p_backup->'requests') loop
    r:=jsonb_populate_record(null::public.orl_requests,item);
    update public.orl_requests set assigned_slot_id=r.assigned_slot_id where id=r.id;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(p_backup->'audit_log','[]'::jsonb)) loop
    a:=jsonb_populate_record(null::public.orl_audit_log,item);
    select current_user_row.id into mapped_user from public.orl_users current_user_row
      join jsonb_array_elements(coalesce(p_backup->'users','[]'::jsonb)) old_user on lower(old_user->>'username')=lower(current_user_row.username)
      where (old_user->>'id')::uuid=a.user_id limit 1;
    insert into public.orl_audit_log(occurred_at,user_id,user_name,user_role,action,record_type,record_id,details)
    values(a.occurred_at,mapped_user,a.user_name,a.user_role,a.action,a.record_type,a.record_id,a.details);
    audit_total:=audit_total+1;
  end loop;

  select coalesce(max((regexp_match(request_number,'([0-9]+)$'))[1]::bigint),0) into max_seq from public.orl_requests;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,details)
  values(u.id,u.display_name,u.role,'DATABASE_BACKUP_IMPORTED','DATABASE',request_total||' requests and '||slot_total||' slots restored');
  -- Never rewind: setval itself does not roll back. A harmless gap is safer.
  perform setval('public.orl_request_number_seq',greatest(max_seq,(select last_value from public.orl_request_number_seq),1),true);
  return jsonb_build_object('status','COMPLETED','requests',request_total,'slots',slot_total,'audit',audit_total);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_ic_c6_find_patient' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_ic_c6_find_patient(p_session_token uuid, p_search text, p_search_key_id text, p_search_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;q text:=trim(coalesce(p_search,''));h bytea;
begin
  u:=public.orl_require_session(p_session_token);
  if length(q)<2 or length(q)>128 or p_search_key_id!~'^[a-z0-9-]{1,40}$'
     or p_search_hash!~'^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid patient search'; end if;
  h:=decode(p_search_hash,'base64');
  if octet_length(h)<>32 then raise exception 'Invalid patient search'; end if;
  return orl_private.c1_mask_json(coalesce((
    with matches as(
      select r.*,s.ot_date,sl.slot_type,sl.slot_number,scope.can_match_ic,
        case when lower(trim(r.mrn))=lower(q) then 0
             when scope.can_match_ic and i.search_key_id=p_search_key_id and i.normalization_version=1 and i.search_hash=h then 1
             when lower(trim(r.patient_name))=lower(q) then 2
             when lower(r.patient_name) like lower(q)||'%' then 3 else 4 end match_rank
      from public.orl_requests r
      left join orl_private.request_identity i on i.request_id=r.id
      left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
      left join public.orl_ot_sessions s on s.id=sl.session_id
      cross join lateral (values (u.role in('ADMIN','WEBMASTER') or r.created_by=u.id)) scope(can_match_ic)
      where (
        (scope.can_match_ic or (u.role='STAFF' and sl.request_id=r.id and s.id is not null))
        and (lower(trim(r.mrn))=lower(q)
          or (length(q)>=3 and lower(r.patient_name) like '%'||lower(q)||'%'))
      ) or (
        scope.can_match_ic and i.search_key_id=p_search_key_id and i.normalization_version=1 and i.search_hash=h
      )
      order by match_rank,r.updated_at desc limit 100)
    select jsonb_agg(jsonb_build_object(
      'id',m.id,'request_number',m.request_number,'booked_by_name',case when m.can_match_ic then m.booked_by_name end,
      'patient_name',m.patient_name,'patient_ic',m.patient_ic,'age',m.age,'age_months',m.age_months,
      'mrn',m.mrn,'surgery',m.surgery,'diagnosis',m.diagnosis,'doctor',initcap(m.doctor),
      'specialist',initcap(m.specialist),'sub_specialty',m.sub_specialty,'phone',m.phone,'remark',m.remark,
      'status',m.status,'postpone_count',m.postpone_count,'created_at',m.created_at,'ot_date',m.ot_date,
      'slot_type',m.slot_type,'slot_number',m.slot_number) order by m.match_rank,m.updated_at desc) from matches m
  ),'[]'::jsonb),null);
end $function$
$baseline$) then raise exception '087 baseline differs: public.orl_ic_c6_find_patient'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_ic_c6_find_patient(p_session_token uuid, p_search text, p_search_key_id text, p_search_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;q text:=trim(coalesce(p_search,''));h bytea;
begin
  u:=public.orl_require_session(p_session_token);
  if length(q)<2 or length(q)>128 or p_search_key_id!~'^[a-z0-9-]{1,40}$'
     or p_search_hash!~'^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid patient search'; end if;
  h:=decode(p_search_hash,'base64');
  if octet_length(h)<>32 then raise exception 'Invalid patient search'; end if;
  return orl_private.c1_mask_json(coalesce((
    with matches as(
      select r.*,s.ot_date,sl.slot_type,sl.slot_number,scope.can_match_ic,
        case when (lower(trim(r.mrn))=lower(q) or (r.patient_source='EXTERNAL' and lower(trim(r.external_mrn))=lower(q))) then 0
             when scope.can_match_ic and i.search_key_id=p_search_key_id and i.normalization_version=1 and i.search_hash=h then 1
             when lower(trim(r.patient_name))=lower(q) then 2
             when lower(r.patient_name) like lower(q)||'%' then 3 else 4 end match_rank
      from public.orl_requests r
      left join orl_private.request_identity i on i.request_id=r.id
      left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
      left join public.orl_ot_sessions s on s.id=sl.session_id
      cross join lateral (values (u.role in('ADMIN','WEBMASTER') or r.created_by=u.id)) scope(can_match_ic)
      where (
        (scope.can_match_ic or (u.role='STAFF' and sl.request_id=r.id and s.id is not null))
        and ((lower(trim(r.mrn))=lower(q) or (r.patient_source='EXTERNAL' and lower(trim(r.external_mrn))=lower(q)))
          or (length(q)>=3 and lower(r.patient_name) like '%'||lower(q)||'%'))
      ) or (
        scope.can_match_ic and i.search_key_id=p_search_key_id and i.normalization_version=1 and i.search_hash=h
      )
      order by match_rank,r.updated_at desc limit 100)
    select jsonb_agg(jsonb_build_object(
      'id',m.id,'request_number',m.request_number,'booked_by_name',case when m.can_match_ic then m.booked_by_name end,
      'patient_name',m.patient_name,'patient_ic',m.patient_ic,'age',m.age,'age_months',m.age_months,
      'patient_source',m.patient_source,'referring_hospital',m.referring_hospital,'external_mrn',m.external_mrn,'mrn',m.mrn,'surgery',m.surgery,'diagnosis',m.diagnosis,'doctor',initcap(m.doctor),
      'specialist',initcap(m.specialist),'sub_specialty',m.sub_specialty,'phone',m.phone,'remark',m.remark,
      'status',m.status,'postpone_count',m.postpone_count,'created_at',m.created_at,'ot_date',m.ot_date,
      'slot_type',m.slot_type,'slot_number',m.slot_number) order by m.match_rank,m.updated_at desc) from matches m
  ),'[]'::jsonb),null);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_ic_past_case_save' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_ic_past_case_save(p_session_token uuid, p_password text, p_mode text, p_slot_id uuid, p_request_id uuid, p_data jsonb, p_reason text, p_ic_mode text, p_envelope jsonb, p_search jsonb, p_generation uuid, p_snapshot text, p_expected_version timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;sl public.orl_ot_slots%rowtype;s public.orl_ot_sessions%rowtype;
 r public.orl_requests%rowtype;clean jsonb;before_record jsonb;after_record jsonb;
 raw text;display text;parts jsonb;clean_reason text;revision timestamptz;k text;v jsonb;
 key_mrn text;key_surgery text;request_number text;
 allowed constant text[]:=array['patient_name','mrn','age','age_months','diagnosis','surgery','doctor','specialist','sub_specialty','phone','remark','patient_ic','is_cancer'];
begin
 u:=public.orl_require_session(p_session_token);
 if u.role<>'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 perform public.orl_require_webmaster_password(p_session_token,p_password);
 if p_mode is null or p_mode not in('EDIT','ADD') or p_slot_id is null or p_request_id is null
  or p_ic_mode is null or p_ic_mode not in('KEEP','SET') or jsonb_typeof(p_data) is distinct from 'object'
  or p_reason is null or p_reason !~ '[^[:space:]]' or length(p_reason)>2000
  or p_snapshot is null or p_snapshot !~ '^[0-9a-f]{64}$'
  or (p_mode='EDIT' and (p_expected_version is null or not isfinite(p_expected_version)))
  or (p_mode='ADD' and (p_expected_version is not null or p_ic_mode<>'SET')) then
  raise exception 'Invalid historical correction. Enter a reason and review a fresh snapshot.';
 end if;
 for k,v in select * from jsonb_each(p_data) loop
  if not k=any(allowed) or length(coalesce(v#>>'{}',''))>4096
   or (k='is_cancer' and jsonb_typeof(v) is distinct from 'boolean')
   or (k not in('age','age_months','is_cancer') and jsonb_typeof(v) is distinct from 'string')
   or (k in('age','age_months') and jsonb_typeof(v) not in('string','number','null')) then
   raise exception 'Only clinical fields can be corrected in a historical record.';
  end if;
 end loop;
 if p_ic_mode='KEEP' then
  if p_data?'patient_ic' or p_envelope is not null or p_search is not null then raise exception 'KEEP cannot replace IC.'; end if;
 else
  if jsonb_typeof(p_data->'patient_ic') is distinct from 'string' then raise exception 'Explicit IC required.'; end if;
  raw:=btrim(p_data->>'patient_ic');
  if length(raw)>128 or raw~'[^ -~]' or (raw<>'' and raw!~'[A-Za-z0-9]') or raw~'[*]' then raise exception 'Invalid identity. Do not save a masked display value.'; end if;
  display:=orl_private.c1_mask_ic(raw);
 end if;
 perform orl_private.c1_check_generation(p_generation);
 -- Same order as normal movement: all affected session slots, request, then proposals.
 perform 1 from public.orl_ot_slots where session_id=(select session_id from public.orl_ot_slots where id=p_slot_id) order by id for update;
 select * into sl from public.orl_ot_slots where id=p_slot_id;
 if not found then raise exception 'Historical slot not found.'; end if;
 select * into r from public.orl_requests where id=sl.request_id for update;
 select * into s from public.orl_ot_sessions where id=sl.session_id for share;
 if s.id is null or s.ot_date>=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
  raise exception 'Historical corrections are available only for past OT dates.' using errcode='22023';
 end if;
 if orl_private.past_case_snapshot(sl.id) is distinct from p_snapshot then
  raise exception 'Historical record or slot changed. Reload and review before saving.';
 end if;
 if p_mode='EDIT' then
  if sl.request_id is distinct from p_request_id or r.id is null or r.assigned_slot_id is distinct from sl.id
   or sl.status not in('RESERVED','CONFIRMED') or r.updated_at is distinct from p_expected_version then
   raise exception 'Historical patient changed. Reload and review before saving.';
  end if;
  -- Audit stores actual previous values, not display-derived age calculations.
  before_record:=orl_private.c6_redact_json(to_jsonb(r)||jsonb_build_object('patient_ic',orl_private.c1_mask_ic(r.patient_ic)));
  clean:=jsonb_build_object('patient_name',r.patient_name,'mrn',r.mrn,'age',r.age,'age_months',r.age_months,
   'diagnosis',r.diagnosis,'surgery',r.surgery,'doctor',r.doctor,'specialist',r.specialist,
   'sub_specialty',r.sub_specialty,'phone',r.phone,'remark',r.remark)||p_data;
  if p_ic_mode='KEEP' then display:=r.patient_ic; end if;
 else
  if sl.request_id is not null or sl.status not in('AVAILABLE','CLOSED') then raise exception 'Historical slot is no longer empty.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('orl_ic_create:'||p_request_id::text,0));
  if exists(select 1 from public.orl_requests where id=p_request_id)
   or exists(select 1 from orl_private.c1_creation_receipts where request_id=p_request_id) then
   raise exception 'This historical creation attempt has already been used. Reload and review its result.';
  end if;
  clean:=jsonb_build_object('doctor',u.display_name,'specialist','','sub_specialty','','phone','','remark','','age_months',null)||p_data;
 end if;
 if p_ic_mode='SET' then
  parts:=public.orl_age_parts(raw,s.ot_date);
  if parts is not null then clean:=clean||jsonb_build_object('age',parts->'years','age_months',parts->'months'); end if;
 end if;
 clean:=clean-'patient_ic';
 clean_reason:=btrim(p_reason);
 -- Do not leak the new full IC/passport through free text or the audit trail.
 if p_ic_mode='SET' and raw<>'' then
  clean_reason:=replace(clean_reason,raw,display);
  for k,v in select * from jsonb_each(clean) loop
   if jsonb_typeof(v)='string' then clean:=jsonb_set(clean,array[k],to_jsonb(replace(v#>>'{}',raw,display))); end if;
  end loop;
 end if;
 clean_reason:=orl_private.c1_redact_text(clean_reason);
 clean:=orl_private.c6_redact_json(clean);
 -- Legacy unknown age can remain unknown during an unrelated correction.
 -- New entries, explicit age changes and IC-derived ages are always validated.
 if p_mode='ADD' or p_data?'age' or (p_ic_mode='SET' and parts is not null) then
  if clean->>'age' is null or clean->>'age' !~ '^[0-9]{1,3}$' or (clean->>'age')::integer not between 0 and 130 then
   raise exception 'Enter an age between 0 and 130.';
  end if;
 end if;
 clean:=clean||jsonb_build_object('age_months',public.orl_valid_age_months(clean->>'age_months'));
 foreach k in array array['patient_name','mrn','diagnosis','surgery','sub_specialty'] loop
  if nullif(btrim(clean->>k),'') is null then raise exception 'Historical patient details are incomplete.'; end if;
 end loop;
 key_mrn:=lower(btrim(clean->>'mrn'));key_surgery:=lower(regexp_replace(btrim(clean->>'surgery'),'\s+',' ','g'));
 -- An earlier/later episode is legitimate; the same case on this date is not.
 perform pg_advisory_xact_lock(hashtextextended('orl_past_case:'||s.ot_date::text||chr(31)||key_mrn||chr(31)||key_surgery,0));
 if exists(select 1 from public.orl_requests other join public.orl_ot_slots os on os.id=other.assigned_slot_id and os.request_id=other.id
  join public.orl_ot_sessions od on od.id=os.session_id where od.ot_date=s.ot_date and other.id<>p_request_id
   and lower(btrim(other.mrn))=key_mrn and lower(regexp_replace(btrim(other.surgery),'\s+',' ','g'))=key_surgery) then
  raise exception 'Duplicate rejected: this MRN and procedure are already recorded on the selected OT date.';
 end if;
 revision:=greatest(clock_timestamp(),coalesce(r.updated_at,clock_timestamp())+interval '1 microsecond');
 if p_mode='EDIT' then
  if p_ic_mode='SET' then insert into orl_private.c1_write_permit values(pg_current_xact_id(),r.id); end if;
  update public.orl_requests set is_cancer=coalesce((clean->>'is_cancer')::boolean,r.is_cancer),patient_name=btrim(clean->>'patient_name'),mrn=btrim(clean->>'mrn'),
   age=(clean->>'age')::integer,age_months=(clean->>'age_months')::integer,
   diagnosis=btrim(clean->>'diagnosis'),surgery=btrim(clean->>'surgery'),doctor=btrim(clean->>'doctor'),
   specialist=btrim(clean->>'specialist'),sub_specialty=btrim(clean->>'sub_specialty'),phone=btrim(clean->>'phone'),
   remark=clean->>'remark',patient_ic=display,updated_at=revision where id=r.id;
 else
  insert into orl_private.c1_creation_receipts(request_id,owner_id,outcome) values(p_request_id,u.id,'CREATED');
  request_number:='REQ-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.orl_request_number_seq')::text,6,'0');
  insert into public.orl_requests(is_cancer,id,request_number,patient_ic,patient_name,mrn,age,age_months,diagnosis,surgery,doctor,
   specialist,sub_specialty,phone,remark,created_by,booked_by_name,assigned_slot_id,status,confirmed_at,reviewed_by,reviewed_at,updated_at)
  values(coalesce((clean->>'is_cancer')::boolean,false),p_request_id,request_number,display,btrim(clean->>'patient_name'),btrim(clean->>'mrn'),(clean->>'age')::integer,
   (clean->>'age_months')::integer,btrim(clean->>'diagnosis'),btrim(clean->>'surgery'),btrim(clean->>'doctor'),
   btrim(clean->>'specialist'),btrim(clean->>'sub_specialty'),btrim(clean->>'phone'),clean->>'remark',u.id,u.display_name,
   sl.id,'SCHEDULED',revision,u.id,revision,revision);
  update public.orl_ot_slots set request_id=p_request_id,status='CONFIRMED',updated_by=u.id,updated_at=revision where id=sl.id;
 end if;
 if p_ic_mode='SET' then
  perform orl_private.c1_store_identity(p_request_id,raw,p_envelope,p_search);
  delete from orl_private.c1_write_permit where transaction_id=pg_current_xact_id() and request_id=p_request_id;
 end if;
 -- Previously reviewed move proposals are now stale, not silently re-approved.
 update orl_private.booking_move_requests set status='INVALIDATED',updated_at=revision
  where request_id=p_request_id and generation=p_generation and status='PENDING';
 select orl_private.c6_redact_json(to_jsonb(saved)||jsonb_build_object('patient_ic',orl_private.c1_mask_ic(saved.patient_ic))) into after_record
  from public.orl_requests saved where saved.id=p_request_id;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,case when p_mode='ADD' then 'PAST_CASE_ADDED' else 'PAST_CASE_CORRECTED' end,
  'REQUEST',p_request_id::text,jsonb_build_object('reason',clean_reason,'ot_date',s.ot_date,'slot_id',sl.id,
   'slot_type',sl.slot_type,'slot_number',sl.slot_number,'session_status',s.status,
   'previous_slot_status',sl.status,'new_slot_status',case when p_mode='ADD' then 'CONFIRMED' else sl.status end,
   'before',before_record,'after',after_record,'identity_changed',p_ic_mode='SET')::text);
 return jsonb_build_object('request_id',p_request_id,'slot_id',sl.id,'ot_date',s.ot_date,
  'status',after_record->>'status','updated_at',revision,'mode',p_mode);
end $function$
$baseline$) then raise exception '087 baseline differs: public.orl_ic_past_case_save'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_ic_past_case_save(p_session_token uuid, p_password text, p_mode text, p_slot_id uuid, p_request_id uuid, p_data jsonb, p_reason text, p_ic_mode text, p_envelope jsonb, p_search jsonb, p_generation uuid, p_snapshot text, p_expected_version timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;sl public.orl_ot_slots%rowtype;s public.orl_ot_sessions%rowtype;
 r public.orl_requests%rowtype;clean jsonb;before_record jsonb;after_record jsonb;
 raw text;display text;parts jsonb;clean_reason text;revision timestamptz;k text;v jsonb;
 key_mrn text;key_surgery text;request_number text;
 allowed constant text[]:=array['patient_source','referring_hospital','external_mrn','patient_name','mrn','age','age_months','diagnosis','surgery','doctor','specialist','sub_specialty','phone','remark','patient_ic','is_cancer'];
begin
 u:=public.orl_require_session(p_session_token);
 if u.role<>'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 perform public.orl_require_webmaster_password(p_session_token,p_password);
 if p_mode is null or p_mode not in('EDIT','ADD') or p_slot_id is null or p_request_id is null
  or p_ic_mode is null or p_ic_mode not in('KEEP','SET') or jsonb_typeof(p_data) is distinct from 'object'
  or p_reason is null or p_reason !~ '[^[:space:]]' or length(p_reason)>2000
  or p_snapshot is null or p_snapshot !~ '^[0-9a-f]{64}$'
  or (p_mode='EDIT' and (p_expected_version is null or not isfinite(p_expected_version)))
  or (p_mode='ADD' and (p_expected_version is not null or p_ic_mode<>'SET')) then
  raise exception 'Invalid historical correction. Enter a reason and review a fresh snapshot.';
 end if;
 for k,v in select * from jsonb_each(p_data) loop
  if not k=any(allowed) or length(coalesce(v#>>'{}',''))>4096
   or (k='is_cancer' and jsonb_typeof(v) is distinct from 'boolean')
   or (k not in('age','age_months','is_cancer') and jsonb_typeof(v) is distinct from 'string')
   or (k in('age','age_months') and jsonb_typeof(v) not in('string','number','null')) then
   raise exception 'Only clinical fields can be corrected in a historical record.';
  end if;
 end loop;
 if p_ic_mode='KEEP' then
  if p_data?'patient_ic' or p_envelope is not null or p_search is not null then raise exception 'KEEP cannot replace IC.'; end if;
 else
  if jsonb_typeof(p_data->'patient_ic') is distinct from 'string' then raise exception 'Explicit IC required.'; end if;
  raw:=btrim(p_data->>'patient_ic');
  if length(raw)>128 or raw~'[^ -~]' or (raw<>'' and raw!~'[A-Za-z0-9]') or raw~'[*]' then raise exception 'Invalid identity. Do not save a masked display value.'; end if;
  display:=orl_private.c1_mask_ic(raw);
 end if;
 perform orl_private.c1_check_generation(p_generation);
 -- Same order as normal movement: all affected session slots, request, then proposals.
 perform 1 from public.orl_ot_slots where session_id=(select session_id from public.orl_ot_slots where id=p_slot_id) order by id for update;
 select * into sl from public.orl_ot_slots where id=p_slot_id;
 if not found then raise exception 'Historical slot not found.'; end if;
 select * into r from public.orl_requests where id=sl.request_id for update;
 select * into s from public.orl_ot_sessions where id=sl.session_id for share;
 if s.id is null or s.ot_date>=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
  raise exception 'Historical corrections are available only for past OT dates.' using errcode='22023';
 end if;
 if orl_private.past_case_snapshot(sl.id) is distinct from p_snapshot then
  raise exception 'Historical record or slot changed. Reload and review before saving.';
 end if;
 if p_mode='EDIT' then
  if sl.request_id is distinct from p_request_id or r.id is null or r.assigned_slot_id is distinct from sl.id
   or sl.status not in('RESERVED','CONFIRMED') or r.updated_at is distinct from p_expected_version then
   raise exception 'Historical patient changed. Reload and review before saving.';
  end if;
  -- Audit stores actual previous values, not display-derived age calculations.
  before_record:=orl_private.c6_redact_json(to_jsonb(r)||jsonb_build_object('patient_ic',orl_private.c1_mask_ic(r.patient_ic)));
  clean:=jsonb_build_object('patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'patient_name',r.patient_name,'mrn',r.mrn,'age',r.age,'age_months',r.age_months,
   'diagnosis',r.diagnosis,'surgery',r.surgery,'doctor',r.doctor,'specialist',r.specialist,
   'sub_specialty',r.sub_specialty,'phone',r.phone,'remark',r.remark)||p_data;
  if p_ic_mode='KEEP' then display:=r.patient_ic; end if;
 else
  if sl.request_id is not null or sl.status not in('AVAILABLE','CLOSED') then raise exception 'Historical slot is no longer empty.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('orl_ic_create:'||p_request_id::text,0));
  if exists(select 1 from public.orl_requests where id=p_request_id)
   or exists(select 1 from orl_private.c1_creation_receipts where request_id=p_request_id) then
   raise exception 'This historical creation attempt has already been used. Reload and review its result.';
  end if;
  clean:=jsonb_build_object('doctor',u.display_name,'specialist','','sub_specialty','','phone','','remark','','age_months',null)||p_data;
 end if;
 if p_ic_mode='SET' then
  parts:=public.orl_age_parts(raw,s.ot_date);
  if parts is not null then clean:=clean||jsonb_build_object('age',parts->'years','age_months',parts->'months'); end if;
 end if;
 clean:=clean-'patient_ic';
 clean_reason:=btrim(p_reason);
 -- Do not leak the new full IC/passport through free text or the audit trail.
 if p_ic_mode='SET' and raw<>'' then
  clean_reason:=replace(clean_reason,raw,display);
  for k,v in select * from jsonb_each(clean) loop
   if jsonb_typeof(v)='string' then clean:=jsonb_set(clean,array[k],to_jsonb(replace(v#>>'{}',raw,display))); end if;
  end loop;
 end if;
 clean_reason:=orl_private.c1_redact_text(clean_reason);
 clean:=orl_private.c6_redact_json(clean);
 -- Legacy unknown age can remain unknown during an unrelated correction.
 -- New entries, explicit age changes and IC-derived ages are always validated.
 if p_mode='ADD' or p_data?'age' or (p_ic_mode='SET' and parts is not null) then
  if clean->>'age' is null or clean->>'age' !~ '^[0-9]{1,3}$' or (clean->>'age')::integer not between 0 and 130 then
   raise exception 'Enter an age between 0 and 130.';
  end if;
 end if;
 clean:=clean||jsonb_build_object('age_months',public.orl_valid_age_months(clean->>'age_months'));
 foreach k in array array['patient_name','diagnosis','surgery','sub_specialty'] loop
  if nullif(btrim(clean->>k),'') is null then raise exception 'Historical patient details are incomplete.'; end if;
 end loop;
 if coalesce(clean->>'patient_source','HSB')='HSB' and btrim(coalesce(clean->>'mrn',''))='' then raise exception 'MRN is required.'; end if;
 key_mrn:=orl_private.case_mrn_key(clean->>'mrn',coalesce(clean->>'patient_source','HSB'),clean->>'referring_hospital',clean->>'external_mrn');if key_mrn='' and coalesce(clean->>'patient_source','HSB')='EXTERNAL' then
  if p_ic_mode='SET' and p_search is not null then key_mrn:='ic:'||(p_search->>'key_id')||':'||encode(decode(p_search->>'hash','base64'),'hex');
  elsif p_ic_mode='KEEP' then key_mrn:=orl_private.case_booking_key(r.id,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn); end if;
 end if;
 key_surgery:=lower(regexp_replace(btrim(clean->>'surgery'),'\s+',' ','g'));
 -- An earlier/later episode is legitimate; the same case on this date is not.
 perform pg_advisory_xact_lock(hashtextextended('orl_past_case:'||s.ot_date::text||chr(31)||key_mrn||chr(31)||key_surgery,0));
 if exists(select 1 from public.orl_requests other join public.orl_ot_slots os on os.id=other.assigned_slot_id and os.request_id=other.id
  join public.orl_ot_sessions od on od.id=os.session_id where od.ot_date=s.ot_date and other.id<>p_request_id
   and key_mrn<>'' and orl_private.case_booking_key(other.id,other.mrn,other.patient_source,other.referring_hospital,other.external_mrn)=key_mrn and lower(regexp_replace(btrim(other.surgery),'\s+',' ','g'))=key_surgery) then
  raise exception 'Duplicate rejected: this MRN and procedure are already recorded on the selected OT date.';
 end if;
 revision:=greatest(clock_timestamp(),coalesce(r.updated_at,clock_timestamp())+interval '1 microsecond');
 if p_mode='EDIT' then
  if p_ic_mode='SET' then insert into orl_private.c1_write_permit values(pg_current_xact_id(),r.id); end if;
  update public.orl_requests set patient_source=coalesce(clean->>'patient_source',patient_source),referring_hospital=coalesce(clean->>'referring_hospital',referring_hospital),external_mrn=coalesce(clean->>'external_mrn',external_mrn),is_cancer=coalesce((clean->>'is_cancer')::boolean,r.is_cancer),patient_name=btrim(clean->>'patient_name'),mrn=btrim(clean->>'mrn'),
   age=(clean->>'age')::integer,age_months=(clean->>'age_months')::integer,
   diagnosis=btrim(clean->>'diagnosis'),surgery=btrim(clean->>'surgery'),doctor=btrim(clean->>'doctor'),
   specialist=btrim(clean->>'specialist'),sub_specialty=btrim(clean->>'sub_specialty'),phone=btrim(clean->>'phone'),
   remark=clean->>'remark',patient_ic=display,updated_at=revision where id=r.id;
 else
  insert into orl_private.c1_creation_receipts(request_id,owner_id,outcome) values(p_request_id,u.id,'CREATED');
  request_number:='REQ-'||to_char(current_date,'YYYY')||'-'||lpad(nextval('public.orl_request_number_seq')::text,6,'0');
  insert into public.orl_requests(patient_source,referring_hospital,external_mrn,is_cancer,id,request_number,patient_ic,patient_name,mrn,age,age_months,diagnosis,surgery,doctor,
   specialist,sub_specialty,phone,remark,created_by,booked_by_name,assigned_slot_id,status,confirmed_at,reviewed_by,reviewed_at,updated_at)
  values(coalesce(clean->>'patient_source','HSB'),coalesce(clean->>'referring_hospital',''),coalesce(clean->>'external_mrn',''),coalesce((clean->>'is_cancer')::boolean,false),p_request_id,request_number,display,btrim(clean->>'patient_name'),btrim(clean->>'mrn'),(clean->>'age')::integer,
   (clean->>'age_months')::integer,btrim(clean->>'diagnosis'),btrim(clean->>'surgery'),btrim(clean->>'doctor'),
   btrim(clean->>'specialist'),btrim(clean->>'sub_specialty'),btrim(clean->>'phone'),clean->>'remark',u.id,u.display_name,
   sl.id,'SCHEDULED',revision,u.id,revision,revision);
  update public.orl_ot_slots set request_id=p_request_id,status='CONFIRMED',updated_by=u.id,updated_at=revision where id=sl.id;
 end if;
 if p_ic_mode='SET' then
  perform orl_private.c1_store_identity(p_request_id,raw,p_envelope,p_search);
  delete from orl_private.c1_write_permit where transaction_id=pg_current_xact_id() and request_id=p_request_id;
 end if;
 -- Previously reviewed move proposals are now stale, not silently re-approved.
 update orl_private.booking_move_requests set status='INVALIDATED',updated_at=revision
  where request_id=p_request_id and generation=p_generation and status='PENDING';
 select orl_private.c6_redact_json(to_jsonb(saved)||jsonb_build_object('patient_ic',orl_private.c1_mask_ic(saved.patient_ic))) into after_record
  from public.orl_requests saved where saved.id=p_request_id;
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,case when p_mode='ADD' then 'PAST_CASE_ADDED' else 'PAST_CASE_CORRECTED' end,
  'REQUEST',p_request_id::text,jsonb_build_object('reason',clean_reason,'ot_date',s.ot_date,'slot_id',sl.id,
   'slot_type',sl.slot_type,'slot_number',sl.slot_number,'session_status',s.status,
   'previous_slot_status',sl.status,'new_slot_status',case when p_mode='ADD' then 'CONFIRMED' else sl.status end,
   'before',before_record,'after',after_record,'identity_changed',p_ic_mode='SET')::text);
 return jsonb_build_object('request_id',p_request_id,'slot_id',sl.id,'ot_date',s.ot_date,
  'status',after_record->>'status','updated_at',revision,'mode',p_mode);
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_move_postponed_checked' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_move_postponed_checked(p_session_token uuid, p_from_slot_id uuid, p_to_slot_id uuid, p_data jsonb, p_reason text, p_expected_request_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; a public.orl_ot_slots%rowtype; b public.orl_ot_slots%rowtype; r public.orl_requests%rowtype; old_date date; new_date date; new_status text; safe_data jsonb;
begin
  u:=public.orl_require_session(p_session_token);
  if p_reason is null or p_reason !~ '[^[:space:]]' or length(p_reason)>4096 then
    raise exception 'Enter a postpone reason (maximum 4096 characters).';
  end if;
  p_reason:=orl_private.c1_redact_text(btrim(p_reason));
  -- Lock both sessions' existing slots in one order before taking patient locks.
  perform 1 from public.orl_ot_slots
  where session_id in(select session_id from public.orl_ot_slots where id in(p_from_slot_id,p_to_slot_id))
  order by id for update;
  select * into a from public.orl_ot_slots where id=p_from_slot_id for update;
  select * into b from public.orl_ot_slots where id=p_to_slot_id for update;
  if p_expected_request_id is null or a.request_id is distinct from p_expected_request_id then
    raise exception 'The selected OT patient has changed. Refresh the schedule and select again.';
  end if;
  if a.id is null or a.request_id is null then raise exception 'Original patient slot not found.'; end if;
  if b.id is null or b.request_id is not null or b.status<>'AVAILABLE' then raise exception 'The selected slot is no longer available.'; end if;
  select * into r from public.orl_requests where id=a.request_id for update;
  if not found then raise exception 'Assigned request not found.'; end if;
  if r.status='COMPLETED' then raise exception 'Completed operations are read-only.'; end if;

  if r.assigned_slot_id is distinct from a.id or r.status='CANCELLED' then
    raise exception 'OT slot links are inconsistent. No changes applied; contact Admin.';
  end if;
  if u.role='STAFF' and b.slot_type='SPECIAL' then raise exception 'Special slots are available to Admin and Webmaster only.'; end if;
  safe_data:=coalesce(p_data,'{}'::jsonb);
  if u.role='STAFF' then
    if r.created_by is distinct from u.id then
      -- Shared postpone grants movement only, never cross-owner clinical edits.
      safe_data:='{}'::jsonb;
    else
      -- Preserve the existing clinical edit permission for the Staff creator.
      safe_data:=jsonb_strip_nulls(jsonb_build_object(
        'surgery',nullif(trim(p_data->>'surgery'),''),
        'diagnosis',nullif(trim(p_data->>'diagnosis'),'')
      ));
    end if;
  end if;
  select ot_date into old_date from public.orl_ot_sessions where id=a.session_id;
  select s.ot_date into new_date
  from public.orl_ot_sessions s
  where s.id=b.session_id and s.status='ACTIVE'
    and (s.holiday_override or not exists(
      select 1 from public.orl_holidays h where h.holiday_date=s.ot_date and h.is_active
    ));
  if not found then raise exception 'The selected OT date is closed or blocked by a holiday.'; end if;
  if new_date < (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
    raise exception 'Past OT dates are closed to new bookings. Choose today or a future date.' using errcode='22023';
  end if;
  if old_date is null or new_date=old_date then
    raise exception 'Choose a different OT date. Use Reassign to change slots on the same date.' using errcode='22023';
  end if;
  if new_date>old_date and r.ot_hold and r.postpone_count>=999 then
    raise exception 'Postpone count has reached its maximum. No move was applied.';
  end if;
  new_status:=case when u.role='STAFF' then 'RESERVED' else 'CONFIRMED' end;
  update public.orl_ot_slots set request_id=null,status='AVAILABLE',updated_by=u.id,updated_at=now() where id=a.id;
  update public.orl_ot_slots set request_id=r.id,status=new_status,updated_by=u.id,updated_at=now() where id=b.id;
  update public.orl_requests set
    age_months=case when safe_data ? 'age_months' then public.orl_valid_age_months(safe_data->>'age_months') else age_months end,
    age=coalesce(nullif(trim(safe_data->>'age'),'')::integer,age),
    patient_ic=coalesce(safe_data->>'patient_ic',patient_ic),mrn=coalesce(safe_data->>'mrn',mrn),
    patient_name=coalesce(safe_data->>'patient_name',patient_name),surgery=coalesce(safe_data->>'surgery',surgery),
    diagnosis=coalesce(safe_data->>'diagnosis',diagnosis),doctor=case when u.role='STAFF' then doctor else initcap(coalesce(safe_data->>'doctor',doctor)) end,
    specialist=case when u.role='STAFF' then specialist else initcap(coalesce(safe_data->>'specialist',specialist)) end,sub_specialty=coalesce(safe_data->>'sub_specialty',sub_specialty),
    phone=coalesce(safe_data->>'phone',phone),remark=coalesce(safe_data->>'remark',remark),assigned_slot_id=b.id,
    status=case when new_status='RESERVED' then 'CONFIRMED' else 'SCHEDULED' end,
    ot_hold=false,ot_hold_reason='',ot_hold_at=null,ot_hold_by=null,
    postpone_count=postpone_count+case when new_date>old_date then 1 else 0 end,
    postpone_history=case when new_date>old_date then postpone_history||jsonb_build_array(jsonb_build_object(
      'date',now(),'by',u.display_name,
      'from',old_date||' '||a.slot_type||' Slot '||a.slot_number,
      'to',new_date||' '||b.slot_type||' Slot '||b.slot_number,
      'reason',coalesce(p_reason,''))) else postpone_history end,updated_at=now()
  where id=r.id;
  if a.slot_type='MAIN' then perform public.orl_compact_main(a.session_id,u.id); end if;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(u.id,u.display_name,u.role,case when new_date>old_date then 'PATIENT_POSTPONED' else 'PATIENT_REASSIGNED' end,
    'REQUEST',r.id::text,jsonb_build_object('from_date',old_date,'to_date',new_date,'reason',p_reason)::text);
  if r.ot_hold then
    insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(u.id,u.display_name,u.role,'OT_HOLD_MOVED','REQUEST',r.id::text,
      jsonb_build_object('from_slot',a.id,'to_slot',b.id,'reason',p_reason,'hold_reason',r.ot_hold_reason,'postpone_increment',case when new_date>old_date then 1 else 0 end)::text);
  end if;
  return new_status;
end $function$
$baseline$) then raise exception '087 baseline differs: public.orl_move_postponed_checked'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_move_postponed_checked(p_session_token uuid, p_from_slot_id uuid, p_to_slot_id uuid, p_data jsonb, p_reason text, p_expected_request_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; a public.orl_ot_slots%rowtype; b public.orl_ot_slots%rowtype; r public.orl_requests%rowtype; old_date date; new_date date; new_status text; safe_data jsonb;
begin
  u:=public.orl_require_session(p_session_token);
  if p_reason is null or p_reason !~ '[^[:space:]]' or length(p_reason)>4096 then
    raise exception 'Enter a postpone reason (maximum 4096 characters).';
  end if;
  p_reason:=orl_private.c1_redact_text(btrim(p_reason));
  -- Lock both sessions' existing slots in one order before taking patient locks.
  perform 1 from public.orl_ot_slots
  where session_id in(select session_id from public.orl_ot_slots where id in(p_from_slot_id,p_to_slot_id))
  order by id for update;
  select * into a from public.orl_ot_slots where id=p_from_slot_id for update;
  select * into b from public.orl_ot_slots where id=p_to_slot_id for update;
  if p_expected_request_id is null or a.request_id is distinct from p_expected_request_id then
    raise exception 'The selected OT patient has changed. Refresh the schedule and select again.';
  end if;
  if a.id is null or a.request_id is null then raise exception 'Original patient slot not found.'; end if;
  if b.id is null or b.request_id is not null or b.status<>'AVAILABLE' then raise exception 'The selected slot is no longer available.'; end if;
  select * into r from public.orl_requests where id=a.request_id for update;
  if not found then raise exception 'Assigned request not found.'; end if;
  if r.status='COMPLETED' then raise exception 'Completed operations are read-only.'; end if;

  if r.assigned_slot_id is distinct from a.id or r.status='CANCELLED' then
    raise exception 'OT slot links are inconsistent. No changes applied; contact Admin.';
  end if;
  if u.role='STAFF' and b.slot_type='SPECIAL' then raise exception 'Special slots are available to Admin and Webmaster only.'; end if;
  safe_data:=coalesce(p_data,'{}'::jsonb);
  if u.role='STAFF' then
    if r.created_by is distinct from u.id then
      -- Shared postpone grants movement only, never cross-owner clinical edits.
      safe_data:='{}'::jsonb;
    else
      -- Preserve the existing clinical edit permission for the Staff creator.
      safe_data:=jsonb_strip_nulls(jsonb_build_object(
        'surgery',nullif(trim(p_data->>'surgery'),''),
        'diagnosis',nullif(trim(p_data->>'diagnosis'),'')
      ));
    end if;
  end if;
  select ot_date into old_date from public.orl_ot_sessions where id=a.session_id;
  select s.ot_date into new_date
  from public.orl_ot_sessions s
  where s.id=b.session_id and s.status='ACTIVE'
    and (s.holiday_override or not exists(
      select 1 from public.orl_holidays h where h.holiday_date=s.ot_date and h.is_active
    ));
  if not found then raise exception 'The selected OT date is closed or blocked by a holiday.'; end if;
  if new_date < (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
    raise exception 'Past OT dates are closed to new bookings. Choose today or a future date.' using errcode='22023';
  end if;
  if old_date is null or new_date=old_date then
    raise exception 'Choose a different OT date. Use Reassign to change slots on the same date.' using errcode='22023';
  end if;
  if new_date>old_date and r.ot_hold and r.postpone_count>=999 then
    raise exception 'Postpone count has reached its maximum. No move was applied.';
  end if;
  new_status:=case when u.role='STAFF' then 'RESERVED' else 'CONFIRMED' end;
  update public.orl_ot_slots set request_id=null,status='AVAILABLE',updated_by=u.id,updated_at=now() where id=a.id;
  update public.orl_ot_slots set request_id=r.id,status=new_status,updated_by=u.id,updated_at=now() where id=b.id;
  update public.orl_requests set
    age_months=case when safe_data ? 'age_months' then public.orl_valid_age_months(safe_data->>'age_months') else age_months end,
    age=coalesce(nullif(trim(safe_data->>'age'),'')::integer,age),
    patient_source=coalesce(safe_data->>'patient_source',patient_source),referring_hospital=coalesce(safe_data->>'referring_hospital',referring_hospital),external_mrn=coalesce(safe_data->>'external_mrn',external_mrn),patient_ic=coalesce(safe_data->>'patient_ic',patient_ic),mrn=coalesce(safe_data->>'mrn',mrn),
    patient_name=coalesce(safe_data->>'patient_name',patient_name),surgery=coalesce(safe_data->>'surgery',surgery),
    diagnosis=coalesce(safe_data->>'diagnosis',diagnosis),doctor=case when u.role='STAFF' then doctor else initcap(coalesce(safe_data->>'doctor',doctor)) end,
    specialist=case when u.role='STAFF' then specialist else initcap(coalesce(safe_data->>'specialist',specialist)) end,sub_specialty=coalesce(safe_data->>'sub_specialty',sub_specialty),
    phone=coalesce(safe_data->>'phone',phone),remark=coalesce(safe_data->>'remark',remark),assigned_slot_id=b.id,
    status=case when new_status='RESERVED' then 'CONFIRMED' else 'SCHEDULED' end,
    ot_hold=false,ot_hold_reason='',ot_hold_at=null,ot_hold_by=null,
    postpone_count=postpone_count+case when new_date>old_date then 1 else 0 end,
    postpone_history=case when new_date>old_date then postpone_history||jsonb_build_array(jsonb_build_object(
      'date',now(),'by',u.display_name,
      'from',old_date||' '||a.slot_type||' Slot '||a.slot_number,
      'to',new_date||' '||b.slot_type||' Slot '||b.slot_number,
      'reason',coalesce(p_reason,''))) else postpone_history end,updated_at=now()
  where id=r.id;
  if a.slot_type='MAIN' then perform public.orl_compact_main(a.session_id,u.id); end if;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
  values(u.id,u.display_name,u.role,case when new_date>old_date then 'PATIENT_POSTPONED' else 'PATIENT_REASSIGNED' end,
    'REQUEST',r.id::text,jsonb_build_object('from_date',old_date,'to_date',new_date,'reason',p_reason)::text);
  if r.ot_hold then
    insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
    values(u.id,u.display_name,u.role,'OT_HOLD_MOVED','REQUEST',r.id::text,
      jsonb_build_object('from_slot',a.id,'to_slot',b.id,'reason',p_reason,'hold_reason',r.ot_hold_reason,'postpone_increment',case when new_date>old_date then 1 else 0 end)::text);
  end if;
  return new_status;
end $function$
;

-- Preserve the reviewed live definition and privileges.
do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='ot_export_snapshot' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.ot_export_snapshot(p_ot_session_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('session',jsonb_build_object('session_id',s.id,'ot_date',s.ot_date),
    'patients',coalesce((
      select jsonb_agg(jsonb_build_object(
        'request_id',r.id,'slot_id',sl.id,'slot_type',sl.slot_type,'slot_number',sl.slot_number,
        'request_updated_at',r.updated_at,'identity_updated_at',i.updated_at,
        'patient_name',r.patient_name,'patient_ic',coalesce(r.patient_ic,''),'mrn',r.mrn,
        'age',r.age,'age_months',r.age_months,'diagnosis',r.diagnosis,'surgery',r.surgery,'sub_specialty',r.sub_specialty,
        'envelope',case when i.request_id is null then null else jsonb_build_object(
          'version',i.envelope_version,'key_id',i.encryption_key_id,
          'nonce',replace(encode(i.nonce,'base64'),chr(10),''),
          'ciphertext',replace(encode(i.ciphertext,'base64'),chr(10),'')) end,
        'search',case when i.request_id is null then null else jsonb_build_object(
          'key_id',i.search_key_id,'normalization_version',i.normalization_version,
          'hash',replace(encode(i.search_hash,'base64'),chr(10),'')) end
      ) order by case when sl.slot_type='MAIN' then 0 else 1 end,sl.slot_number,sl.id)
      from public.orl_ot_slots sl join public.orl_requests r on r.id=sl.request_id
      left join orl_private.request_identity i on i.request_id=r.id
      where sl.session_id=s.id and sl.status not in('AVAILABLE','CLOSED')
        and r.status<>'CANCELLED' and not r.ot_hold and coalesce(r.patient_name,'')<>''
    ),'[]'::jsonb)) from public.orl_ot_sessions s where s.id=p_ot_session_id
$function$
$baseline$) then raise exception '087 baseline differs: orl_private.ot_export_snapshot'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.ot_export_snapshot(p_ot_session_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('session',jsonb_build_object('session_id',s.id,'ot_date',s.ot_date),
    'patients',coalesce((
      select jsonb_agg(jsonb_build_object(
        'request_id',r.id,'slot_id',sl.id,'slot_type',sl.slot_type,'slot_number',sl.slot_number,
        'request_updated_at',r.updated_at,'identity_updated_at',i.updated_at,
        'patient_name',r.patient_name,'patient_ic',coalesce(r.patient_ic,''),'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,
        'age',r.age,'age_months',r.age_months,'diagnosis',r.diagnosis,'surgery',r.surgery,'sub_specialty',r.sub_specialty,
        'envelope',case when i.request_id is null then null else jsonb_build_object(
          'version',i.envelope_version,'key_id',i.encryption_key_id,
          'nonce',replace(encode(i.nonce,'base64'),chr(10),''),
          'ciphertext',replace(encode(i.ciphertext,'base64'),chr(10),'')) end,
        'search',case when i.request_id is null then null else jsonb_build_object(
          'key_id',i.search_key_id,'normalization_version',i.normalization_version,
          'hash',replace(encode(i.search_hash,'base64'),chr(10),'')) end
      ) order by case when sl.slot_type='MAIN' then 0 else 1 end,sl.slot_number,sl.id)
      from public.orl_ot_slots sl join public.orl_requests r on r.id=sl.request_id
      left join orl_private.request_identity i on i.request_id=r.id
      where sl.session_id=s.id and sl.status not in('AVAILABLE','CLOSED')
        and r.status<>'CANCELLED' and not r.ot_hold and coalesce(r.patient_name,'')<>''
    ),'[]'::jsonb)) from public.orl_ot_sessions s where s.id=p_ot_session_id
$function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_ic_correct_ot_date' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_ic_correct_ot_date(p_session_token uuid, p_request_id uuid, p_from_slot uuid, p_to_slot uuid, p_from_date date, p_to_date date, p_reason text, p_generation uuid, p_expected_version timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$
$baseline$) then raise exception '087 baseline differs: orl_ic_correct_ot_date'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_ic_correct_ot_date(p_session_token uuid, p_request_id uuid, p_from_slot uuid, p_to_slot uuid, p_from_date date, p_to_date date, p_reason text, p_generation uuid, p_expected_version timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
 case_mrn := orl_private.case_booking_key(patient.id,patient.mrn,patient.patient_source,patient.referring_hospital,patient.external_mrn);
 case_procedure := lower(regexp_replace(btrim(patient.surgery),'\s+',' ','g'));
 -- The slot trigger acquires this key too. Fail fast if a create holds it.
 if not pg_try_advisory_xact_lock(hashtextextended(case_mrn||chr(31)||case_procedure,0)) then
  raise exception 'Another case update is in progress. Reload and review before retrying.';
 end if;
 if exists(select 1 from public.orl_requests other
  join public.orl_ot_slots slot on slot.id=other.assigned_slot_id and slot.request_id=other.id
  where slot.session_id=target_day.id and other.id<>patient.id
   and case_mrn<>'' and orl_private.case_booking_key(other.id,other.mrn,other.patient_source,other.referring_hospital,other.external_mrn)=case_mrn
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
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_get_dashboard' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_dashboard(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  u public.orl_users%rowtype;
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  u:=public.orl_require_session(p_session_token);
  return jsonb_build_object(
    'draft',(select count(*) from public.orl_requests r where (u.role<>'STAFF' or r.created_by=u.id) and r.status='DRAFT'),
    'confirmed',(select count(*) from public.orl_requests r where (u.role<>'STAFF' or r.created_by=u.id) and r.status='CONFIRMED'),
    'scheduled',(select count(*) from public.orl_requests r where (u.role<>'STAFF' or r.created_by=u.id) and r.status='SCHEDULED'),
    'upcoming_ot',(select count(*) from public.orl_ot_sessions s where s.ot_date>=today and s.status='ACTIVE'),
    'reserved',(select count(*) from public.orl_ot_slots sl join public.orl_requests r on r.id=sl.request_id where sl.status='RESERVED' and (u.role<>'STAFF' or r.created_by=u.id)),
    'pending_cancellations',(select count(*) from public.orl_requests r where r.deletion_status='PENDING' and (u.role<>'STAFF' or r.created_by=u.id)),
    'postponed',(select count(*) from public.orl_requests r where r.postpone_count>0 and (u.role<>'STAFF' or r.created_by=u.id)),
    'available_month',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='AVAILABLE' and s.status='ACTIVE' and extract(year from s.ot_date)=extract(year from today) and extract(month from s.ot_date)=extract(month from today) and (u.role<>'STAFF' or sl.slot_type='MAIN')),
    'closed_month',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='CLOSED' and extract(year from s.ot_date)=extract(year from today) and extract(month from s.ot_date)=extract(month from today) and (u.role<>'STAFF' or sl.slot_type='MAIN')),
    'next_ot',coalesce((select jsonb_build_object(
      'date',s.ot_date,'day_name',s.day_name,'title',s.special_title,'admission_date',public.orl_admission_date(s.ot_date),
      'available',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='AVAILABLE' and (u.role<>'STAFF' or x.slot_type='MAIN')),
      'reserved',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='RESERVED' and (u.role<>'STAFF' or x.slot_type='MAIN')),
      'confirmed',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='CONFIRMED' and (u.role<>'STAFF' or x.slot_type='MAIN')),
      'closed',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='CLOSED' and (u.role<>'STAFF' or x.slot_type='MAIN'))
    ) from public.orl_ot_sessions s where s.ot_date>=today and s.status='ACTIVE' and not exists(select 1 from public.orl_holidays h where h.holiday_date=s.ot_date and h.is_active) order by s.ot_date limit 1),'null'::jsonb),
    'month_capacity',jsonb_build_object(
      'available',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='AVAILABLE' and s.status='ACTIVE' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or sl.slot_type='MAIN')),
      'reserved',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id join public.orl_requests r on r.id=sl.request_id where sl.status='RESERVED' and s.status='ACTIVE' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or r.created_by=u.id)),
      'confirmed',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id join public.orl_requests r on r.id=sl.request_id where sl.status='CONFIRMED' and s.status='ACTIVE' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or r.created_by=u.id)),
      'closed',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='CLOSED' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or sl.slot_type='MAIN'))
    ),
    'pending_actions',jsonb_build_object(
      'requests',case when u.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_requests where status='CONFIRMED') else 0 end,
      'cancellations',case when u.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_requests where deletion_status='PENDING') else 0 end,
      'reserved',case when u.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_ot_slots where status='RESERVED') else 0 end,
      'database_warnings',case when u.role='WEBMASTER' then ((select count(*) from public.orl_requests r where r.status='SCHEDULED' and r.assigned_slot_id is null)+(select count(*) from public.orl_ot_slots sl where (sl.request_id is null and sl.status in('RESERVED','CONFIRMED')) or (sl.request_id is not null and sl.status in('AVAILABLE','CLOSED')))) else 0 end
    ),
    'upcoming_admissions',coalesce((select jsonb_agg(to_jsonb(x) order by x.ot_date,x.slot_type,x.slot_number) from (
      select r.id,r.patient_name,r.mrn,r.surgery,s.ot_date,public.orl_admission_date(s.ot_date) admission_date,sl.slot_type,sl.slot_number,sl.status
      from public.orl_requests r join public.orl_ot_slots sl on sl.id=r.assigned_slot_id join public.orl_ot_sessions s on s.id=sl.session_id
      where s.ot_date>=today and s.status='ACTIVE' and sl.status in('RESERVED','CONFIRMED') and r.status in('CONFIRMED','SCHEDULED') and (u.role<>'STAFF' or r.created_by=u.id)
      order by s.ot_date,sl.slot_type,sl.slot_number limit 8
    )x),'[]'::jsonb),
    'postponed_alerts',coalesce((select jsonb_agg(to_jsonb(x) order by x.postpone_count desc,x.patient_name) from (
      select r.id,r.patient_name,r.mrn,r.surgery,r.postpone_count,s.ot_date
      from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id left join public.orl_ot_sessions s on s.id=sl.session_id
      where r.postpone_count>=2 and r.status<>'CANCELLED' and (u.role<>'STAFF' or r.created_by=u.id)
      order by r.postpone_count desc,r.updated_at desc limit 6
    )x),'[]'::jsonb),
    'special_days',coalesce((select jsonb_agg(to_jsonb(x) order by x.ot_date) from (
      select s.ot_date,s.day_name,s.special_title from public.orl_ot_sessions s where extract(year from s.ot_date)=extract(year from today) and trim(s.special_title)<>'' order by s.ot_date limit 8
    )x),'[]'::jsonb),
    'recent_activity',case when u.role='WEBMASTER' then coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc) from (
      select a.occurred_at,a.user_name,a.action,a.details from public.orl_audit_log a order by a.occurred_at desc limit 8
    )x),'[]'::jsonb) else '[]'::jsonb end
  );
end $function$
$baseline$) then raise exception '087 baseline differs: c1_read_orl_get_dashboard'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_dashboard(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  u public.orl_users%rowtype;
  today date := (now() at time zone 'Asia/Kuala_Lumpur')::date;
begin
  u:=public.orl_require_session(p_session_token);
  return jsonb_build_object(
    'draft',(select count(*) from public.orl_requests r where (u.role<>'STAFF' or r.created_by=u.id) and r.status='DRAFT'),
    'confirmed',(select count(*) from public.orl_requests r where (u.role<>'STAFF' or r.created_by=u.id) and r.status='CONFIRMED'),
    'scheduled',(select count(*) from public.orl_requests r where (u.role<>'STAFF' or r.created_by=u.id) and r.status='SCHEDULED'),
    'upcoming_ot',(select count(*) from public.orl_ot_sessions s where s.ot_date>=today and s.status='ACTIVE'),
    'reserved',(select count(*) from public.orl_ot_slots sl join public.orl_requests r on r.id=sl.request_id where sl.status='RESERVED' and (u.role<>'STAFF' or r.created_by=u.id)),
    'pending_cancellations',(select count(*) from public.orl_requests r where r.deletion_status='PENDING' and (u.role<>'STAFF' or r.created_by=u.id)),
    'postponed',(select count(*) from public.orl_requests r where r.postpone_count>0 and (u.role<>'STAFF' or r.created_by=u.id)),
    'available_month',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='AVAILABLE' and s.status='ACTIVE' and extract(year from s.ot_date)=extract(year from today) and extract(month from s.ot_date)=extract(month from today) and (u.role<>'STAFF' or sl.slot_type='MAIN')),
    'closed_month',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='CLOSED' and extract(year from s.ot_date)=extract(year from today) and extract(month from s.ot_date)=extract(month from today) and (u.role<>'STAFF' or sl.slot_type='MAIN')),
    'next_ot',coalesce((select jsonb_build_object(
      'date',s.ot_date,'day_name',s.day_name,'title',s.special_title,'admission_date',public.orl_admission_date(s.ot_date),
      'available',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='AVAILABLE' and (u.role<>'STAFF' or x.slot_type='MAIN')),
      'reserved',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='RESERVED' and (u.role<>'STAFF' or x.slot_type='MAIN')),
      'confirmed',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='CONFIRMED' and (u.role<>'STAFF' or x.slot_type='MAIN')),
      'closed',(select count(*) from public.orl_ot_slots x where x.session_id=s.id and x.status='CLOSED' and (u.role<>'STAFF' or x.slot_type='MAIN'))
    ) from public.orl_ot_sessions s where s.ot_date>=today and s.status='ACTIVE' and not exists(select 1 from public.orl_holidays h where h.holiday_date=s.ot_date and h.is_active) order by s.ot_date limit 1),'null'::jsonb),
    'month_capacity',jsonb_build_object(
      'available',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='AVAILABLE' and s.status='ACTIVE' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or sl.slot_type='MAIN')),
      'reserved',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id join public.orl_requests r on r.id=sl.request_id where sl.status='RESERVED' and s.status='ACTIVE' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or r.created_by=u.id)),
      'confirmed',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id join public.orl_requests r on r.id=sl.request_id where sl.status='CONFIRMED' and s.status='ACTIVE' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or r.created_by=u.id)),
      'closed',(select count(*) from public.orl_ot_slots sl join public.orl_ot_sessions s on s.id=sl.session_id where sl.status='CLOSED' and date_trunc('month',s.ot_date)=date_trunc('month',today) and (u.role<>'STAFF' or sl.slot_type='MAIN'))
    ),
    'pending_actions',jsonb_build_object(
      'requests',case when u.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_requests where status='CONFIRMED') else 0 end,
      'cancellations',case when u.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_requests where deletion_status='PENDING') else 0 end,
      'reserved',case when u.role in('ADMIN','WEBMASTER') then (select count(*) from public.orl_ot_slots where status='RESERVED') else 0 end,
      'database_warnings',case when u.role='WEBMASTER' then ((select count(*) from public.orl_requests r where r.status='SCHEDULED' and r.assigned_slot_id is null)+(select count(*) from public.orl_ot_slots sl where (sl.request_id is null and sl.status in('RESERVED','CONFIRMED')) or (sl.request_id is not null and sl.status in('AVAILABLE','CLOSED')))) else 0 end
    ),
    'upcoming_admissions',coalesce((select jsonb_agg(to_jsonb(x) order by x.ot_date,x.slot_type,x.slot_number) from (
      select r.id,r.patient_name,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn,r.surgery,s.ot_date,public.orl_admission_date(s.ot_date) admission_date,sl.slot_type,sl.slot_number,sl.status
      from public.orl_requests r join public.orl_ot_slots sl on sl.id=r.assigned_slot_id join public.orl_ot_sessions s on s.id=sl.session_id
      where s.ot_date>=today and s.status='ACTIVE' and sl.status in('RESERVED','CONFIRMED') and r.status in('CONFIRMED','SCHEDULED') and (u.role<>'STAFF' or r.created_by=u.id)
      order by s.ot_date,sl.slot_type,sl.slot_number limit 8
    )x),'[]'::jsonb),
    'postponed_alerts',coalesce((select jsonb_agg(to_jsonb(x) order by x.postpone_count desc,x.patient_name) from (
      select r.id,r.patient_name,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn,r.surgery,r.postpone_count,s.ot_date
      from public.orl_requests r left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id left join public.orl_ot_sessions s on s.id=sl.session_id
      where r.postpone_count>=2 and r.status<>'CANCELLED' and (u.role<>'STAFF' or r.created_by=u.id)
      order by r.postpone_count desc,r.updated_at desc limit 6
    )x),'[]'::jsonb),
    'special_days',coalesce((select jsonb_agg(to_jsonb(x) order by x.ot_date) from (
      select s.ot_date,s.day_name,s.special_title from public.orl_ot_sessions s where extract(year from s.ot_date)=extract(year from today) and trim(s.special_title)<>'' order by s.ot_date limit 8
    )x),'[]'::jsonb),
    'recent_activity',case when u.role='WEBMASTER' then coalesce((select jsonb_agg(to_jsonb(x) order by x.occurred_at desc) from (
      select a.occurred_at,a.user_name,a.action,a.details from public.orl_audit_log a order by a.occurred_at desc limit 8
    )x),'[]'::jsonb) else '[]'::jsonb end
  );
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_get_deletions' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_deletions(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
                                                                                                                                                                                                                                           declare v_user public.orl_users%rowtype;
                                                                                                                                                                                                                                           begin
                                                                                                                                                                                                                                             v_user:=public.orl_require_session(p_session_token);
                                                                                                                                                                                                                                               if v_user.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.'; end if;
                                                                                                                                                                                                                                                 return coalesce((
                                                                                                                                                                                                                                                     select jsonb_agg(jsonb_build_object(
                                                                                                                                                                                                                                                           'id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,
                                                                                                                                                                                                                                                                 'patient_ic',r.patient_ic,'mrn',r.mrn,'surgery',r.surgery,
                                                                                                                                                                                                                                                                       'status',r.status,'deletion_status',r.deletion_status,
                                                                                                                                                                                                                                                                             'requested_by',u.display_name,'reason',r.deletion_reason,
                                                                                                                                                                                                                                                                                   'requested_at',r.deletion_requested_at
                                                                                                                                                                                                                                                                                       ) order by case when r.deletion_status='PENDING' then 0 else 1 end,r.deletion_requested_at desc)
                                                                                                                                                                                                                                                                                           from public.orl_requests r
                                                                                                                                                                                                                                                                                               left join public.orl_users u on u.id=r.deletion_requested_by
                                                                                                                                                                                                                                                                                                   where r.deletion_status in('PENDING','APPROVED')
                                                                                                                                                                                                                                                                                                     ),'[]'::jsonb);
                                                                                                                                                                                                                                                                                                     end $function$
$baseline$) then raise exception '087 baseline differs: c1_read_orl_get_deletions'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_get_deletions(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
                                                                                                                                                                                                                                           declare v_user public.orl_users%rowtype;
                                                                                                                                                                                                                                           begin
                                                                                                                                                                                                                                             v_user:=public.orl_require_session(p_session_token);
                                                                                                                                                                                                                                               if v_user.role not in('ADMIN','WEBMASTER') then raise exception 'Admin access required.'; end if;
                                                                                                                                                                                                                                                 return coalesce((
                                                                                                                                                                                                                                                     select jsonb_agg(jsonb_build_object(
                                                                                                                                                                                                                                                           'id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,
                                                                                                                                                                                                                                                                 'patient_ic',r.patient_ic,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,'surgery',r.surgery,
                                                                                                                                                                                                                                                                       'status',r.status,'deletion_status',r.deletion_status,
                                                                                                                                                                                                                                                                             'requested_by',u.display_name,'reason',r.deletion_reason,
                                                                                                                                                                                                                                                                                   'requested_at',r.deletion_requested_at
                                                                                                                                                                                                                                                                                       ) order by case when r.deletion_status='PENDING' then 0 else 1 end,r.deletion_requested_at desc)
                                                                                                                                                                                                                                                                                           from public.orl_requests r
                                                                                                                                                                                                                                                                                               left join public.orl_users u on u.id=r.deletion_requested_by
                                                                                                                                                                                                                                                                                                   where r.deletion_status in('PENDING','APPROVED')
                                                                                                                                                                                                                                                                                                     ),'[]'::jsonb);
                                                                                                                                                                                                                                                                                                     end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='orl_private' and p.proname='c1_read_orl_subspecialty_statistics' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_subspecialty_statistics(p_session_token uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_sub text DEFAULT ''::text, p_specialist text DEFAULT ''::text, p_status text DEFAULT 'ACTIVE'::text, p_assignment text DEFAULT ''::text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; result jsonb;
begin
 u:=public.orl_require_session(p_session_token);
 if p_from>p_to then raise exception 'Start date must not be after end date.'; end if;
 if p_status is null or p_status not in('ACTIVE','PENDING','SCHEDULED','POSTPONED','APPROVED','COMPLETED','CANCELLED','REJECTED','ALL') then raise exception 'Invalid status filter.'; end if;
 if p_assignment is null or p_assignment not in('','ASSIGNED','UNASSIGNED') or p_offset is null or p_offset<0 then raise exception 'Invalid filter.'; end if;
 with scoped as (
  select r.id,r.request_number,r.patient_name,r.patient_ic,r.mrn,r.age,r.age_months,
   r.diagnosis,r.surgery,initcap(r.doctor) doctor,initcap(r.specialist) specialist,
   coalesce(nullif(trim(r.sub_specialty),''),'Unspecified') sub_specialty,
   r.status,r.postpone_count,r.created_at,r.assigned_slot_id,r.created_by,
   s.ot_date,sl.slot_type,sl.slot_number,
   case when s.ot_date is not null then s.ot_date else (r.created_at at time zone 'Asia/Kuala_Lumpur')::date end filter_date
  from public.orl_requests r
  left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
  left join public.orl_ot_sessions s on s.id=sl.session_id
  where r.status<>'DRAFT'
 ), filtered as (
  select * from scoped r where
   (p_from is null or filter_date>=p_from) and (p_to is null or filter_date<=p_to)
   and (coalesce(p_specialist,'')='' or lower(r.specialist) like '%'||lower(p_specialist)||'%')
   and (p_assignment='' or (p_assignment='ASSIGNED' and assigned_slot_id is not null) or (p_assignment='UNASSIGNED' and assigned_slot_id is null))
   and (p_status='ALL'
    or (p_status='ACTIVE' and status in('CONFIRMED','APPROVED','SCHEDULED'))
    or (p_status='PENDING' and status='CONFIRMED')
    or (p_status='POSTPONED' and postpone_count>0 and status in('CONFIRMED','APPROVED','SCHEDULED'))
    or (p_status not in('ACTIVE','PENDING','POSTPONED','ALL') and status=p_status))
 ), selected as (
  select * from filtered where coalesce(p_sub,'')='' or sub_specialty=p_sub

 ), page_rows as (
  select * from selected order by filter_date,id limit 100 offset p_offset
 )
 select jsonb_build_object(
  'scope','ALL_REQUESTS',
  'row_scope','ALL_REQUESTS',
  'row_total',(select count(*) from selected),
  'cards',coalesce((select jsonb_agg(jsonb_build_object('name',sub_specialty,'count',n) order by sub_specialty)
    from (select sub_specialty,count(*) n from filtered group by sub_specialty) counts),'[]'::jsonb),
  'total',(select count(*) from selected),
  'rows',coalesce((select jsonb_agg(to_jsonb(p) - 'assigned_slot_id' - 'created_by' order by filter_date,id) from page_rows p),'[]'::jsonb)
 ) into result;
 return result;
end $function$
$baseline$) then raise exception '087 baseline differs: c1_read_orl_subspecialty_statistics'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION orl_private.c1_read_orl_subspecialty_statistics(p_session_token uuid, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_sub text DEFAULT ''::text, p_specialist text DEFAULT ''::text, p_status text DEFAULT 'ACTIVE'::text, p_assignment text DEFAULT ''::text, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; result jsonb;
begin
 u:=public.orl_require_session(p_session_token);
 if p_from>p_to then raise exception 'Start date must not be after end date.'; end if;
 if p_status is null or p_status not in('ACTIVE','PENDING','SCHEDULED','POSTPONED','APPROVED','COMPLETED','CANCELLED','REJECTED','ALL') then raise exception 'Invalid status filter.'; end if;
 if p_assignment is null or p_assignment not in('','ASSIGNED','UNASSIGNED') or p_offset is null or p_offset<0 then raise exception 'Invalid filter.'; end if;
 with scoped as (
  select r.id,r.request_number,r.patient_name,r.patient_ic,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn,r.age,r.age_months,
   r.diagnosis,r.surgery,initcap(r.doctor) doctor,initcap(r.specialist) specialist,
   coalesce(nullif(trim(r.sub_specialty),''),'Unspecified') sub_specialty,
   r.status,r.postpone_count,r.created_at,r.assigned_slot_id,r.created_by,
   s.ot_date,sl.slot_type,sl.slot_number,
   case when s.ot_date is not null then s.ot_date else (r.created_at at time zone 'Asia/Kuala_Lumpur')::date end filter_date
  from public.orl_requests r
  left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
  left join public.orl_ot_sessions s on s.id=sl.session_id
  where r.status<>'DRAFT'
 ), filtered as (
  select * from scoped r where
   (p_from is null or filter_date>=p_from) and (p_to is null or filter_date<=p_to)
   and (coalesce(p_specialist,'')='' or lower(r.specialist) like '%'||lower(p_specialist)||'%')
   and (p_assignment='' or (p_assignment='ASSIGNED' and assigned_slot_id is not null) or (p_assignment='UNASSIGNED' and assigned_slot_id is null))
   and (p_status='ALL'
    or (p_status='ACTIVE' and status in('CONFIRMED','APPROVED','SCHEDULED'))
    or (p_status='PENDING' and status='CONFIRMED')
    or (p_status='POSTPONED' and postpone_count>0 and status in('CONFIRMED','APPROVED','SCHEDULED'))
    or (p_status not in('ACTIVE','PENDING','POSTPONED','ALL') and status=p_status))
 ), selected as (
  select * from filtered where coalesce(p_sub,'')='' or sub_specialty=p_sub

 ), page_rows as (
  select * from selected order by filter_date,id limit 100 offset p_offset
 )
 select jsonb_build_object(
  'scope','ALL_REQUESTS',
  'row_scope','ALL_REQUESTS',
  'row_total',(select count(*) from selected),
  'cards',coalesce((select jsonb_agg(jsonb_build_object('name',sub_specialty,'count',n) order by sub_specialty)
    from (select sub_specialty,count(*) n from filtered group by sub_specialty) counts),'[]'::jsonb),
  'total',(select count(*) from selected),
  'rows',coalesce((select jsonb_agg(to_jsonb(p) - 'assigned_slot_id' - 'created_by' order by filter_date,id) from page_rows p),'[]'::jsonb)
 ) into result;
 return result;
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_db_clear_history' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_db_clear_history(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$
$baseline$) then raise exception '087 baseline differs: orl_db_clear_history'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_db_clear_history(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype; g uuid; items jsonb;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role is distinct from 'WEBMASTER' then raise exception 'Webmaster access required.' using errcode='42501'; end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 perform orl_private.c1_check_generation(g);
 select coalesce(jsonb_agg(to_jsonb(x) order by x.cleared_at desc,x.id desc),'[]'::jsonb) into items
 from (
  select h.id,h.ot_date,h.slot_type,h.slot_number,h.cleared_at,h.cleared_by,h.restored_at,
    r.request_number,r.patient_name,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn,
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
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_db_remove_patient' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_db_remove_patient(p_session_token uuid, p_password text, p_mode text, p_value text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; rec record; ids uuid[]; removed integer;
begin
  u:=public.orl_require_webmaster_password(p_session_token,p_password);
  -- Rare destructive operation: fail instead of racing normal writers.
  begin
    lock table public.orl_requests,public.orl_ot_slots in access exclusive mode nowait;
  exception when lock_not_available then
    raise exception 'System is busy. No patient removed. Refresh and retry after other actions finish.';
  end;
  if upper(p_mode)='REQUEST' then select array_agg(id) into ids from public.orl_requests where id=p_value::uuid;
  elsif upper(p_mode)='MRN' then select array_agg(id) into ids from public.orl_requests where lower(trim(mrn))=lower(trim(p_value));
  else raise exception 'Invalid removal mode.'; end if;
  if ids is null then raise exception 'No matching patient records found.'; end if;
  update public.orl_requests set assigned_slot_id=null,updated_at=now() where id=any(ids);
  for rec in select distinct sl.session_id from public.orl_ot_slots sl where sl.request_id=any(ids) loop
    update public.orl_ot_slots set request_id=null,status='AVAILABLE',updated_by=u.id,updated_at=now() where request_id=any(ids) and session_id=rec.session_id;
    perform public.orl_compact_main(rec.session_id,u.id);
  end loop;
  delete from public.orl_requests where id=any(ids); get diagnostics removed=row_count;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details) values(u.id,u.display_name,u.role,'DATABASE_PATIENT_REMOVAL','DATABASE',upper(p_mode)||':'||p_value,removed||' patient request record(s) permanently removed');
  return removed;
end $function$
$baseline$) then raise exception '087 baseline differs: orl_db_remove_patient'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_db_remove_patient(p_session_token uuid, p_password text, p_mode text, p_value text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare u public.orl_users%rowtype; rec record; ids uuid[]; removed integer;
begin
  u:=public.orl_require_webmaster_password(p_session_token,p_password);
  -- Rare destructive operation: fail instead of racing normal writers.
  begin
    lock table public.orl_requests,public.orl_ot_slots in access exclusive mode nowait;
  exception when lock_not_available then
    raise exception 'System is busy. No patient removed. Refresh and retry after other actions finish.';
  end;
  if upper(p_mode)='REQUEST' then select array_agg(id) into ids from public.orl_requests where id=p_value::uuid;
  elsif upper(p_mode)='MRN' then select array_agg(id) into ids from public.orl_requests where nullif(trim(p_value),'') is not null and lower(trim(mrn))=lower(trim(p_value));
  else raise exception 'Invalid removal mode.'; end if;
  if ids is null then raise exception 'No matching patient records found.'; end if;
  update public.orl_requests set assigned_slot_id=null,updated_at=now() where id=any(ids);
  for rec in select distinct sl.session_id from public.orl_ot_slots sl where sl.request_id=any(ids) loop
    update public.orl_ot_slots set request_id=null,status='AVAILABLE',updated_by=u.id,updated_at=now() where request_id=any(ids) and session_id=rec.session_id;
    perform public.orl_compact_main(rec.session_id,u.id);
  end loop;
  delete from public.orl_requests where id=any(ids); get diagnostics removed=row_count;
  insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details) values(u.id,u.display_name,u.role,'DATABASE_PATIENT_REMOVAL','DATABASE',upper(p_mode)||':'||p_value,removed||' patient request record(s) permanently removed');
  return removed;
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_get_ot_hold_requests' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_get_ot_hold_requests(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;g uuid;items jsonb;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role not in('ADMIN','WEBMASTER') then raise exception 'Admin or Webmaster access required.' using errcode='42501'; end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 perform orl_private.c1_check_generation(g);
 select coalesce(jsonb_agg(orl_private.c1_mask_json(jsonb_build_object(
  'id',r.id,'request_id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'mrn',r.mrn,
  'patient_ic',r.patient_ic,'surgery',r.surgery,'ot_date',s.ot_date,'slot_id',sl.id,'slot_type',sl.slot_type,'slot_number',sl.slot_number,
  'status',r.status,'ot_hold',r.ot_hold,'ot_hold_reason',r.ot_hold_reason,'ot_hold_at',r.ot_hold_at,'ot_hold_by',r.ot_hold_by,
  'updated_at',r.updated_at,'_ic_edit_version',r.updated_at,'generation',g),s.ot_date) order by r.ot_hold_at,r.id),'[]'::jsonb) into items
 from public.orl_requests r join public.orl_ot_slots sl on sl.id=r.assigned_slot_id and sl.request_id=r.id
 join public.orl_ot_sessions s on s.id=sl.session_id where r.ot_hold;
 return jsonb_build_object('generation',g,'requests',items);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_get_ot_hold_requests'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_get_ot_hold_requests(p_session_token uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;g uuid;items jsonb;
begin
 u:=public.orl_require_session(p_session_token);
 if u.role not in('ADMIN','WEBMASTER') then raise exception 'Admin or Webmaster access required.' using errcode='42501'; end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 perform orl_private.c1_check_generation(g);
 select coalesce(jsonb_agg(orl_private.c1_mask_json(jsonb_build_object(
  'id',r.id,'request_id',r.id,'request_number',r.request_number,'patient_name',r.patient_name,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,'mrn',r.mrn,
  'patient_ic',r.patient_ic,'surgery',r.surgery,'ot_date',s.ot_date,'slot_id',sl.id,'slot_type',sl.slot_type,'slot_number',sl.slot_number,
  'status',r.status,'ot_hold',r.ot_hold,'ot_hold_reason',r.ot_hold_reason,'ot_hold_at',r.ot_hold_at,'ot_hold_by',r.ot_hold_by,
  'updated_at',r.updated_at,'_ic_edit_version',r.updated_at,'generation',g),s.ot_date) order by r.ot_hold_at,r.id),'[]'::jsonb) into items
 from public.orl_requests r join public.orl_ot_slots sl on sl.id=r.assigned_slot_id and sl.request_id=r.id
 join public.orl_ot_sessions s on s.id=sl.session_id where r.ot_hold;
 return jsonb_build_object('generation',g,'requests',items);
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_ic_c1_remove' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_ic_c1_remove(p_session_token uuid, p_password text, p_mode text, p_value text, p_generation uuid, p_expected_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype; ids uuid[];
begin
  u:=public.orl_require_webmaster_password(p_session_token,p_password);
  perform orl_private.c1_check_generation(p_generation);
  lock table public.orl_requests,public.orl_ot_slots,orl_private.request_identity in access exclusive mode nowait;
  if upper(p_mode)='REQUEST' then select array_agg(id) into ids from public.orl_requests where id=p_value::uuid;
  elsif upper(p_mode)='MRN' then select array_agg(id) into ids from public.orl_requests where lower(trim(mrn))=lower(trim(p_value));
  else raise exception 'Invalid removal mode.'; end if;
  if ids is null then raise exception 'No matching patient records found.'; end if;
  if p_expected_ids is null or cardinality(p_expected_ids)=0
    or (select array_agg(x order by x) from unnest(ids) x) is distinct from
       (select array_agg(x order by x) from unnest(p_expected_ids) x) then
    raise exception 'Removal targets changed. Reload and review the records again.';
  end if;
  lock table orl_private.c3_reveal_lease in share row exclusive mode nowait;
  delete from orl_private.c3_reveal_lease where request_id=any(ids);
  delete from orl_private.request_identity where request_id=any(ids);
  return public.orl_db_remove_patient(p_session_token,p_password,p_mode,p_value);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_ic_c1_remove'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_ic_c1_remove(p_session_token uuid, p_password text, p_mode text, p_value text, p_generation uuid, p_expected_ids uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype; ids uuid[];
begin
  u:=public.orl_require_webmaster_password(p_session_token,p_password);
  perform orl_private.c1_check_generation(p_generation);
  lock table public.orl_requests,public.orl_ot_slots,orl_private.request_identity in access exclusive mode nowait;
  if upper(p_mode)='REQUEST' then select array_agg(id) into ids from public.orl_requests where id=p_value::uuid;
  elsif upper(p_mode)='MRN' then select array_agg(id) into ids from public.orl_requests where nullif(trim(p_value),'') is not null and lower(trim(mrn))=lower(trim(p_value));
  else raise exception 'Invalid removal mode.'; end if;
  if ids is null then raise exception 'No matching patient records found.'; end if;
  if p_expected_ids is null or cardinality(p_expected_ids)=0
    or (select array_agg(x order by x) from unnest(ids) x) is distinct from
       (select array_agg(x order by x) from unnest(p_expected_ids) x) then
    raise exception 'Removal targets changed. Reload and review the records again.';
  end if;
  lock table orl_private.c3_reveal_lease in share row exclusive mode nowait;
  delete from orl_private.c3_reveal_lease where request_id=any(ids);
  delete from orl_private.request_identity where request_id=any(ids);
  return public.orl_db_remove_patient(p_session_token,p_password,p_mode,p_value);
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_ic_undo_done' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_ic_undo_done(p_session_token uuid, p_password text, p_request_id uuid, p_slot_id uuid, p_reason text, p_generation uuid, p_expected_version timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;r public.orl_requests%rowtype;sl public.orl_ot_slots%rowtype;
 ot_day date;revision timestamptz;clean_reason text;case_mrn text;case_surgery text;
begin
 if p_password is null or length(p_password) not between 1 and 1024 then
  raise exception 'Current Webmaster password required.' using errcode='42501';
 end if;
 u:=public.orl_require_webmaster_password(p_session_token,p_password);
 if p_request_id is null or p_slot_id is null or p_expected_version is null or not isfinite(p_expected_version)
  or p_reason is null or length(p_reason)>4096 or p_reason !~ '[^[:space:]]' then
  raise exception 'A current patient selection and correction reason are required.';
 end if;
 perform orl_private.c1_check_generation(p_generation);
 -- Rare corrective action: prevent concurrent case creation AND clinical edits
 -- changing a different episode's duplicate key. Fail fast, never wait while
 -- holding this table fence for another workflow's slot/request/proposal locks.
 lock table public.orl_requests in share row exclusive mode nowait;
 perform 1 from public.orl_ot_slots
  where session_id=(select session_id from public.orl_ot_slots where id=p_slot_id)
  order by id for update nowait;
 select * into sl from public.orl_ot_slots where id=p_slot_id;
 select * into r from public.orl_requests where id=p_request_id for update nowait;
 if not found or r.updated_at is distinct from p_expected_version
  or r.assigned_slot_id is distinct from p_slot_id or sl.request_id is distinct from p_request_id
  or sl.status is distinct from 'CONFIRMED' or r.status is distinct from 'COMPLETED'
  or r.deletion_status is distinct from '' then
  raise exception 'The completed OT patient changed. Reload the schedule and review again.';
 end if;
 select ot_date into ot_day from public.orl_ot_sessions where id=sl.session_id for share nowait;
 if ot_day is null or ot_day>(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
  raise exception 'Undo Done is limited to an existing operation on today or a past OT date.';
 end if;
 case_mrn:=lower(btrim(coalesce(r.mrn,'')));
 case_surgery:=lower(regexp_replace(btrim(coalesce(r.surgery,'')),'\s+',' ','g'));
 if case_mrn='' or case_surgery='' then
  raise exception 'The existing episode must have an MRN and procedure before Undo Done.';
 end if;
 -- Match the existing creation/assignment case heuristic, not identity data.
 -- Try-lock also avoids a cycle with CREATE holding this key before INSERT.
 if not pg_try_advisory_xact_lock(hashtextextended(case_mrn||chr(31)||case_surgery,0)) then
  raise exception 'Another case update is in progress. Reload and review before retrying.';
 end if;
 if exists(select 1 from public.orl_requests other where other.id<>r.id
  and other.status not in('CANCELLED','COMPLETED','REJECTED')
  and lower(btrim(other.mrn))=case_mrn
  and lower(regexp_replace(btrim(other.surgery),'\s+',' ','g'))=case_surgery) then
  raise exception 'Undo Done rejected: another active episode has the same MRN and procedure.';
 end if;
 perform 1 from orl_private.booking_move_requests where request_id=r.id
  and generation=p_generation and status='PENDING' order by id for update nowait;
 revision:=greatest(clock_timestamp(),r.updated_at+interval '1 microsecond');
 -- Even a password accidentally pasted into the reason must never be audited.
 clean_reason:=orl_private.c1_redact_text(btrim(replace(p_reason,p_password,'[redacted]')));
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,'OT_DONE_REVERSED','REQUEST',r.id::text,
  jsonb_build_object('ot_date',ot_day,'slot_id',sl.id,'reason',clean_reason,
   'previous_status','COMPLETED','new_status','SCHEDULED','previous_hold',r.ot_hold,
   'original_completed_at',r.completed_at,'original_completed_by',r.completed_by)::text);
 -- Preserve the original OT_MARKED_DONE events; clear only the live markers.
 update public.orl_requests set status='SCHEDULED',completed_at=null,completed_by=null,updated_at=revision where id=r.id;
 update orl_private.booking_move_requests set status='INVALIDATED',updated_at=revision
  where request_id=r.id and generation=p_generation and status='PENDING';
 return jsonb_build_object('request_id',r.id,'slot_id',sl.id,'status','SCHEDULED','action','UNDO_DONE','ot_hold',r.ot_hold);
end $function$
$baseline$) then raise exception '087 baseline differs: orl_ic_undo_done'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_ic_undo_done(p_session_token uuid, p_password text, p_request_id uuid, p_slot_id uuid, p_reason text, p_generation uuid, p_expected_version timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u public.orl_users%rowtype;r public.orl_requests%rowtype;sl public.orl_ot_slots%rowtype;
 ot_day date;revision timestamptz;clean_reason text;case_mrn text;case_surgery text;
begin
 if p_password is null or length(p_password) not between 1 and 1024 then
  raise exception 'Current Webmaster password required.' using errcode='42501';
 end if;
 u:=public.orl_require_webmaster_password(p_session_token,p_password);
 if p_request_id is null or p_slot_id is null or p_expected_version is null or not isfinite(p_expected_version)
  or p_reason is null or length(p_reason)>4096 or p_reason !~ '[^[:space:]]' then
  raise exception 'A current patient selection and correction reason are required.';
 end if;
 perform orl_private.c1_check_generation(p_generation);
 -- Rare corrective action: prevent concurrent case creation AND clinical edits
 -- changing a different episode's duplicate key. Fail fast, never wait while
 -- holding this table fence for another workflow's slot/request/proposal locks.
 lock table public.orl_requests in share row exclusive mode nowait;
 perform 1 from public.orl_ot_slots
  where session_id=(select session_id from public.orl_ot_slots where id=p_slot_id)
  order by id for update nowait;
 select * into sl from public.orl_ot_slots where id=p_slot_id;
 select * into r from public.orl_requests where id=p_request_id for update nowait;
 if not found or r.updated_at is distinct from p_expected_version
  or r.assigned_slot_id is distinct from p_slot_id or sl.request_id is distinct from p_request_id
  or sl.status is distinct from 'CONFIRMED' or r.status is distinct from 'COMPLETED'
  or r.deletion_status is distinct from '' then
  raise exception 'The completed OT patient changed. Reload the schedule and review again.';
 end if;
 select ot_date into ot_day from public.orl_ot_sessions where id=sl.session_id for share nowait;
 if ot_day is null or ot_day>(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date then
  raise exception 'Undo Done is limited to an existing operation on today or a past OT date.';
 end if;
 case_mrn:=orl_private.case_booking_key(r.id,r.mrn,r.patient_source,r.referring_hospital,r.external_mrn);
 case_surgery:=lower(regexp_replace(btrim(coalesce(r.surgery,'')),'\s+',' ','g'));
 if case_mrn='' or case_surgery='' then
  raise exception 'The existing episode must have an MRN and procedure before Undo Done.';
 end if;
 -- Match the existing creation/assignment case heuristic, not identity data.
 -- Try-lock also avoids a cycle with CREATE holding this key before INSERT.
 if not pg_try_advisory_xact_lock(hashtextextended(case_mrn||chr(31)||case_surgery,0)) then
  raise exception 'Another case update is in progress. Reload and review before retrying.';
 end if;
 if exists(select 1 from public.orl_requests other where other.id<>r.id
  and other.status not in('CANCELLED','COMPLETED','REJECTED')
  and orl_private.case_booking_key(other.id,other.mrn,other.patient_source,other.referring_hospital,other.external_mrn)=case_mrn
  and lower(regexp_replace(btrim(other.surgery),'\s+',' ','g'))=case_surgery) then
  raise exception 'Undo Done rejected: another active episode has the same MRN and procedure.';
 end if;
 perform 1 from orl_private.booking_move_requests where request_id=r.id
  and generation=p_generation and status='PENDING' order by id for update nowait;
 revision:=greatest(clock_timestamp(),r.updated_at+interval '1 microsecond');
 -- Even a password accidentally pasted into the reason must never be audited.
 clean_reason:=orl_private.c1_redact_text(btrim(replace(p_reason,p_password,'[redacted]')));
 insert into public.orl_audit_log(user_id,user_name,user_role,action,record_type,record_id,details)
 values(u.id,u.display_name,u.role,'OT_DONE_REVERSED','REQUEST',r.id::text,
  jsonb_build_object('ot_date',ot_day,'slot_id',sl.id,'reason',clean_reason,
   'previous_status','COMPLETED','new_status','SCHEDULED','previous_hold',r.ot_hold,
   'original_completed_at',r.completed_at,'original_completed_by',r.completed_by)::text);
 -- Preserve the original OT_MARKED_DONE events; clear only the live markers.
 update public.orl_requests set status='SCHEDULED',completed_at=null,completed_by=null,updated_at=revision where id=r.id;
 update orl_private.booking_move_requests set status='INVALIDATED',updated_at=revision
  where request_id=r.id and generation=p_generation and status='PENDING';
 return jsonb_build_object('request_id',r.id,'slot_id',sl.id,'status','SCHEDULED','action','UNDO_DONE','ot_hold',r.ot_hold);
end $function$
;

do $guard$ begin
 if not exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='orl_check_duplicate_request' and replace(pg_get_functiondef(p.oid),chr(13),'')=$baseline$CREATE OR REPLACE FUNCTION public.orl_check_duplicate_request(p_session_token uuid, p_mrn text, p_surgery text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
  v_mrn text:=lower(trim(coalesce(p_mrn,'')));
  v_surgery text:=lower(regexp_replace(trim(coalesce(p_surgery,'')),'\s+',' ','g'));
  v_matches jsonb;
begin
  v_user:=public.orl_require_session(p_session_token);
  if v_mrn='' then return jsonb_build_object('has_active',false,'exact_count',0,'matches','[]'::jsonb); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,
    'request_number',r.request_number,
    'patient_name',r.patient_name,
    'mrn',r.mrn,
    'surgery',r.surgery,
    'diagnosis',r.diagnosis,
    'status',r.status,
    'deletion_status',r.deletion_status,
    'ot_date',s.ot_date,
    'slot_type',sl.slot_type,
    'slot_number',sl.slot_number,
    'exact',v_surgery<>'' and lower(regexp_replace(trim(r.surgery),'\s+',' ','g'))=v_surgery
  ) order by r.created_at desc),'[]'::jsonb)
  into v_matches
  from public.orl_requests r
  left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
  left join public.orl_ot_sessions s on s.id=sl.session_id
  where lower(trim(r.mrn))=v_mrn
    and r.status not in('CANCELLED','COMPLETED','REJECTED');

  return jsonb_build_object(
    'has_active',jsonb_array_length(v_matches)>0,
    'exact_count',(select count(*) from jsonb_array_elements(v_matches) item where coalesce((item->>'exact')::boolean,false)),
    'matches',v_matches
  );
end $function$
$baseline$) then raise exception '087 baseline differs: orl_check_duplicate_request'; end if;
end $guard$;
CREATE OR REPLACE FUNCTION public.orl_check_duplicate_request(p_session_token uuid, p_mrn text, p_surgery text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_user public.orl_users%rowtype;
  v_mrn text:=lower(trim(coalesce(p_mrn,'')));
  v_surgery text:=lower(regexp_replace(trim(coalesce(p_surgery,'')),'\s+',' ','g'));
  v_matches jsonb;
begin
  v_user:=public.orl_require_session(p_session_token);
  if v_mrn='' then return jsonb_build_object('has_active',false,'exact_count',0,'matches','[]'::jsonb); end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,
    'request_number',r.request_number,
    'patient_name',r.patient_name,
    'mrn',r.mrn,'patient_source',r.patient_source,'referring_hospital',r.referring_hospital,'external_mrn',r.external_mrn,
    'surgery',r.surgery,
    'diagnosis',r.diagnosis,
    'status',r.status,
    'deletion_status',r.deletion_status,
    'ot_date',s.ot_date,
    'slot_type',sl.slot_type,
    'slot_number',sl.slot_number,
    'exact',v_surgery<>'' and lower(regexp_replace(trim(r.surgery),'\s+',' ','g'))=v_surgery
  ) order by r.created_at desc),'[]'::jsonb)
  into v_matches
  from public.orl_requests r
  left join public.orl_ot_slots sl on sl.id=r.assigned_slot_id
  left join public.orl_ot_sessions s on s.id=sl.session_id
  where (lower(trim(r.mrn))=v_mrn or
    (r.patient_source='EXTERNAL' and btrim(r.external_mrn)<>'' and
      orl_private.case_mrn_key('',r.patient_source,r.referring_hospital,r.external_mrn)=v_mrn))
    and r.status not in('CANCELLED','COMPLETED','REJECTED');

  return jsonb_build_object(
    'has_active',jsonb_array_length(v_matches)>0,
    'exact_count',(select count(*) from jsonb_array_elements(v_matches) item where coalesce((item->>'exact')::boolean,false)),
    'matches',v_matches
  );
end $function$
;

commit;
