\set ON_ERROR_STOP on
begin;
do $fixture$
declare
 wm uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); fresh uuid;
 actor uuid; role_name text; uname text; login_row record; reset_id uuid; review jsonb; code text;
 legacy_password constant text:='SyntheticLegacy1'; manager_password constant text:='Synthetic1';
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_admin_ot_080_' then raise exception 'Disposable local fixture only';end if;
 foreach actor in array array[wm,admin_id,staff] loop
  role_name:=case actor when wm then 'WEBMASTER' when admin_id then 'ADMIN' else 'STAFF' end;
  insert into public.orl_users(id,username,password_hash,display_name,role)
  values(actor,'pin_'||left(actor::text,8),extensions.crypt(case when actor=staff then legacy_password else manager_password end,extensions.gen_salt('bf',4)),
  'Synthetic '||role_name,role_name);
  if actor<>staff then insert into public.orl_sessions(user_id,token_hash,expires_at)
   values(actor,encode(extensions.digest(actor::text,'sha256'),'hex'),now()+interval '1 hour');end if;
 end loop;
 select username into uname from public.orl_users where id=staff;
 set local role anon;
 select * into login_row from public.orl_login(uname,legacy_password);
 assert login_row.role='STAFF' and login_row.must_change_password;
 begin perform public.orl_get_requests(login_row.session_token);raise exception 'Pending PIN setup can access patients';
 exception when insufficient_privilege or sqlstate '28000' or raise_exception then
  if sqlerrm not like 'Password change required%' then raise;end if;
 end;
 perform public.orl_complete_required_password_change(login_row.session_token,'246813');
 assert not exists(select from public.orl_login(uname,legacy_password));
 select * into login_row from public.orl_login(uname,'246813');
 assert login_row.role='STAFF' and not login_row.must_change_password;
 assert public.orl_request_pin_reset(uname);
 assert public.orl_request_pin_reset(uname);
 assert jsonb_array_length(public.orl_pin_reset_list(admin_id))=1;
 assert public.orl_get_notifications(admin_id)->>'pin_resets'='1';
 reset_id:=(public.orl_pin_reset_list(admin_id)#>>'{0,id}')::uuid;
 begin perform public.orl_review_pin_reset(login_row.session_token,reset_id,'APPROVE');raise exception 'Staff approved reset';
 exception when insufficient_privilege then null;
 end;
 review:=public.orl_review_pin_reset(admin_id,reset_id,'APPROVE');
 code:=review->>'code';assert code~'^[0-9A-F]{12}$';
 assert not public.orl_complete_pin_reset(uname,'AAAAAAAAAAAA','753159');
 assert public.orl_complete_pin_reset(uname,code,'753159');
 assert not public.orl_complete_pin_reset(uname,code,'246813');
 assert not exists(select from public.orl_login(uname,'246813'));
 select * into login_row from public.orl_login(uname,'753159');
 assert login_row.role='STAFF' and not login_row.must_change_password;
 for i in 1..5 loop assert not exists(select from public.orl_login(uname,'999999'));end loop;
 assert not exists(select from public.orl_login(uname,'753159'));
 fresh:=public.orl_save_user_v2(admin_id,null,'fresh_'||left(staff::text,8),'New Synthetic Staff','STAFF','852741',true,false);
 assert fresh is not null;
 select * into login_row from public.orl_login('fresh_'||left(staff::text,8),'852741');
 assert login_row.must_change_password and login_row.role='STAFF';
 perform public.orl_complete_required_password_change(login_row.session_token,'864209');
 assert exists(select from public.orl_login('fresh_'||left(staff::text,8),'864209'));
 begin
  perform public.orl_save_user_v2(admin_id,admin_id,'pin_'||left(admin_id::text,8),'Synthetic Admin','ADMIN','Replacement1',true,false);
  raise exception 'Admin reset an Admin password through User Management';
 exception when raise_exception then if sqlerrm not like 'Only Webmaster can reset%' then raise;end if;
 end;
 assert exists(select from public.orl_login('pin_'||left(wm::text,8),manager_password));
 assert exists(select from public.orl_login('pin_'||left(admin_id::text,8),manager_password));
 reset role;
 assert exists(select from public.orl_users where id=staff and staff_pin_enabled and not must_change_password);
 assert not exists(select from public.orl_audit_log where details like '%'||code||'%');
end $fixture$;
rollback;
