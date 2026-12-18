\set ON_ERROR_STOP on
begin;
do $fixture$
declare
 wm uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 invalid uuid:=gen_random_uuid(); expired uuid:=gen_random_uuid(); actor uuid; role_name text; client_role text;
 call text; created uuid; g uuid; passwd constant text:='Synthetic1';
 shared_calls text[]:=array[
  'public.orl_get_dashboard(%L::uuid)',
  'public.orl_get_requests(%L::uuid)',
  'public.orl_get_notifications(%L::uuid)',
  'public.orl_get_settings(%L::uuid)',
  'public.orl_list_holidays(%L::uuid)',
  'public.orl_find_patient(%L::uuid,''SYNTHETIC-NO-MATCH'')'];
 admin_calls text[]:=array[
  'public.orl_get_audit(%L::uuid,''SYNTHETIC-NO-MATCH'')',
  'public.orl_get_deletions(%L::uuid)',
  'public.orl_get_postponed(%L::uuid)'];
 wm_calls text[]:=array[
  'public.orl_db_cancelled(%L::uuid)',
  'public.orl_db_find_patient(%L::uuid,''SYNTHETIC-NO-MATCH'')',
  'public.orl_db_duplicates(%L::uuid)',
  'public.orl_db_overview(%L::uuid)',
  'public.orl_db_health(%L::uuid)',
  'public.orl_db_clear_history(%L::uuid)'];
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_admin_ot_080_' then
  raise exception 'Disposable local fixture only';
 end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 foreach actor in array array[wm,admin_id,staff,expired] loop
  role_name:=case actor when wm then 'WEBMASTER' when admin_id then 'ADMIN' else 'STAFF' end;
  insert into public.orl_users(id,username,password_hash,display_name,role)
  values(actor,'grants_'||left(actor::text,8),extensions.crypt(passwd,extensions.gen_salt('bf',4)),'Synthetic '||role_name,role_name);
  insert into public.orl_sessions(user_id,token_hash,expires_at)
  values(actor,encode(extensions.digest(actor::text,'sha256'),'hex'),now()+case when actor=expired then interval '-1 hour' else interval '1 hour' end);
 end loop;
 foreach client_role in array array['anon','authenticated'] loop
  execute format('set local role %I',client_role);
  foreach actor in array array[staff,admin_id,wm] loop
   foreach call in array shared_calls loop execute 'select '||format(call,actor); end loop;
   foreach call in array admin_calls loop
    begin
     execute 'select '||format(call,actor);
     if actor=staff then raise exception 'Staff reached Admin-only function: %',call; end if;
    exception when raise_exception or insufficient_privilege then
     if actor<>staff or sqlerrm not like 'Admin access required%' then raise; end if;
    end;
   end loop;
   foreach call in array wm_calls loop
    begin
     execute 'select '||format(call,actor);
     if actor<>wm then raise exception 'Non-Webmaster reached protected function: %',call; end if;
    exception when raise_exception or insufficient_privilege then
     if actor=wm or sqlerrm not like 'Webmaster access required%' then raise; end if;
    end;
   end loop;
   begin
    perform public.orl_save_user(actor,null,'legacy_fixture','Synthetic','STAFF',passwd,true);
    raise exception 'Browser reached retired account writer';
   exception when insufficient_privilege then null;
   end;
  end loop;
  foreach actor in array array[invalid,expired] loop
   foreach call in array shared_calls||admin_calls||wm_calls loop
    begin
     execute 'select '||format(call,actor);
     raise exception 'Invalid session reached %',call;
    exception when sqlstate '28000' then null;
    end;
   end loop;
  end loop;
  begin
   perform public.orl_save_user_v2(staff,null,'unapproved_fixture','Synthetic','STAFF',passwd,true,false);
   raise exception 'Staff created an account';
  exception when raise_exception then if sqlerrm not like 'Admin access required%' then raise;end if;
  end;
  begin
   perform public.orl_save_user_v2(admin_id,null,'unauthorized_fixture','Synthetic','WEBMASTER',passwd,true,false);
   raise exception 'Admin created Webmaster';
  exception when raise_exception then if sqlerrm not like 'Only Webmaster%' then raise;end if;
  end;
  foreach actor in array array[staff,admin_id] loop
   begin
    perform public.orl_delete_user(actor,invalid);
    raise exception 'Non-Webmaster deleted a user';
   exception when raise_exception then if sqlerrm not like 'Webmaster access required%' then raise;end if;
   end;
   begin
    perform public.orl_db_restore_cleared_case(actor,invalid,g);
    raise exception 'Non-Webmaster restored a clear event';
   exception when insufficient_privilege then null;
   end;
   begin
    perform public.orl_db_clean_audit(actor,passwd,'1900-01-01');
    raise exception 'Non-Webmaster cleaned audit';
   exception when insufficient_privilege or raise_exception then if sqlerrm not like 'Webmaster access required%' then raise;end if;
   end;
  end loop;
  created:=public.orl_save_user_v2(admin_id,null,'new_'||client_role||'_'||left(gen_random_uuid()::text,8),'Synthetic','STAFF',passwd,true,false);
  assert created is not null;
  perform public.orl_delete_user(wm,created);
  reset role;
 end loop;

 -- Protected Edge RPCs must still enforce the application role for service callers.
 set local role service_role;
 foreach actor in array array[staff,admin_id] loop
  begin
   perform public.orl_ic_c1_repair_view(actor,g);
   raise exception 'Non-Webmaster obtained a repair view';
  exception when raise_exception then if sqlerrm not like 'Webmaster access required%' then raise;end if;
  end;
  begin
   perform public.orl_ic_c1_import(actor,passwd,'{}');
   raise exception 'Non-Webmaster reached import';
  exception when insufficient_privilege or raise_exception then if sqlerrm not like 'Webmaster access required%' then raise;end if;
  end;
 end loop;
 reset role;
end $fixture$;
rollback;
