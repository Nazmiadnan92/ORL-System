\set ON_ERROR_STOP on
begin;
do $$
declare wm uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); day uuid:=gen_random_uuid(); patient uuid:=gen_random_uuid();
 g uuid; password text:='Synthetic-Test-Password'; admin_lease uuid; print_lease uuid; receipt jsonb;
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_ot_pilot_qa_' then raise exception 'Disposable local fixture only'; end if;
 update orl_private.site_maintenance set enabled=false where singleton;
 select generation into g from orl_private.c1_restore_generation where singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role) values
  (wm,'print_wm',extensions.crypt(password,extensions.gen_salt('bf',4)),'Synthetic Webmaster','WEBMASTER'),
  (admin,'print_admin',extensions.crypt(password,extensions.gen_salt('bf',4)),'Synthetic Admin','ADMIN');
 insert into public.orl_sessions(user_id,token_hash,expires_at)
  select id,encode(extensions.digest(id::text,'sha256'),'hex'),now()+interval '1 hour' from public.orl_users where id in(wm,admin);
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day,'2091-11-10','Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status)
  values(patient,'REQ-PRINT-SYNTH','','PRINT-MRN','Synthetic Patient','Synthetic Procedure','Synthetic','Synthetic','','Gen ORL','','SCHEDULED');
 insert into public.orl_ot_slots(session_id,slot_type,slot_number,request_id,status) values(day,'MAIN',1,patient,'CONFIRMED');
 if has_function_privilege('anon','public.orl_ic_ot_print_commit(uuid,text,uuid,uuid,uuid)','EXECUTE')
  or has_function_privilege('authenticated','public.orl_ic_ot_print_commit(uuid,text,uuid,uuid,uuid)','EXECUTE') then
  raise exception 'Print audit commit must be service only';
 end if;
 set local role service_role;
 admin_lease:=(public.orl_ic_ot_export_view(admin,password,day,g)->>'lease_id')::uuid;
 begin
  perform public.orl_ic_ot_print_commit(admin,password,admin_lease,day,g);
  raise exception 'Admin browser print was permitted';
 exception when insufficient_privilege then null;
 end;
 print_lease:=(public.orl_ic_ot_export_view(wm,password,day,g)->>'lease_id')::uuid;
 begin
  perform public.orl_ic_ot_print_commit(wm,'Wrong synthetic password',print_lease,day,g);
  raise exception 'Wrong password was accepted';
 exception when invalid_password or insufficient_privilege then null;
 end;
 receipt:=public.orl_ic_ot_print_commit(wm,password,print_lease,day,g);
 if receipt->>'lease_id' is distinct from print_lease::text or receipt->>'patient_count' is distinct from '1' then
  raise exception 'Invalid print receipt';
 end if;
 begin
  perform public.orl_ic_ot_print_commit(wm,password,print_lease,day,g);
  raise exception 'Print lease reused';
 exception when raise_exception then if sqlerrm not like 'Print authorization expired%' then raise;end if;
 end;
 reset role;
 if (select count(*) from public.orl_audit_log where record_id=day::text and action='OT_LIST_FULL_IC_PRINT_AUTHORIZED'
  and details::jsonb->>'patient_count'='1' and details not like '%PRINT-MRN%' and details not like '%Synthetic-Test-Password%')<>1 then
  raise exception 'The browser print authorization audit event is missing or exposed case details';
 end if;
end $$;
rollback;
