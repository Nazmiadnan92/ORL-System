\set ON_ERROR_STOP on
begin;
do $fixture$
declare
 wm uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); day uuid:=gen_random_uuid(); second_day uuid:=gen_random_uuid();
 clear_req uuid:=gen_random_uuid(); booked_req uuid:=gen_random_uuid(); clear_slot uuid:=gen_random_uuid();
 booked_slot uuid:=gen_random_uuid(); target_slot uuid:=gen_random_uuid(); move_id uuid:=gen_random_uuid(); clear_id uuid:=gen_random_uuid();
 old_generation uuid; new_generation uuid; cleared_time timestamptz:=clock_timestamp(); move_version timestamptz:=clock_timestamp();
 backup jsonb; result jsonb; pass constant text:='FixtureBackup1'; draft_content jsonb;
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_admin_ot_080_' then raise exception 'Disposable local fixture only';end if;
 select generation into old_generation from orl_private.c1_restore_generation where singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role)
 values(wm,'backup_'||left(wm::text,8),extensions.crypt(pass,extensions.gen_salt('bf',4)),'Synthetic Webmaster','WEBMASTER'),
 (staff,'backup_'||left(staff::text,8),'unused','Synthetic Staff','STAFF');
 insert into public.orl_sessions(user_id,token_hash,expires_at) values(wm,encode(extensions.digest(wm::text,'sha256'),'hex'),now()+interval '1 hour');
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day,'2094-03-11','Synthetic'),(second_day,'2094-03-18','Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,created_by,updated_at)
 values(clear_req,'REQ-SYNTH-CLEAR','','SYNTH-CLEAR','Synthetic Clear','Synthetic Procedure','Synthetic','Synthetic','Synthetic','Gen ORL','','APPROVED',staff,cleared_time),
 (booked_req,'REQ-SYNTH-MOVE','','SYNTH-MOVE','Synthetic Move','Synthetic Procedure','Synthetic','Synthetic','Synthetic','Gen ORL','','SCHEDULED',staff,move_version);
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,status,request_id,updated_at)
 values(clear_slot,day,'SPECIAL',1,'AVAILABLE',null,cleared_time),
 (booked_slot,day,'MAIN',1,'CONFIRMED',booked_req,move_version),
 (target_slot,second_day,'MAIN',1,'AVAILABLE',null,move_version);
 update public.orl_requests set assigned_slot_id=booked_slot where id=booked_req;
 draft_content:=jsonb_build_object('paramedic','Synthetic Paramedic','note','Print note','cases',
  jsonb_build_object(booked_req::text,'{"specialists":["Dr Fixture"],"officers":[],"remark":"Printed remark","layout":{"duration":"0800H-1000H"}}'::jsonb));
 insert into orl_private.ot_list_draft values(day,old_generation,3,draft_content);
 insert into orl_private.ot_clear_history(id,generation,request_id,slot_id,session_id,ot_date,slot_type,slot_number,prior_request_status,prior_slot_status,cleared_at,cleared_by)
 values(clear_id,old_generation,clear_req,clear_slot,day,'2094-03-11','SPECIAL',1,'SCHEDULED','CONFIRMED',cleared_time,'Synthetic WM');
 insert into orl_private.booking_move_requests(id,request_id,from_slot_id,from_date,target_date,reason,request_version,generation,requested_by,requested_by_name,status)
 values(move_id,booked_req,booked_slot,'2094-03-11','2094-03-18','Synthetic move',move_version,old_generation,staff,'Synthetic Staff','PENDING');
 backup:=public.orl_ic_c1_export(wm,pass);
 assert backup->>'operational_format'='ORL_OPERATIONS_V1';
 assert exists(select from jsonb_array_elements(backup->'ot_list_drafts') x where x->>'session_id'=day::text and x->'content'=draft_content);
 assert exists(select from jsonb_array_elements(backup->'clear_history') x where x->>'id'=clear_id::text);
 assert exists(select from jsonb_array_elements(backup->'booking_moves') x where x->>'id'=move_id::text and x->>'status'='PENDING');
 begin
  perform public.orl_ic_c1_import(wm,pass,backup-'booking_moves');
  raise exception 'Incomplete operational backup was accepted';
 exception when raise_exception then if sqlerrm not like 'Missing backup section:%' then raise;end if;
 end;
 assert exists(select from orl_private.ot_list_draft where session_id=day);
 update orl_private.ot_list_draft set content='{}' where session_id=day;
 update orl_private.booking_move_requests set status='REJECTED' where id=move_id;
 delete from orl_private.ot_clear_history where id=clear_id;
 result:=public.orl_ic_c1_import(wm,pass,backup);
 assert result->>'status'='COMPLETED';
 select generation into new_generation from orl_private.c1_restore_generation where singleton;
 assert new_generation<>old_generation;
 assert exists(select from orl_private.ot_list_draft where session_id=day and generation=new_generation and revision=3 and content=draft_content);
 assert exists(select from orl_private.ot_clear_history where id=clear_id and generation=new_generation);
 assert orl_private.booking_move_summary(move_id)->>'status'='PENDING';
 assert exists(select from jsonb_array_elements(public.orl_db_clear_history(wm)->'items') x where x->>'id'=clear_id::text and x->>'can_restore'='true');
 assert public.orl_db_restore_cleared_case(wm,clear_id,new_generation)='RESTORED';
 -- A previous version-3 backup remains compatible.
 result:=public.orl_ic_c1_import(wm,pass,backup-array['operational_format','operational_generation','ot_list_drafts','clear_history','booking_moves']);
 assert result->>'status'='COMPLETED';
end $fixture$;
rollback;
