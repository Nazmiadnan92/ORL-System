\set ON_ERROR_STOP on
begin;
do $$
declare
 admin uuid:=gen_random_uuid(); wm uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 day uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); slot uuid:=gen_random_uuid();
 generation uuid; actor uuid; lease uuid; result jsonb;
 test_password constant text:='synthetic-print-password';
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_admin_ot_080_' then
  raise exception 'Disposable local fixture only';
 end if;
 select g.generation into generation from orl_private.c1_restore_generation g where g.singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role)
 values (admin,'fixture_print_admin',extensions.crypt(test_password,extensions.gen_salt('bf',4)),'Synthetic Admin','ADMIN'),
  (wm,'fixture_print_wm',extensions.crypt(test_password,extensions.gen_salt('bf',4)),'Synthetic Webmaster','WEBMASTER'),
  (staff,'fixture_print_staff',extensions.crypt(test_password,extensions.gen_salt('bf',4)),'Synthetic Staff','STAFF');
 insert into public.orl_sessions(user_id,token_hash,expires_at)
 select id,encode(extensions.digest(id::text,'sha256'),'hex'),now()+interval '1 hour'
 from unnest(array[admin,wm,staff]) as users(id);
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day,'2081-11-10','Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,remark)
 values(req,'REQ-PRINT-SYNTH','','PRINT-MRN','Synthetic Patient','Synthetic Procedure','Synthetic','Synthetic','','Gen ORL','','SCHEDULED','Original remark');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status) values(slot,day,'MAIN',1,req,'CONFIRMED');
 update public.orl_requests set assigned_slot_id=slot where id=req;

 set local role anon;
 begin
  perform public.orl_ot_list_draft(staff,day,generation);
  raise exception 'Staff accessed the draft';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.orl_ot_list_draft_save(staff,day,generation,0,'paramedic',null,'"Synthetic"');
  raise exception 'Staff changed the draft';
 exception when insufficient_privilege then null;
 end;
 perform public.orl_ot_list_draft_save(admin,day,generation,0,'paramedic',null,'"Synthetic"');
 result:=public.orl_ot_list_draft(wm,day,generation);
 if result#>>'{content,paramedic}' is distinct from 'Synthetic' then raise exception 'Shared draft did not save'; end if;

 reset role;
 begin
  perform public.orl_ic_ot_export_view(staff,test_password,day,generation);
  raise exception 'Staff obtained a print authorization';
 exception when insufficient_privilege then null;
 end;
 foreach actor in array array[admin,wm] loop
  result:=public.orl_ic_ot_export_view(actor,test_password,day,generation);
  lease:=(result->>'lease_id')::uuid;
  begin
   perform public.orl_ic_ot_print_commit(actor,'incorrect',lease,day,generation);
   raise exception 'Incorrect password accepted';
  exception when insufficient_privilege then null;
  end;
  result:=public.orl_ic_ot_print_commit(actor,test_password,lease,day,generation);
  if result->>'patient_count' is distinct from '1' or not exists (
   select 1 from public.orl_audit_log where user_id=actor and record_id=day::text
    and action='OT_LIST_FULL_IC_PRINT_AUTHORIZED' and details::jsonb->>'authorization_id'=lease::text
  ) then raise exception 'Print authorization or audit entry missing'; end if;
 end loop;
end $$;
rollback;
