\set ON_ERROR_STOP on
begin;
do $$
declare
 admin_id uuid := gen_random_uuid(); wm_id uuid := gen_random_uuid(); staff_id uuid := gen_random_uuid();
 generation_id uuid;
 source_day uuid := gen_random_uuid(); target_day uuid := gen_random_uuid(); earlier_day uuid := gen_random_uuid();
 source_slot uuid := gen_random_uuid(); target_slot uuid := gen_random_uuid(); duplicate_slot uuid := gen_random_uuid();
 earlier_slot uuid := gen_random_uuid();
 booked uuid := gen_random_uuid(); other_case uuid := gen_random_uuid();
 today date := (clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date;
 source_date date := today+301; target_date date := today-301;
 initial_revision timestamptz := now();
 saved jsonb;
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_correct_date_qa_' then
  raise exception 'Disposable local fixture only';
 end if;
 if has_function_privilege('anon','public.orl_ic_correct_ot_date(uuid,uuid,uuid,uuid,date,date,text,uuid,timestamptz)','EXECUTE')
  or has_function_privilege('authenticated','public.orl_ic_correct_ot_date(uuid,uuid,uuid,uuid,date,date,text,uuid,timestamptz)','EXECUTE')
  or not has_function_privilege('service_role','public.orl_ic_correct_ot_date(uuid,uuid,uuid,uuid,date,date,text,uuid,timestamptz)','EXECUTE') then
  raise exception 'Correction grants are incorrect';
 end if;
 update orl_private.site_maintenance set enabled=false where singleton;
 select generation into generation_id from orl_private.c1_restore_generation where singleton;
 insert into public.orl_users(id,username,password_hash,display_name,role) values
  (admin_id,'correct_date_admin','unused','Synthetic Admin','ADMIN'),
  (wm_id,'correct_date_webmaster','unused','Synthetic Webmaster','WEBMASTER'),
  (staff_id,'correct_date_staff','unused','Synthetic Staff','STAFF');
 insert into public.orl_sessions(user_id,token_hash,expires_at)
 select id,encode(extensions.digest(id::text,'sha256'),'hex'),now()+interval '1 hour'
 from public.orl_users where id in(admin_id,wm_id,staff_id);
 insert into public.orl_ot_sessions(id,ot_date,day_name) values
  (source_day,source_date,'Synthetic'),(target_day,target_date,'Synthetic'),(earlier_day,target_date-1,'Synthetic');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,postpone_count,postpone_history,updated_at)
 values(booked,'REQ-SYNTH-074-A','','SYNTH-074','Synthetic Case','Example procedure','Synthetic','Dr Example','','Gen ORL','','SCHEDULED',3,'[{"reason":"Earlier event"}]',initial_revision),
  (other_case,'REQ-SYNTH-074-B','','SYNTH-074','Synthetic Duplicate',' example  PROCEDURE ','Synthetic','Dr Example','','Gen ORL','','SCHEDULED',0,'[]',initial_revision);
 update public.orl_requests set status='COMPLETED',completed_at=initial_revision,completed_by=wm_id where id=other_case;
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,request_id,status) values
  (source_slot,source_day,'MAIN',1,booked,'CONFIRMED'),(target_slot,target_day,'SPECIAL',1,null,'CLOSED'),
  (duplicate_slot,target_day,'MAIN',1,other_case,'CONFIRMED'),(earlier_slot,earlier_day,'MAIN',1,null,'CLOSED');
 update public.orl_requests set assigned_slot_id=case when id=booked then source_slot else duplicate_slot end
  where id in(booked,other_case);
 set local role service_role;
 begin
  perform public.orl_ic_correct_ot_date(staff_id,booked,source_slot,target_slot,source_date,target_date,'Synthetic correction',generation_id,initial_revision);
  raise exception 'Staff correction unexpectedly allowed';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.orl_ic_correct_ot_date(admin_id,booked,source_slot,target_slot,source_date,target_date,'Synthetic correction',generation_id,initial_revision);
  raise exception 'Duplicate unexpectedly allowed';
 exception when raise_exception then if sqlerrm not like 'Duplicate blocked:%' then raise; end if;
 end;
 begin
  perform public.orl_ic_correct_ot_date(admin_id,booked,source_slot,duplicate_slot,source_date,target_date,'Synthetic correction',generation_id,initial_revision);
  raise exception 'Occupied slot unexpectedly allowed';
 exception when raise_exception then if sqlerrm not like '%no longer empty%' then raise; end if;
 end;
 reset role;
 if not exists(select 1 from public.orl_ot_slots where id=source_slot and request_id=booked and status='CONFIRMED')
  or not exists(select 1 from public.orl_ot_slots where id=target_slot and request_id is null and status='CLOSED') then
  raise exception 'A rejected correction changed the schedule';
 end if;
 update public.orl_requests set surgery='Separate procedure' where id=other_case;
 set local role service_role;
 saved:=public.orl_ic_correct_ot_date(admin_id,booked,source_slot,target_slot,source_date,target_date,'Synthetic correction',generation_id,initial_revision);
 reset role;
 if saved->>'request_id'<>booked::text or saved->>'slot_id'<>target_slot::text or saved->>'ot_date'<>target_date::text
  or not exists(select 1 from public.orl_ot_slots where id=source_slot and request_id is null and status='AVAILABLE')
  or not exists(select 1 from public.orl_ot_slots where id=target_slot and request_id=booked and status='CONFIRMED')
  or not exists(select 1 from public.orl_requests where id=booked and assigned_slot_id=target_slot and status='SCHEDULED'
   and postpone_count=3 and postpone_history='[{"reason":"Earlier event"}]'::jsonb and completed_at is null)
  or not exists(select 1 from public.orl_audit_log where record_id=booked::text and user_id=admin_id and action='OT_DATE_CORRECTED'
   and details::jsonb->>'from_date'=source_date::text and details::jsonb->>'to_date'=target_date::text
   and details::jsonb->>'reason'='Synthetic correction') then
  raise exception 'Correction did not preserve the booking, release the original slot or audit the change';
 end if;
 begin
  perform public.orl_ic_correct_ot_date(wm_id,booked,source_slot,target_slot,source_date,target_date,'Stale correction',generation_id,initial_revision);
  raise exception 'Stale correction unexpectedly allowed';
 exception when raise_exception then if sqlerrm not like '%original OT booking has changed%' then raise; end if;
 end;
 set local role service_role;
 saved:=public.orl_ic_correct_ot_date(wm_id,other_case,duplicate_slot,earlier_slot,target_date,target_date-1,'Correct Done date',generation_id,initial_revision);
 reset role;
 if saved->>'slot_id' is distinct from earlier_slot::text
   or not exists(select 1 from public.orl_ot_slots where id=duplicate_slot and status='CLOSED' and request_id is null)
   or not exists(select 1 from public.orl_requests where id=other_case and assigned_slot_id=earlier_slot
     and status='COMPLETED' and completed_at=initial_revision and completed_by=wm_id) then
  raise exception 'A historical correction reopened a past slot or changed completion history';
 end if;
end $$;
rollback;
