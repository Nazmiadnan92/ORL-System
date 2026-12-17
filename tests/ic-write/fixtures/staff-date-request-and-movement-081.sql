\set ON_ERROR_STOP on
begin;
do $fixture$
declare
 staff uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); wm uuid:=gen_random_uuid();
 wanted uuid:=gen_random_uuid(); early uuid:=gen_random_uuid(); late uuid:=gen_random_uuid();
 main_id uuid:=gen_random_uuid(); special_id uuid:=gen_random_uuid();
 early_slot uuid:=gen_random_uuid(); other_early uuid:=gen_random_uuid(); late_slot uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid(); assigned uuid:=gen_random_uuid(); actor uuid; role_name text;
 g uuid; data jsonb; receipt jsonb; event_id uuid; version timestamptz;
begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_(admin_ot_080|ot_actions_081)_' then
  raise exception 'Disposable local fixture only';
 end if;
 select generation into g from orl_private.c1_restore_generation where singleton;
 foreach actor in array array[staff,admin_id,wm] loop
  role_name:=case actor when staff then 'STAFF' when admin_id then 'ADMIN' else 'WEBMASTER' end;
  insert into public.orl_users(id,username,password_hash,display_name,role)
  values(actor,'ot_actions_'||left(actor::text,8),'unused','Synthetic '||role_name,role_name);
  insert into public.orl_sessions(user_id,token_hash,expires_at)
  values(actor,encode(extensions.digest(actor::text,'sha256'),'hex'),now()+interval '1 hour');
 end loop;
 insert into public.orl_ot_sessions(id,ot_date,day_name)
 values(wanted,'2093-03-11','Requested'),(early,'2093-03-09','Earlier'),(late,'2093-03-13','Later');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,status)
 values(main_id,wanted,'MAIN',1,'AVAILABLE'),(special_id,wanted,'SPECIAL',1,'AVAILABLE'),
  (early_slot,early,'MAIN',1,'AVAILABLE'),(other_early,early,'SPECIAL',1,'AVAILABLE'),
  (late_slot,late,'MAIN',1,'AVAILABLE');
 data:=jsonb_build_object('patient_ic','','patient_name','Synthetic date-only test','mrn','DATE-'||req,
   'diagnosis','Synthetic','surgery','Synthetic procedure','age','25','age_months','0',
   'doctor','Fixture','specialist','Fixture','sub_specialty','Gen ORL','phone','0','remark','Example',
   'requested_ot_date','2093-03-11','is_cancer',true);
 begin
  perform public.orl_ic_c1_create_date_request(staff,req,data,null,null,g);
  raise exception 'An available Main slot should prevent date-only requests.';
 exception when raise_exception then
  if sqlerrm not like 'Date-only requests require%' then raise; end if;
 end;
 update public.orl_ot_slots set status='CLOSED' where id=main_id;
 begin
  perform public.orl_ic_c1_create_date_request(admin_id,req,data,null,null,g);
  raise exception 'An Admin cannot use the Staff request route.';
 exception when insufficient_privilege then null;
 end;
 update public.orl_ot_slots set status='CLOSED' where id=special_id;
 begin
  perform public.orl_ic_c1_create_date_request(staff,req,data,null,null,g);
  raise exception 'An available Special slot is required.';
 exception when raise_exception then
  if sqlerrm not like 'Date-only requests require%' then raise; end if;
 end;
 update public.orl_ot_slots set status='AVAILABLE' where id=special_id;
 assert public.orl_ic_c1_create_date_request(staff,req,data,null,null,g)=req;
 assert exists(select 1 from public.orl_requests where id=req and status='CONFIRMED' and is_cancer
  and requested_ot_date='2093-03-11' and assigned_slot_id is null and postpone_count=0);
 assert exists(select 1 from public.orl_ot_slots where id=special_id and status='AVAILABLE' and request_id is null);
 receipt:=public.orl_ic_c1_resolve_create(staff,req);
 assert receipt->>'requested_ot_date'='2093-03-11' and receipt->>'assigned'='false';
 assert exists(select from jsonb_array_elements(public.orl_get_requests(staff)) v
  where v->>'id'=req::text and v->>'requested_ot_date'='2093-03-11');
 receipt:=public.orl_booking_assign_view(admin_id,req);
 assert receipt->>'requested_ot_date'='2093-03-11';
 version:=(receipt->>'request_version')::timestamptz;
 assert public.orl_booking_assign_existing(admin_id,req,late_slot,version,g)='CONFIRMED';
 assert exists(select 1 from public.orl_requests where id=req and assigned_slot_id=late_slot
  and requested_ot_date='2093-03-11' and postpone_count=0);
 assert public.orl_move_postponed_checked(wm,late_slot,early_slot,'{}','Synthetic Fast Track',req)='CONFIRMED';
 assert exists(select 1 from public.orl_requests where id=req and assigned_slot_id=early_slot and postpone_count=0 and postpone_history='[]');
 assert exists(select 1 from public.orl_audit_log where action='PATIENT_REASSIGNED' and record_id=req::text);
 begin
  perform public.orl_move_postponed_checked(wm,early_slot,other_early,'{}','Same date',req);
  raise exception 'Same date should use Reassign.';
 exception when invalid_parameter_value then null;
 end;
 assert public.orl_move_postponed_checked(admin_id,early_slot,late_slot,'{}','Synthetic Postpone',req)='CONFIRMED';
 assert exists(select 1 from public.orl_requests where id=req and assigned_slot_id=late_slot
  and postpone_count=1 and jsonb_array_length(postpone_history)=1);
 foreach actor in array array[staff,admin_id] loop
  begin
   perform public.orl_ic_c1_clear(actor,late_slot,req,g);
   raise exception 'Only Webmaster can clear.';
  exception when insufficient_privilege then null;
  end;
 end loop;
 assert public.orl_ic_c1_clear(wm,late_slot,req,g)='CLEARED';
 select id into event_id from orl_private.ot_clear_history where request_id=req;
 assert event_id is not null and public.orl_db_restore_cleared_case(wm,event_id,g)='RESTORED';
 assert exists(select 1 from public.orl_requests where id=req and assigned_slot_id=late_slot and requested_ot_date='2093-03-11');
end $fixture$;
rollback;
