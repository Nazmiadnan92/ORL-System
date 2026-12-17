begin;
update orl_private.site_maintenance set enabled=false where singleton;
do $fixture$
declare
 wm uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid();
 req uuid:=gen_random_uuid(); day_id uuid:=gen_random_uuid(); slot_id uuid:=gen_random_uuid(); actor uuid;
 g uuid:=(select generation from orl_private.c1_restore_generation where singleton);
 event_id uuid; result jsonb; role_name text;
begin
 foreach actor in array array[wm,admin_id,staff] loop
  role_name:=case actor when wm then 'WEBMASTER' when admin_id then 'ADMIN' else 'STAFF' end;
  insert into public.orl_users(id,username,password_hash,display_name,role)
   values(actor,'clear_'||left(actor::text,8),'unused','Synthetic '||role_name,role_name);
  insert into public.orl_sessions(user_id,token_hash,expires_at)
   values(actor,encode(extensions.digest(actor::text,'sha256'),'hex'),now()+interval '1 hour');
 end loop;
 perform public.orl_ic_c1_create(admin_id,req,
  jsonb_build_object('patient_ic','','patient_name','Synthetic Clear Case','mrn','CLEAR-'||req,
   'diagnosis','Synthetic','surgery','Fixture procedure','age','25','age_months','0',
   'doctor','Fixture','specialist','Fixture','sub_specialty','Gen ORL','phone','0','remark','Example'),
  null,null,g);
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day_id,'2093-03-11','Synthetic');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,status,request_id)
  values(slot_id,day_id,'MAIN',1,'CONFIRMED',req);
 update public.orl_requests set assigned_slot_id=slot_id,status='SCHEDULED' where id=req;
 assert public.orl_ic_c1_clear(admin_id,slot_id,req,g)='CLEARED';
 result:=public.orl_db_clear_history(wm);
 assert jsonb_array_length(result->'items')=1 and result#>>'{items,0,can_restore}'='true';
 assert not (result->'items'->0 ? 'patient_ic');
 event_id:=(result#>>'{items,0,id}')::uuid;
 foreach actor in array array[admin_id,staff] loop
  begin
   perform public.orl_db_clear_history(actor);
   raise exception 'Unexpected Clear Management access';
  exception when insufficient_privilege then null;
  end;
  begin
   perform public.orl_db_restore_cleared_case(actor,event_id,g);
   raise exception 'Unexpected restore access';
  exception when insufficient_privilege then null;
  end;
 end loop;
 assert public.orl_db_restore_cleared_case(wm,event_id,g)='RESTORED';
 assert exists(select 1 from public.orl_requests where id=req and assigned_slot_id=slot_id and status='SCHEDULED');
 assert exists(select 1 from public.orl_ot_slots where id=slot_id and request_id=req and status='CONFIRMED');
 assert exists(select 1 from public.orl_audit_log where action='OT_CLEARED_CASE_RESTORED' and record_id=req::text);
 begin
  perform public.orl_db_restore_cleared_case(wm,event_id,g);
  raise exception 'Unexpected second restore';
 exception when raise_exception then
  if sqlerrm not like 'Clear record unavailable%' then raise; end if;
 end;
 assert public.orl_ic_c1_clear(admin_id,slot_id,req,g)='CLEARED';
 select id into event_id from orl_private.ot_clear_history where request_id=req and restored_at is null;
 update public.orl_ot_slots set status='CLOSED',updated_at=clock_timestamp() where id=slot_id;
 begin
  perform public.orl_db_restore_cleared_case(wm,event_id,g);
  raise exception 'Unexpected restore into changed slot';
 exception when raise_exception then
  if sqlerrm not like 'The case or original slot has changed%' then raise; end if;
 end;
 assert exists(select 1 from public.orl_ot_slots where id=slot_id and request_id is null and status='CLOSED');
 assert exists(select 1 from public.orl_requests where id=req and assigned_slot_id is null and status='APPROVED');
end $fixture$;
rollback;
