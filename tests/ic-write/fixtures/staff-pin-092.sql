-- 092. Synthetic users only, in an isolated local PG test DB. Always roll back.
\set ON_ERROR_STOP on
begin;
do $test$
declare
 admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); wm uuid:=gen_random_uuid();
 b text:=repeat('1a',32); other text:=repeat('2b',32); rid uuid; response jsonb; staff_session uuid;
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or session_user<>'orl_test_owner' or current_database()<>'orl_local_092' then raise exception 'Local fixture only';end if;
 insert into public.orl_users(id,username,password_hash,display_name,role,staff_pin_enabled)
 values (admin_id,'testadmin',extensions.crypt('ExampleAdmin1',extensions.gen_salt('bf',4)),'Test Admin','ADMIN',false),
 (wm,'testwm',extensions.crypt('ExampleAdmin1',extensions.gen_salt('bf',4)),'Test WM','WEBMASTER',false),
 (staff,'teststaff',extensions.crypt('246813',extensions.gen_salt('bf',4)),'Test Staff','STAFF',true);
 assert not has_function_privilege('anon','public.orl_complete_pin_reset(text,text,text)','EXECUTE');
 assert not has_function_privilege('anon','public.orl_request_pin_reset(text)','EXECUTE');
 -- Exercise real login for both approvers, including lockout and expiry.
 set local role anon;
 for n in 1..12 loop
  assert not exists(select from public.orl_login('teststaff','222239'));
  if n<=5 then
   assert not exists(select from public.orl_login('testadmin','WrongPassword'));
   assert not exists(select from public.orl_login('testwm','WrongPassword'));
  end if;
 end loop;
 select session_token into staff_session from public.orl_login('teststaff','246813');
 assert staff_session is not null;
 assert not exists(select from public.orl_login('testadmin','ExampleAdmin1'));
 assert not exists(select from public.orl_login('testwm','ExampleAdmin1'));
 reset role;
 assert (select count(*) from orl_private.credential_attempts where attempt_key in('login:'||admin_id,'login:'||wm) and attempts>5)=2;
 assert not exists(select from orl_private.credential_attempts where attempt_key='login:'||staff);
 update orl_private.credential_attempts set window_started=clock_timestamp()-interval '16 minutes'
 where attempt_key in('login:'||admin_id,'login:'||wm);
 set local role anon;
 select session_token into admin_id from public.orl_login('testadmin','ExampleAdmin1');
 select session_token into wm from public.orl_login('testwm','ExampleAdmin1');
 assert admin_id is not null and wm is not null;
 assert public.orl_begin_pin_reset('teststaff',b);
 assert public.orl_begin_pin_reset('teststaff',other);
 assert public.orl_pin_reset_status(other)='UNAVAILABLE';
 assert public.orl_pin_reset_status(b)='PENDING';
 assert not public.orl_finish_pin_reset(b,'753159');
 rid:=(public.orl_pin_reset_list(admin_id)#>>'{0,id}')::uuid;
 assert rid is not null;

 begin
  perform public.orl_review_pin_reset(staff_session,rid,'APPROVE');
  raise exception 'Staff authorised recovery';
 exception when insufficient_privilege then null;end;
 response:=public.orl_review_pin_reset(admin_id,rid,'APPROVE');
 assert response->>'action'='APPROVE' and not response?'code';
 assert public.orl_pin_reset_status(b)='APPROVED';
 assert not public.orl_finish_pin_reset(other,'753159');
 assert not public.orl_finish_pin_reset(b,'123456');
 assert public.orl_finish_pin_reset(b,'753159');
 assert not public.orl_finish_pin_reset(b,'864209');
 reset role;
 assert not exists(select from public.orl_sessions where user_id=staff);
 assert not exists(select from orl_private.pin_reset_requests where user_id=staff and browser_hash is not null);
 assert not exists(select from public.orl_audit_log where details like '%'||b||'%');
 set local role anon;
 assert not exists(select from public.orl_login('teststaff','246813'));
 assert exists(select from public.orl_login('teststaff','753159'));
 assert public.orl_begin_pin_reset('teststaff',other);
 rid:=(public.orl_pin_reset_list(wm)#>>'{0,id}')::uuid;
 perform public.orl_review_pin_reset(wm,rid,'REJECT');
 assert public.orl_pin_reset_status(other)='REJECTED';
 assert not public.orl_finish_pin_reset(other,'864209');
 assert public.orl_begin_pin_reset('teststaff',b);
 rid:=(public.orl_pin_reset_list(wm)#>>'{0,id}')::uuid;
 perform public.orl_review_pin_reset(wm,rid,'APPROVE');
 reset role;
 update orl_private.pin_reset_requests set expires_at=clock_timestamp()-interval '1 second' where id=rid;
 assert public.orl_pin_reset_status(b)='EXPIRED';
 assert not public.orl_finish_pin_reset(b,'864209');
 assert exists(select from public.orl_login('teststaff','753159'));
end $test$;
rollback;
