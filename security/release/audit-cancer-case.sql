-- 072: catalog-only verification. Returns eight booleans, no clinical data.
begin read only;
set local statement_timeout='30s';
with reviewed(category,signature,body_hashes,configuration,access_scope) as (values
 ('writer','public.orl_ic_c1_create_072(uuid,uuid,jsonb,jsonb,jsonb,uuid)',array['7f2c4be56aa77df83fa13740db897d22'],'search_path=""','service'),
 ('writer','public.orl_ic_c1_mutate_072(uuid,text,uuid,uuid,uuid,jsonb,text,text,text,jsonb,jsonb,uuid,timestamptz)',array['c3b503843c94421f6d7d273a6ca63ecd'],'search_path=""','service'),
 ('writer','public.orl_ic_past_case_save_072(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',array['30d7daefe2054667a7943ed555c85c52'],'search_path=""','service'),
 ('writer','public.orl_ic_past_case_save(uuid,text,text,uuid,uuid,jsonb,text,text,jsonb,jsonb,uuid,text,timestamptz)',array['7a0d6d4a04aedd2ec541ef71223bbe20'],'search_path=""','service'),
 ('projection','orl_private.c1_mask_json(jsonb,date)',array['e2dd3343682f0bfec2afb536a94e67fe'],'search_path=""','private'),
 ('projection','orl_private.past_case_record(uuid)',array['23ef3cc0a055fbd6ed4a21b603d81315'],'search_path=""','private'),
 ('projection','public.orl_db_import_locked(uuid,text,jsonb)',array['0f203f63646c343dbcdacbf77e7953da'],'search_path=public, extensions','private'),
 ('projection','public.orl_db_export(uuid,text)',array['685f55c7c5c33548eb79933d3beeb16d','e3ca01db6ff28a4a095eaa5addf2e192'],'search_path=public, extensions','private'),
 ('guard','public.orl_ic_c1_create(uuid,uuid,jsonb,jsonb,jsonb,uuid)',array['8ba1afeb0fbb4cb176cb02633ffbf99f'],'search_path=""','service'),
 ('guard','orl_private.c1_create_core(uuid,uuid,jsonb)',array['6495cd42f775e53823dabefd4bde8ea6'],'search_path=public, extensions','private'),
 ('guard','public.orl_edit_scheduled_request_checked(uuid,uuid,jsonb,text,uuid)',array['83567629ce4b31f8c9bd361f5384b6ff'],'search_path=public, extensions','private'),
 ('guard','public.orl_ic_c1_mutate(uuid,text,uuid,uuid,uuid,jsonb,text,text,text,jsonb,jsonb,uuid,timestamptz)',array['3b951b49b1638b8bb268e8fc972074a0'],'search_path=""','service'),
 ('guard','public.orl_ic_past_case_view(uuid,uuid)',array['42e133e4521e0766919b6f8f7bcd53b2'],'search_path=""','service'),
 ('guard','public.orl_require_session(uuid)',array['ba9d29923e7269729c8025bf1e266208'],'search_path=""','private'),
 ('guard','orl_private.c1_check_generation(uuid)',array['5c654a99ad55c29ba66b9b74371c8239'],'search_path=""','private'),
 ('guard','orl_private.c1_redact_text(text)',array['aea30f10772d86163fb1aa4e2362fac3'],'search_path=""','private'),
 ('assignment','public.orl_booking_assign_view(uuid,uuid)',array['22512869668d90879f91082d9899ace9'],'search_path=""','browser'),
 ('assignment','public.orl_booking_assign_existing(uuid,uuid,uuid,timestamptz,uuid)',array['db0893a9df012b4bd359b30b6bce1526'],'search_path=""','browser')
), inspect as (
 select r.*,p.oid,p.proowner,p.proacl,p.oid is not null and p.prosecdef and p.proconfig is not distinct from array[r.configuration]
  and p.proowner=(select proowner from pg_proc where oid=to_regprocedure('public.orl_require_session(uuid)'))
  and md5(replace(p.prosrc,chr(13),''))=any(r.body_hashes) as body_ok
 from reviewed r left join pg_proc p on p.oid=to_regprocedure(r.signature)
)
select jsonb_build_object(
 'request_flag',exists(select 1 from pg_attribute a join pg_attrdef d on (d.adrelid,d.adnum)=(a.attrelid,a.attnum)
   where a.attrelid=to_regclass('public.orl_requests') and a.attname='is_cancer' and not a.attisdropped
    and a.atttypid='boolean'::regtype and a.attnotnull and a.attgenerated='' and a.attidentity=''
    and pg_get_expr(d.adbin,d.adrelid)='false'),
 'reviewed_writers',not exists(select 1 from inspect where category='writer' and body_ok is not true)
  and (select count(*)=3 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in('orl_ic_c1_create_072','orl_ic_c1_mutate_072','orl_ic_past_case_save_072')),
 'reviewed_read_restore',not exists(select 1 from inspect where category='projection' and body_ok is not true),
 'protected_dependencies',not exists(select 1 from inspect where category='guard' and body_ok is not true),
 'role_boundaries',not exists(select 1 from inspect i where i.oid is null
    or has_function_privilege('anon',i.oid,'EXECUTE') is distinct from (access_scope='browser')
    or has_function_privilege('authenticated',i.oid,'EXECUTE') is distinct from (access_scope='browser')
    or has_function_privilege('service_role',i.oid,'EXECUTE') is distinct from (access_scope='service')
    or exists(select 1 from aclexplode(coalesce(i.proacl,acldefault('f',i.proowner))) a where a.grantee=0
      or (a.grantee<>i.proowner and (a.is_grantable or (i.signature like '%\_072(%' escape '\' and a.grantee<>'service_role'::regrole))))),
 'browser_tables_closed',not exists(select 1 from unnest(array['anon','authenticated']) client
   cross join unnest(array['public.orl_requests','public.orl_ot_slots','public.orl_ot_sessions','public.orl_audit_log']) relation
   where to_regclass(relation) is null or has_table_privilege(client,to_regclass(relation),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(client,to_regclass(relation),'SELECT,INSERT,UPDATE,REFERENCES'))
  and exists(select 1 from pg_class where oid=to_regclass('public.orl_requests') and relrowsecurity),
 'identity_protected',exists(select 1 from pg_class where oid=to_regclass('orl_private.request_identity') and relrowsecurity and relforcerowsecurity)
  and not exists(select 1 from unnest(array['anon','authenticated','service_role']) client
   where has_table_privilege(client,to_regclass('orl_private.request_identity'),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    or has_any_column_privilege(client,to_regclass('orl_private.request_identity'),'SELECT,INSERT,UPDATE,REFERENCES')),
 'assignment_preserved',not exists(select 1 from inspect where category='assignment' and body_ok is not true)
  and exists(select 1 from pg_trigger where tgrelid=to_regclass('public.orl_ot_slots') and tgname='orl_booking_same_date_guard'
    and tgfoid=to_regprocedure('orl_private.booking_same_date_guard()') and not tgisinternal and tgtype=23 and tgenabled in('O','A'))
);
rollback;
