-- A clinician-selected marker for this operation episode, never inferred from diagnosis.
-- No patient UPDATE, slot movement or audit mutation during installation.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

-- Keep this block catalog-only: the release installer also runs it read-only.
do $baseline$
declare item record; fn oid; owner_oid oid;
begin
 select proowner into owner_oid from pg_proc where oid=to_regprocedure('public.orl_require_session(uuid)');
 if exists(select 1 from pg_attribute where attrelid='public.orl_requests'::regclass and attname='is_cancer' and not attisdropped)
  or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
   and p.proname in('orl_ic_c1_create_072','orl_ic_c1_mutate_072','orl_ic_past_case_save_072')) then
  raise exception '072: feature already exists or installation is partial. Inspect before retrying.';
 end if;
 for item in select * from (values
  ('orl_private.c1_mask_json(jsonb,date)',array['c0f13f6252204154dd0e860a1b1ba476'],'search_path=""','private'),
  ('orl_private.past_case_record(uuid)',array['12ad709e1348ca80146fd1c84427001d'],'search_path=""','private'),
  ('public.orl_db_import_locked(uuid,text,jsonb)',array['6523523d8a3ab3d67daa82a07d73fa4f'],'search_path=public, extensions','private'),
  ('public.orl_db_export(uuid,text)',array['685f55c7c5c33548eb79933d3beeb16d','e3ca01db6ff28a4a095eaa5addf2e192'],'search_path=public, extensions','private'),
  ('public.orl_require_session(uuid)',array['ba9d29923e7269729c8025bf1e266208'],'search_path=""','private'),
  ('orl_private.c1_create_core(uuid,uuid,jsonb)',array['6495cd42f775e53823dabefd4bde8ea6'],'search_path=public, extensions','private'),
  ('public.orl_edit_scheduled_request_checked(uuid,uuid,jsonb,text,uuid)',array['83567629ce4b31f8c9bd361f5384b6ff'],'search_path=public, extensions','private'),
  ('public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',array['163c7e2855fe88f37f3360aec891158c'],'search_path=""','service'),
  ('public.orl_ic_c1_create(uuid,uuid,jsonb,jsonb,jsonb,uuid)',array['8ba1afeb0fbb4cb176cb02633ffbf99f'],'search_path=""','service'),
  ('public.orl_ic_c1_mutate(uuid,text,uuid,uuid,uuid,jsonb,text,text,text,jsonb,jsonb,uuid,timestamptz)',array['3b951b49b1638b8bb268e8fc972074a0'],'search_path=""','service'),
  ('public.orl_booking_assign_existing(uuid,uuid,uuid,timestamptz,uuid)',array['db0893a9df012b4bd359b30b6bce1526'],'search_path=""','browser')
 ) v(signature,hashes,configuration,access_scope) loop
  fn:=to_regprocedure(item.signature);
  if not coalesce((select p.prosecdef and p.proowner=owner_oid and p.proconfig=array[item.configuration]
    and md5(replace(p.prosrc,chr(13),''))=any(item.hashes) from pg_proc p where p.oid=fn),false)
   or has_function_privilege('anon',fn,'EXECUTE') is distinct from (item.access_scope='browser')
   or has_function_privilege('authenticated',fn,'EXECUTE') is distinct from (item.access_scope='browser')
   or has_function_privilege('service_role',fn,'EXECUTE') is distinct from (item.access_scope='service')
   or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
     where p.oid=fn and (a.grantee=0 or (a.grantee<>p.proowner and a.is_grantable))) then
   raise exception '072: reviewed baseline differs: %. Nothing installed.',item.signature;
  end if;
 end loop;
 if not coalesce((select relrowsecurity from pg_class where oid=to_regclass('public.orl_requests')),false)
  or exists(select 1 from unnest(array['anon','authenticated']) client where
   has_table_privilege(client,'public.orl_requests','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
   or has_any_column_privilege(client,'public.orl_requests','SELECT,INSERT,UPDATE,REFERENCES')) then
  raise exception '072: request access differs. Nothing installed.';
 end if;
end $baseline$;

alter table public.orl_requests add column is_cancer boolean not null default false;

-- Patch only the already-authorized projections and the existing protected restore/historical
-- writer. Never return a wider patient object or replace the historical before/after audit.
do $patches$
declare item record;fn regprocedure;src text;definition text;before_acl aclitem[];
begin
 for item in select * from (values
  ('orl_private.c1_mask_json(jsonb,date)',2,
   $old$'_ic_edit_version',r.updated_at,'ot_hold',r.ot_hold$old$,
   $new$'_ic_edit_version',r.updated_at,'is_cancer',r.is_cancer,'ot_hold',r.ot_hold$new$),
  ('orl_private.past_case_record(uuid)',1,
   $old$'diagnosis',r.diagnosis,'surgery',r.surgery$old$,
   $new$'diagnosis',r.diagnosis,'is_cancer',r.is_cancer,'surgery',r.surgery$new$),
  ('public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',1,
   $old$'phone','remark','patient_ic'];$old$,
   $new$'phone','remark','patient_ic','is_cancer'];$new$),
  ('public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',1,
   $old$(k not in('age','age_months') and jsonb_typeof(v) is distinct from 'string')$old$,
   $new$(k='is_cancer' and jsonb_typeof(v) is distinct from 'boolean')
   or (k not in('age','age_months','is_cancer') and jsonb_typeof(v) is distinct from 'string')$new$),
  ('public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',1,
   $old$update public.orl_requests set patient_name=btrim(clean->>'patient_name')$old$,
   $new$update public.orl_requests set is_cancer=coalesce((clean->>'is_cancer')::boolean,r.is_cancer),patient_name=btrim(clean->>'patient_name')$new$),
  ('public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',1,
   $old$insert into public.orl_requests(id,request_number,patient_ic,patient_name,mrn,$old$,
   $new$insert into public.orl_requests(is_cancer,id,request_number,patient_ic,patient_name,mrn,$new$),
  ('public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',1,
   $old$values(p_request_id,request_number,display,btrim(clean->>'patient_name')$old$,
   $new$values(coalesce((clean->>'is_cancer')::boolean,false),p_request_id,request_number,display,btrim(clean->>'patient_name')$new$),
  ('public.orl_db_import_locked(uuid,text,jsonb)',1,
   $old$  delete from public.orl_ot_slots where true;$old$,
   $new$  if exists(select 1 from jsonb_array_elements(p_backup->'requests') br
   where br ? 'is_cancer' and jsonb_typeof(br->'is_cancer') is distinct from 'boolean') then
   raise exception 'Backup Cancer case marker must be true or false. No data changed.';
  end if;
  delete from public.orl_ot_slots where true;$new$),
  ('public.orl_db_import_locked(uuid,text,jsonb)',1,
   $old$insert into public.orl_requests(ot_hold,ot_hold_reason,$old$,
   $new$insert into public.orl_requests(is_cancer,ot_hold,ot_hold_reason,$new$),
  ('public.orl_db_import_locked(uuid,text,jsonb)',1,
   $old$values(coalesce(r.ot_hold,false),orl_private.c1_redact_text$old$,
   $new$values(coalesce(r.is_cancer,false),coalesce(r.ot_hold,false),orl_private.c1_redact_text$new$)
 ) v(signature,required_occurrences,old_part,new_part) loop
  fn:=to_regprocedure(item.signature);
  select replace(prosrc,chr(13),''),proacl into strict src,before_acl from pg_proc where oid=fn;
  if (length(src)-length(replace(src,item.old_part,'')))/length(item.old_part)<>item.required_occurrences then
   raise exception '072: reviewed patch target differs: %.',item.signature;
  end if;
  definition:=replace(replace(pg_get_functiondef(fn),chr(13),''),src,replace(src,item.old_part,item.new_part));
  execute definition;
  if not exists(select 1 from pg_proc where oid=fn and proacl is not distinct from before_acl and prosecdef) then
   raise exception '072: permissions changed: %.',item.signature;
  end if;
 end loop;
end $patches$;

-- Version-specific routes make a flagged operation fail on a pre-072 database;
-- callers must not fall back to a legacy writer which does not know this marker.
-- No new direct table grants. The existing writer owns role, slot, version, restore and
-- idempotency checks, and holds the appropriate row locks through our transaction.
create function public.orl_ic_c1_create_072(p_session_token uuid,p_request_id uuid,p_data jsonb,
 p_envelope jsonb,p_search jsonb,p_generation uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare saved uuid;
begin
 if jsonb_typeof(p_data->'is_cancer') is distinct from 'boolean' then
  raise exception 'Cancer case must be true or false.' using errcode='22023';
 end if;
 saved:=public.orl_ic_c1_create(p_session_token,p_request_id,p_data-'is_cancer',p_envelope,p_search,p_generation);
 if saved is null or saved is distinct from p_request_id then raise exception 'Create result was not confirmed.'; end if;
 update public.orl_requests set is_cancer=(p_data->>'is_cancer')::boolean where id=saved;
 if not found then raise exception 'Create result was not confirmed.'; end if;
 return saved;
end $$;
revoke all on function public.orl_ic_c1_create_072(uuid,uuid,jsonb,jsonb,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_c1_create_072(uuid,uuid,jsonb,jsonb,jsonb,uuid) to service_role;

create function public.orl_ic_c1_mutate_072(p_session_token uuid,p_operation text,p_from_slot uuid,p_to_slot uuid,
 p_expected_request uuid,p_data jsonb,p_action text,p_reason text,p_ic_mode text,p_envelope jsonb,p_search jsonb,
 p_generation uuid,p_expected_version timestamptz)
returns text language plpgsql security definer set search_path='' as $$
declare result text;
begin
 if jsonb_typeof(p_data->'is_cancer') is distinct from 'boolean' or p_operation is distinct from 'EDIT'
  or p_action is distinct from 'CONFIRM' or p_to_slot is not null then
  raise exception 'Save a Cancer case change through Edit only.' using errcode='22023';
 end if;
 result:=public.orl_ic_c1_mutate(p_session_token,p_operation,p_from_slot,p_to_slot,p_expected_request,
  p_data-'is_cancer',p_action,p_reason,p_ic_mode,p_envelope,p_search,p_generation,p_expected_version);
 if result is distinct from 'UPDATED' then raise exception 'Edit result was not confirmed.'; end if;
 update public.orl_requests set is_cancer=(p_data->>'is_cancer')::boolean where id=p_expected_request and assigned_slot_id=p_from_slot;
 if not found then raise exception 'Edit result was not confirmed.'; end if;
 return result;
end $$;
revoke all on function public.orl_ic_c1_mutate_072(uuid,text,uuid,uuid,uuid,jsonb,text,text,text,jsonb,jsonb,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_c1_mutate_072(uuid,text,uuid,uuid,uuid,jsonb,text,text,text,jsonb,jsonb,uuid,timestamptz) to service_role;

create function public.orl_ic_past_case_save_072(p_session_token uuid,p_password text,p_mode text,p_slot_id uuid,
 p_request_id uuid,p_data jsonb,p_reason text,p_ic_mode text,p_envelope jsonb,p_search jsonb,
 p_generation uuid,p_snapshot text,p_expected_version timestamptz)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if jsonb_typeof(p_data->'is_cancer') is distinct from 'boolean' then
  raise exception 'Cancer case must be true or false.' using errcode='22023';
 end if;
 return public.orl_ic_past_case_save(p_session_token,p_password,p_mode,p_slot_id,p_request_id,p_data,p_reason,
  p_ic_mode,p_envelope,p_search,p_generation,p_snapshot,p_expected_version);
end $$;
revoke all on function public.orl_ic_past_case_save_072(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.orl_ic_past_case_save_072(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz) to service_role;

do $verify$
declare fn oid;
begin
 for fn in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
  and p.proname in('orl_ic_c1_create_072','orl_ic_c1_mutate_072','orl_ic_past_case_save_072') loop
  if has_function_privilege('anon',fn,'EXECUTE') or has_function_privilege('authenticated',fn,'EXECUTE')
   or not has_function_privilege('service_role',fn,'EXECUTE')
   or not exists(select 1 from pg_proc p where p.oid=fn and p.prosecdef and p.proconfig=array['search_path=""']
     and p.proowner=(select proowner from pg_proc where oid='public.orl_require_session(uuid)'::regprocedure))
   or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
     where p.oid=fn and (a.grantee=0 or (a.grantee<>p.proowner and (a.grantee<>'service_role'::regrole or a.is_grantable)))) then
   raise exception '072: protected endpoint permissions differ. Rolled back.';
  end if;
 end loop;
end $verify$;
notify pgrst,'reload schema';
commit;
