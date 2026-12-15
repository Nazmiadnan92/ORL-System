\set ON_ERROR_STOP on
begin;
do $$
declare wm uuid:=gen_random_uuid(); admin uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 day uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); slot uuid:=gen_random_uuid();
 g uuid; result jsonb; team jsonb:='{"specialists":["Dr Ng WQ"],"officers":["Dr Lina"],"remark":"Edited for print"}';
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_ot_pilot_qa_' then raise exception 'Disposable local fixture only'; end if;
 update orl_private.site_maintenance set enabled=false where singleton;
 select generation into g from orl_private.c1_restore_generation where singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role) values
  (wm,'pilot_wm','unused','Synthetic Webmaster','WEBMASTER'),(admin,'pilot_admin','unused','Synthetic Admin','ADMIN'),(staff,'pilot_staff','unused','Synthetic Staff','STAFF');
 insert into public.orl_sessions(user_id,token_hash,expires_at) select id,encode(extensions.digest(id::text,'sha256'),'hex'),now()+interval '1 hour'
  from public.orl_users where id in(wm,admin,staff);
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day,'2080-11-10','Synthetic'),(other,'2080-11-11','Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,remark)
  values(r,'REQ-PILOT-SYNTH','','PILOT-MRN','Synthetic Patient','Synthetic Procedure','Synthetic','Synthetic','','Gen ORL','','SCHEDULED','Original clinical remark');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status) values(slot,day,'MAIN',1,r,'CONFIRMED');
 update public.orl_requests set assigned_slot_id=slot where id=r;
 if has_table_privilege('anon','orl_private.ot_list_draft','SELECT') then raise exception 'Unprotected draft table'; end if;
 set local role anon;
 begin
  perform public.orl_ot_list_draft(admin,day,g);
  raise exception 'Admin should not read Webmaster pilot';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.orl_ot_list_draft_save(staff,day,g,0,'paramedic',null,'"Azian"');
  raise exception 'Staff should not write Webmaster pilot';
 exception when insufficient_privilege then null;
 end;
 result:=public.orl_ot_list_draft(wm,day,g);
 if result->>'revision' is distinct from '0' then raise exception 'Unexpected initial draft'; end if;
 perform public.orl_ot_list_draft_save(wm,day,g,0,'paramedic',null,'"Azian"');
 perform public.orl_ot_list_draft_save(wm,day,g,1,'case',r,team);
 perform public.orl_ot_list_draft_save(wm,day,g,2,'note',null,'"Day note for print"');
 begin
  perform public.orl_ot_list_draft_save(wm,day,g,1,'paramedic',null,'"Nazmi"');
  raise exception 'Stale write accepted';
 exception when raise_exception then if sqlerrm not like '%updated elsewhere%' then raise;end if;
 end;
 begin
  perform public.orl_ot_list_draft_save(wm,other,g,0,'case',r,team);
  raise exception 'Wrong-date write accepted';
 exception when raise_exception then if sqlerrm not like '%no longer on this OT List%' then raise;end if;
 end;
 result:=public.orl_ot_list_draft(wm,day,g);
 if result->>'revision' is distinct from '3' or result#>>'{content,paramedic}' is distinct from 'Azian'
  or result#>>'{content,note}' is distinct from 'Day note for print' or result->'content'->'cases'->r::text is distinct from team then
  raise exception 'Saved pilot details did not round-trip';
 end if;
 reset role;
 if not exists(select 1 from public.orl_requests where id=r and assigned_slot_id=slot and remark='Original clinical remark')
  or (select count(*) from public.orl_audit_log where record_id=day::text and action='OT_LIST_DRAFT_UPDATED')<>3 then
  raise exception 'Clinical record changed or audit is incomplete';
 end if;
end $$;
rollback;
