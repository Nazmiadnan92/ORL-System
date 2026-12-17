-- Allow Admin to use the current browser OT List with the same password and audit checks.
begin;
set local lock_timeout='5s';

do $migration$
declare
 item record; fn regprocedure; body text; definition text; permissions aclitem[]; owner_id oid;
begin
 for item in select * from (values
  ('public.orl_ot_list_draft(uuid,uuid,uuid)','a0a99ead74aa47b863350f8c8e66e555','actor'),
  ('public.orl_ot_list_draft_save(uuid,uuid,uuid,bigint,text,uuid,jsonb)','e986d9191aaac18abcab9791e076bf8c','actor'),
  ('public.orl_ic_ot_print_commit(uuid,text,uuid,uuid,uuid)','1a0681b3ec1da0a745789722a4fe32f0','u')
 ) as targets(signature,body_hash,actor)
 loop
  fn:=to_regprocedure(item.signature);
  select replace(prosrc,chr(13),''),replace(pg_get_functiondef(oid),chr(13),''),
    proacl,proowner into body,definition,permissions,owner_id
  from pg_proc where oid=fn and prosecdef and proconfig @> array['search_path=""'];
  if md5(body) is distinct from item.body_hash then
   raise exception '080: reviewed function differs: %',item.signature;
  end if;
  body:=item.actor||'.role is distinct from ''WEBMASTER'' then raise exception ''Webmaster access required.''';
  if (length(definition)-length(replace(definition,body,'')))/length(body)<>1 then
   raise exception '080: role guard could not be identified: %',item.signature;
  end if;
  execute replace(definition,body,
    'coalesce('||item.actor||'.role,'''') not in (''ADMIN'',''WEBMASTER'') then raise exception ''Admin or Webmaster access required.''');
  if not exists(select 1 from pg_proc where oid=fn and proacl is not distinct from permissions
    and proowner=owner_id and prosecdef and proconfig @> array['search_path=""']) then
   raise exception '080: function permissions changed: %',item.signature;
  end if;
 end loop;
end $migration$;

notify pgrst,'reload schema';
commit;
