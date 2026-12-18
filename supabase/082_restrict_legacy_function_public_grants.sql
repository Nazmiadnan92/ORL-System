-- Narrow reviewed legacy grants while retaining the browser's explicit RPC access.
begin;
set local lock_timeout='5s';

do $review$
declare item record; fn regprocedure; before_acl aclitem[]; expected_acl aclitem[];
 legacy constant text:='public.orl_save_user(uuid,uuid,text,text,text,text,boolean)';
begin
 for item in select * from (values
  ('public.orl_db_cancelled(uuid)','47bbe03eec7ea89e749456a4915b5a07'),
  ('public.orl_db_clean_audit(uuid,text,date)','40f3ef558d43dce97c80f9f8441fb4c5'),
  ('public.orl_db_duplicates(uuid)','60420accafe98c044b39a803a74b1e42'),
  ('public.orl_db_find_patient(uuid,text)','5e2da40cc822d8285725016729a1aa4e'),
  ('public.orl_db_health(uuid)','c5114abbf860963ff46f76d65fa6f91f'),
  ('public.orl_db_overview(uuid)','1c4d6185e253fd483d7dd63ca3b197a4'),
  ('public.orl_delete_user(uuid,uuid)','9f30e5f3fd2bdf82ad114b726c16690c'),
  ('public.orl_find_patient(uuid,text)','246b4bab4461ed7ea578bad94762862f'),
  ('public.orl_get_audit(uuid,text)','096cb7c26b7e3bf210ec8620935a1dc9'),
  ('public.orl_get_dashboard(uuid)','64307fc09541132929e789e0973bd27e'),
  ('public.orl_get_deletions(uuid)','316bbaecf58bc886815b649119023d90'),
  ('public.orl_get_notifications(uuid)','573e6b0bd954dfc40575bc200953c765'),
  ('public.orl_get_postponed(uuid)','eeafe2b5a62d5bbd3a53f38bf89490c7'),
  ('public.orl_get_requests(uuid)','358052f777dd48c606c1eaf7d7a4ddd7'),
  ('public.orl_get_settings(uuid)','4bcd9b0bf7b4d5eb79c35a7983408399'),
  ('public.orl_list_holidays(uuid)','ae8d1c34cdcefa3b5dd8e19e01f07e48'),
  ('public.orl_save_user(uuid,uuid,text,text,text,text,boolean)','1729fabcca2d68b8dc9b17832d4e0dac')
 ) as reviewed(signature,body_hash)
 loop
  fn:=to_regprocedure(item.signature);
  if not exists(select 1 from pg_proc p where p.oid=fn and p.prosecdef
   and md5(replace(p.prosrc,chr(13),''))=item.body_hash
   and exists(select from aclexplode(p.proacl) a where a.grantee=0 and a.privilege_type='EXECUTE' and not a.is_grantable)
   and not exists(select from aclexplode(p.proacl) a where a.grantor<>p.proowner or a.is_grantable)
   and (select count(distinct a.grantee) from aclexplode(p.proacl) a
    where a.privilege_type='EXECUTE' and a.grantee in ('anon'::regrole,'authenticated'::regrole,'service_role'::regrole))=3
  ) then raise exception '082: reviewed grant baseline differs: %',item.signature; end if;
  select proacl into strict before_acl from pg_proc where oid=fn;
  execute format('revoke execute on function %s from public',item.signature);
  -- The former account writer bypasses the current v2 password-policy path.
  if item.signature=legacy then
   execute format('revoke execute on function %s from anon,authenticated',item.signature);
  end if;
  select array_agg(a order by a::text) into expected_acl
  from unnest(before_acl) a cross join lateral aclexplode(array[a]) entry where entry.grantee<>0
   and (item.signature<>legacy or entry.grantee not in ('anon'::regrole,'authenticated'::regrole));
  if not exists(select from pg_proc p where p.oid=fn and
   (select array_agg(a order by a::text) from unnest(p.proacl) a)=expected_acl
   and md5(replace(p.prosrc,chr(13),''))=item.body_hash) then
   raise exception '082: an unexpected grant or definition changed: %',item.signature;
  end if;
 end loop;
 if exists(select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
  where p.pronamespace='public'::regnamespace and p.proname like 'orl_%' and p.prosecdef
   and a.grantee=0 and a.privilege_type='EXECUTE') then
  raise exception '082: unexpected remaining PUBLIC grants.';
 end if;
 if not has_function_privilege('anon','public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)','execute')
   or not has_function_privilege('authenticated','public.orl_save_user_v2(uuid,uuid,text,text,text,text,boolean,boolean)','execute')
   or has_function_privilege('anon',legacy,'execute') or has_function_privilege('authenticated',legacy,'execute') then
  raise exception '082: account management permissions differ.';
 end if;
end $review$;
notify pgrst,'reload schema';
commit;
