\set ON_ERROR_STOP on
begin;
do $$
declare wm uuid:=gen_random_uuid(); day uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); s uuid:=gen_random_uuid();
 g uuid; result jsonb; fields jsonb:='{"specialists":[],"officers":[],"remark":"For print"}';
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_ot_pilot_qa_' then raise exception 'Disposable local fixture only'; end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role) values(wm,'clock_wm','unused','Synthetic Webmaster','WEBMASTER');
 insert into public.orl_sessions(user_id,token_hash,expires_at) values(wm,encode(extensions.digest(wm::text,'sha256'),'hex'),now()+interval '1 hour');
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day,'2081-11-10','Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,remark)
  values(r,'REQ-CLOCK-SYNTH','','CLOCK-MRN','Synthetic Patient','Synthetic Procedure','Synthetic','Synthetic','','Gen ORL','','SCHEDULED','Clinical remark');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status) values(s,day,'MAIN',1,r,'CONFIRMED');
 update public.orl_requests set assigned_slot_id=s where id=r;
 insert into orl_private.ot_list_draft values(day,g,1,jsonb_build_object('paramedic','','note',null,'cases',
  jsonb_build_object(r::text,fields||'{"layout":{"duration":"75:00"}}'::jsonb)));
 set local role anon;
 result:=public.orl_ot_list_draft_save(wm,day,g,1,'case',r,fields||'{"layout":{"duration":"75:00","blood":"Example"}}');
 if result#>>array['content','cases',r::text,'layout','duration'] is distinct from '75:00' then raise exception 'Legacy time changed'; end if;
 begin
  perform public.orl_ot_list_draft_save(wm,day,g,2,'case',r,fields||'{"layout":{"duration":"2460H-2500H"}}');
  raise exception 'Invalid time accepted';
 exception when raise_exception then if sqlerrm not like 'Enter the start and end times%' then raise;end if;
 end;
 result:=public.orl_ot_list_draft_save(wm,day,g,2,'case',r,fields||'{"layout":{"duration":"0800h - 0930h"}}');
 if result#>>array['content','cases',r::text,'layout','duration'] is distinct from '0800H-0930H' or result->>'revision' is distinct from '3' then
  raise exception 'Clock time did not normalize and save';
 end if;
 reset role;
 if not exists(select 1 from public.orl_requests where id=r and remark='Clinical remark') then raise exception 'Print edit changed the clinical record'; end if;
end $$;
rollback;
