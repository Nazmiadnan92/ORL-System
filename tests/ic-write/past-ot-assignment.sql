-- Synthetic local integration test. The fixture and all its changes are rolled back.
begin;
do $$
declare
 wm uuid:=gen_random_uuid(); admin_id uuid:=gen_random_uuid(); staff_id uuid:=gen_random_uuid(); actor_id uuid;
 req uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); generation_id uuid;
 past date:=(clock_timestamp() at time zone 'Asia/Kuala_Lumpur')::date-1;
 today date:=past+1;
 day_id uuid; today_id uuid;
 target uuid:=gen_random_uuid(); alternative uuid:=gen_random_uuid(); future_slot uuid:=gen_random_uuid();
 secret text:='Synthetic-QA-Only'; version timestamptz; other_version timestamptz;
 result jsonb; original_request jsonb;
begin
 if session_user<>'orl_test_owner' or inet_server_addr() is distinct from '127.0.0.1'::inet then
  raise exception 'Disposable local fixture only';
 end if;
 if has_function_privilege('anon','public.orl_ic_assign_past_ot(uuid,text,uuid,uuid,date,text,uuid,timestamptz)','execute')
  or has_function_privilege('authenticated','public.orl_ic_assign_past_ot(uuid,text,uuid,uuid,date,text,uuid,timestamptz)','execute') then
  raise exception 'Historical assignment was exposed to a client role';
 end if;
 foreach actor_id in array array[wm,admin_id,staff_id] loop
  insert into public.orl_users(id,username,password_hash,display_name,role)
  values(actor_id,'past_assign_'||left(actor_id::text,8),extensions.crypt(secret,extensions.gen_salt('bf',4)),'Synthetic QA',
   case actor_id when wm then 'WEBMASTER' when admin_id then 'ADMIN' else 'STAFF' end);
  insert into public.orl_sessions(user_id,token_hash,expires_at)
  values(actor_id,encode(extensions.digest(actor_id::text,'sha256'),'hex'),now()+interval '1 hour');
 end loop;
 select generation into generation_id from orl_private.c1_restore_generation where singleton;
 insert into public.orl_ot_sessions(ot_date,day_name,status,holiday_override) values(past,'Synthetic','ACTIVE',true)
  on conflict(ot_date) do update set status='ACTIVE',holiday_override=true returning id into day_id;
 insert into public.orl_ot_sessions(ot_date,day_name,status,holiday_override) values(today,'Synthetic','ACTIVE',true)
  on conflict(ot_date) do update set status='ACTIVE',holiday_override=true returning id into today_id;
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,status)
 values(target,day_id,'SPECIAL',9891,'CLOSED'),(alternative,day_id,'MAIN',9892,'AVAILABLE'),(future_slot,today_id,'MAIN',9893,'AVAILABLE');
 insert into public.orl_requests(id,request_number,patient_ic,mrn,patient_name,surgery,diagnosis,doctor,specialist,sub_specialty,phone,status,created_by,postpone_count)
 select id,'PAST-ASSIGN-'||id,'','PAST-MRN-'||req,'Synthetic QA','Synthetic procedure','Synthetic diagnosis',
  'Synthetic doctor','Synthetic specialist','Gen ORL','0','APPROVED',wm,3 from unnest(array[req,other]) as ids(id);
 select updated_at,to_jsonb(r)-'updated_at'-'status'-'assigned_slot_id' into version,original_request from public.orl_requests r where id=req;
 select updated_at into other_version from public.orl_requests where id=other;
 foreach actor_id in array array[admin_id,staff_id] loop
  begin
   perform public.orl_ic_assign_past_ot(actor_id,secret,req,target,past,'Synthetic reason',generation_id,version);
   raise exception 'Unauthorized assignment accepted';
  exception when insufficient_privilege then null;end;
 end loop;
 begin
  perform public.orl_ic_assign_past_ot(wm,'Wrong password',req,target,past,'Synthetic reason',generation_id,version);
  raise exception 'Wrong password accepted';
 exception when others then if sqlerrm='Wrong password accepted' then raise;end if;end;
 begin
  perform public.orl_ic_assign_past_ot(wm,secret,req,future_slot,today,'Synthetic reason',generation_id,version);
  raise exception 'Same-day assignment accepted';
 exception when others then if sqlerrm<>'Choose a past OT slot and enter a reason.' then raise;end if;end;
 result:=public.orl_ic_assign_past_ot(wm,secret,req,target,past,'Synthetic reason',generation_id,version);
 if result->>'status'<>'SCHEDULED' or (result->>'request_id')::uuid<>req or (result->>'slot_id')::uuid<>target
  or not exists(select 1 from public.orl_ot_slots where id=target and request_id=req and status='CONFIRMED')
  or (select to_jsonb(r)-'updated_at'-'status'-'assigned_slot_id' from public.orl_requests r where id=req) is distinct from original_request
  or not exists(select 1 from public.orl_audit_log where record_id=req::text and action='PAST_OT_ASSIGNED' and details::jsonb->>'reason'='Synthetic reason') then
  raise exception 'The historical link or audit was not saved correctly';
 end if;
 begin
  perform public.orl_ic_assign_past_ot(wm,secret,other,target,past,'Synthetic reason',generation_id,other_version);
  raise exception 'Occupied slot overwritten';
 exception when others then if sqlerrm<>'The selected historical slot is no longer empty.' then raise;end if;end;
 begin
  perform public.orl_ic_assign_past_ot(wm,secret,other,alternative,past,'Synthetic reason',generation_id,other_version);
  raise exception 'Duplicate historical case accepted';
 exception when others then if sqlerrm<>'The same patient and procedure are already recorded on this OT date.' then raise;end if;end;
end $$;
rollback;
