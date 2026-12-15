\set ON_ERROR_STOP on
begin;
do $$
declare wm uuid:=gen_random_uuid(); day uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 g uuid; result jsonb; previous jsonb:='{"specialists":["Dr Ng WQ"],"officers":[],"remark":"For print"}';
 details jsonb:='{"ward":"6A","sex":"Lelaki","weight":"65 kg","duration":"75:00","anaesthesia":"GA","blood":""}';
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_ot_pilot_qa_' then raise exception 'Disposable local fixture only'; end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role) values(wm,'layout_wm','unused','Synthetic Webmaster','WEBMASTER');
 insert into public.orl_sessions(user_id,token_hash,expires_at) values(wm,encode(extensions.digest(wm::text,'sha256'),'hex'),now()+interval '1 hour');
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day,'2081-11-10','Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,remark)
  values(r,'REQ-LAYOUT-SYNTH','','LAYOUT-MRN','Synthetic Patient','Synthetic Procedure','Synthetic','Synthetic','','Gen ORL','','SCHEDULED','Clinical remark');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status) values(s,day,'MAIN',1,r,'CONFIRMED');
 update public.orl_requests set assigned_slot_id=s where id=r;
 set local role anon;
 perform public.orl_ot_list_draft_save(wm,day,g,0,'case',r,previous);
 perform public.orl_ot_list_draft_save(wm,day,g,1,'case',r,previous||jsonb_build_object('layout',details));
 perform public.orl_ot_list_draft_save(wm,day,g,2,'case',r,previous||'{"remark":"Edited by cached client"}');
 begin
  perform public.orl_ot_list_draft_save(wm,day,g,3,'case',r,previous||'{"layout":{"duration":"75:90"}}');
  raise exception 'Invalid duration accepted';
 exception when raise_exception then if sqlerrm not like 'Enter estimated duration%' then raise;end if;
 end;
 result:=public.orl_ot_list_draft(wm,day,g);
 if result->>'revision' is distinct from '3' or result->'content'->'cases'->r::text->'layout' is distinct from details
  or result->'content'->'cases'->r::text->>'remark' is distinct from 'Edited by cached client' then
  raise exception 'Layout did not round-trip or cached client lost print details';
 end if;
 reset role;
 if not exists(select 1 from public.orl_requests where id=r and remark='Clinical remark') then raise exception 'Print edit changed the clinical record'; end if;
end $$;
rollback;
