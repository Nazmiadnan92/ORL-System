-- Let staff find cases already visible on OT Schedule by name or MRN.
-- Protected IC matching retains its original access rules.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $baseline$
declare fn regprocedure:=to_regprocedure('public.orl_ic_c6_find_patient(uuid,text,text,text)');
begin
 if not exists(select 1 from pg_proc where oid=fn and prosecdef
   and proconfig @> array['search_path=""']
   and md5(replace(prosrc,chr(13),''))='188438e572926aa24ef123a30e9eb7df') then
  raise exception '073: patient search baseline differs. Inspect before continuing.';
 end if;
 if has_function_privilege('anon',fn,'EXECUTE')
   or has_function_privilege('authenticated',fn,'EXECUTE')
   or not has_function_privilege('service_role',fn,'EXECUTE') then
  raise exception '073: patient search grants differ.';
 end if;
end $baseline$;

create or replace function public.orl_ic_c6_find_patient(p_session_token uuid,p_search text,p_search_key_id text,p_search_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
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
end $$;

commit;
