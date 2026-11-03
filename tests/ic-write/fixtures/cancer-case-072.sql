-- Called only after the runner has checked the disposable database, within its transaction.
do $$begin
 if inet_server_addr() is distinct from '127.0.0.1'::inet or inet_server_port()<>55461
  or session_user<>'orl_test_owner' or current_database() !~ '^orl_cancer_test_' then
  raise exception 'Disposable local clone required.';
 end if;
end $$;
set local plpgsql.check_asserts=on;
update orl_private.site_maintenance set enabled=false where singleton;

create function pg_temp.actor(role_name text) returns uuid language plpgsql as $$
declare actor_id uuid:=gen_random_uuid();
begin
 insert into public.orl_users(id,username,password_hash,display_name,role) values
 (actor_id,'test_'||left(actor_id::text,8),extensions.crypt('fixture-only',extensions.gen_salt('bf',4)),'Synthetic '||role_name,role_name);
 insert into public.orl_sessions(user_id,token_hash,expires_at) values
 (actor_id,encode(extensions.digest(actor_id::text,'sha256'),'hex'),now()+interval '1 hour');
 return actor_id;
end $$;

create function pg_temp.case_data(request_id uuid) returns jsonb language sql as $$
 select jsonb_build_object('patient_ic','','patient_name','Synthetic case','mrn','CASE-'||request_id,
 'diagnosis','Synthetic Cancer text','surgery','Fixture procedure','age','25','age_months','0',
 'doctor','Fixture','specialist','Fixture','sub_specialty','Gen ORL','phone','0','remark','Example')
$$;

create function pg_temp.slot(on_date date,initial_status text) returns uuid language plpgsql as $$
declare day_id uuid:=gen_random_uuid();slot_id uuid:=gen_random_uuid();
begin
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day_id,on_date,'Synthetic');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,status)
 values(slot_id,day_id,'MAIN',1,initial_status);
 return slot_id;
end $$;

do $tests$
declare staff uuid:=pg_temp.actor('STAFF');other_staff uuid:=pg_temp.actor('STAFF');
 admin_id uuid:=pg_temp.actor('ADMIN');wm uuid:=pg_temp.actor('WEBMASTER');
 req uuid:=gen_random_uuid();other_req uuid:=gen_random_uuid();unchecked uuid:=gen_random_uuid();past_req uuid:=gen_random_uuid();
 bad_id uuid:=gen_random_uuid();source_slot uuid:=pg_temp.slot('2088-05-03','AVAILABLE');
 destination uuid:=pg_temp.slot('2088-05-11','AVAILABLE');past_slot uuid:=pg_temp.slot('1999-01-12','CLOSED');
 generation_id uuid:=(select generation from orl_private.c1_restore_generation where singleton);
 clinical jsonb:=pg_temp.case_data(req);revision timestamptz;screen jsonb;invalid jsonb;tok uuid;new_value boolean;
 rejected boolean;backup jsonb;altered jsonb;request_index int;rows_before bigint;
begin
 assert not exists(select 1 from public.orl_requests where is_cancer is distinct from false),'Existing cases start unchecked';
 assert public.orl_ic_c1_create_072(staff,req,clinical||'{"is_cancer":true}',null,null,generation_id)=req;
 assert public.orl_ic_c1_create(staff,other_req,pg_temp.case_data(other_req),null,null,generation_id)=other_req;
 assert public.orl_ic_c1_create_072(admin_id,unchecked,pg_temp.case_data(unchecked)||'{"is_cancer":false}',null,null,generation_id)=unchecked;
 assert (select bool_and(is_cancer=(id=req)) from public.orl_requests where id in(req,other_req,unchecked)),'Diagnosis text never sets the flag';
 foreach invalid in array array['{}'::jsonb,'{"is_cancer":"true"}','{"is_cancer":1}','{"is_cancer":null}'] loop
  rejected:=false;
  begin
   perform public.orl_ic_c1_create_072(staff,bad_id,pg_temp.case_data(bad_id)||invalid,null,null,generation_id);
  exception when invalid_parameter_value then rejected:=true;end;
  assert rejected,'Missing or non-boolean input rejected';
 end loop;
 assert not exists(select 1 from orl_private.c1_creation_receipts where request_id=bad_id),'No partial receipt';
 rejected:=false;
 begin
  perform public.orl_ic_c1_create_072(staff,req,clinical||'{"is_cancer":false}',null,null,generation_id);
 exception when unique_violation then rejected:=true;end;
 assert rejected and (select is_cancer from public.orl_requests where id=req),'Replayed create cannot change flag';
 update public.orl_requests set assigned_slot_id=source_slot,status='SCHEDULED' where id=req;
 update public.orl_ot_slots set request_id=req,status='CONFIRMED' where id=source_slot;
 select updated_at into strict revision from public.orl_requests where id=req;
 select slot into strict screen from public.orl_get_schedule(other_staff,2088,5) d
 cross join lateral jsonb_array_elements(d.slots) slot where slot->>'request_id'=req::text;
 assert screen->'is_cancer'='true'::jsonb and screen?'_ic_edit_version','Other staff see the marked schedule case';
 assert (orl_private.c1_mask_json(jsonb_build_object('id',req,'patient_ic',''),current_date)->'is_cancer')='true'::jsonb,
  'Patient-detail projection carries the same flag';
 rejected:=false;
 begin
  perform public.orl_ic_c1_mutate_072(other_staff,'EDIT',source_slot,null,req,'{"is_cancer":false}','CONFIRM','','KEEP',null,null,generation_id,revision);
 exception when others then rejected:=(sqlerrm like '%access%');end;
 assert rejected,'Cross-owner staff cannot change the flag';
 rejected:=false;
 begin
  perform public.orl_ic_c1_mutate_072(wm,'EDIT',source_slot,null,req,'{"is_cancer":false}','CONFIRM','','KEEP',null,null,generation_id,'2000-01-01'::timestamptz);
 exception when others then rejected:=(sqlerrm like '%record changed%');end;
 assert rejected,'Stale revision rejected';
 rejected:=false;
 begin
  perform public.orl_ic_c1_mutate_072(wm,'EDIT',destination,null,req,'{"is_cancer":false}','CONFIRM','','KEEP',null,null,generation_id,revision);
 exception when others then rejected:=(sqlerrm like '%patient has changed%');end;
 assert rejected,'Wrong slot rejected';
 rejected:=false;
 begin
  perform public.orl_ic_c1_mutate_072(wm,'EDIT',source_slot,null,req,'{"is_cancer":false}','CONFIRM','','KEEP',null,null,gen_random_uuid(),revision);
 exception when others then rejected:=(sqlerrm ilike '%restore%');end;
 assert rejected,'Old generation rejected';
 rejected:=false;
 begin
  perform public.orl_ic_c1_mutate_072(wm,'MOVE',source_slot,destination,req,'{"is_cancer":false}',null,'Example','KEEP',null,null,generation_id,revision);
 exception when invalid_parameter_value then rejected:=true;end;
 assert rejected,'Movement cannot change a flag';
 rejected:=false;
 begin
  perform public.orl_ic_c1_mutate_072(wm,'EDIT',source_slot,null,req,'{"is_cancer":false}','CANCEL','','KEEP',null,null,generation_id,revision);
 exception when invalid_parameter_value then rejected:=true;end;
 assert rejected and (select is_cancer from public.orl_requests where id=req),'Cancellation cannot double as an edit';
 foreach tok in array array[staff,admin_id,wm] loop
  select updated_at,not is_cancer into strict revision,new_value from public.orl_requests where id=req;
  assert public.orl_ic_c1_mutate_072(tok,'EDIT',source_slot,null,req,jsonb_build_object('is_cancer',new_value),'CONFIRM','','KEEP',null,null,generation_id,revision)='UPDATED';
  assert (select is_cancer=new_value from public.orl_requests where id=req);
 end loop;
 select updated_at into strict revision from public.orl_requests where id=req;
 perform public.orl_ic_c1_mutate_072(staff,'EDIT',source_slot,null,req,'{"is_cancer":true}','CONFIRM','','KEEP',null,null,generation_id,revision);
 select updated_at into strict revision from public.orl_requests where id=req;
 perform public.orl_ic_c1_mutate(admin_id,'EDIT',source_slot,null,req,'{"diagnosis":"Revised fixture diagnosis"}','CONFIRM','','KEEP',null,null,generation_id,revision);
 select updated_at into strict revision from public.orl_requests where id=req and is_cancer;
 perform public.orl_ic_ot_lifecycle(admin_id,req,source_slot,'HOLD','Fixture hold',generation_id,revision);
 select updated_at into strict revision from public.orl_requests where id=req and is_cancer and ot_hold;
 perform public.orl_ic_ot_lifecycle(admin_id,req,source_slot,'RELEASE_HOLD','Fixture release',generation_id,revision);
 select updated_at into strict revision from public.orl_requests where id=req and is_cancer and not ot_hold;
 perform public.orl_ic_c1_mutate(other_staff,'MOVE',source_slot,destination,req,'{}',null,'Fixture postpone','KEEP',null,null,generation_id,revision);
 assert (select is_cancer and assigned_slot_id=destination and postpone_count=1 from public.orl_requests where id=req),'Flag follows the same request after cross-owner postpone';

 screen:=public.orl_ic_past_case_view(wm,past_slot);
 perform public.orl_ic_past_case_save_072(wm,'fixture-only','ADD',past_slot,past_req,pg_temp.case_data(past_req)||'{"is_cancer":true}','Fixture add','SET',null,null,generation_id,screen->>'snapshot',null);
 screen:=public.orl_ic_past_case_view(wm,past_slot);
 assert screen#>'{patient,is_cancer}'='true'::jsonb;
 revision:=(screen->>'expected_version')::timestamptz;
 rejected:=false;
 begin
  perform public.orl_ic_past_case_save_072(admin_id,'fixture-only','EDIT',past_slot,past_req,'{"is_cancer":false}','Fixture edit','KEEP',null,null,generation_id,screen->>'snapshot',revision);
 exception when insufficient_privilege then rejected:=true;end;
 assert rejected,'Historical flag requires Webmaster';
 rejected:=false;
 begin
  perform public.orl_ic_past_case_save_072(wm,'bad-password','EDIT',past_slot,past_req,'{"is_cancer":false}','Fixture edit','KEEP',null,null,generation_id,screen->>'snapshot',revision);
 exception when others then rejected:=(sqlerrm ilike '%password%');end;
 assert rejected,'Historical flag requires reauthentication';
 perform public.orl_ic_past_case_save(wm,'fixture-only','EDIT',past_slot,past_req,'{"remark":"Fixture edit"}','Legacy client','KEEP',null,null,generation_id,screen->>'snapshot',revision);
 screen:=public.orl_ic_past_case_view(wm,past_slot);
 assert screen#>'{patient,is_cancer}'='true'::jsonb,'Old clients preserve the value';
 perform public.orl_ic_past_case_save_072(wm,'fixture-only','EDIT',past_slot,past_req,'{"is_cancer":false}','Fixture unmark','KEEP',null,null,generation_id,screen->>'snapshot',(screen->>'expected_version')::timestamptz);
 assert exists(select 1 from public.orl_audit_log where record_id=past_req::text and action='PAST_CASE_CORRECTED'
  and details::jsonb#>'{before,is_cancer}'='true'::jsonb and details::jsonb#>'{after,is_cancer}'='false'::jsonb);

 backup:=public.orl_ic_c1_export(wm,'fixture-only');
 -- The reusable 071 test template includes deliberately invalid historical slot links.
 -- Round-trip this suite's four synthetic episodes using the actual v3 export format.
 backup:=backup||jsonb_build_object(
  'requests',(select jsonb_agg(x) from jsonb_array_elements(backup->'requests') x where (x->>'id')::uuid in(req,other_req,unchecked,past_req)),
  'identities','[]'::jsonb,
  'creation_receipts',(select jsonb_agg(x) from jsonb_array_elements(backup->'creation_receipts') x where (x->>'request_id')::uuid in(req,other_req,unchecked,past_req)),
  'ot_slots',(select jsonb_agg(x) from jsonb_array_elements(backup->'ot_slots') x where (x->>'id')::uuid in(source_slot,destination,past_slot)),
  'ot_sessions',(select jsonb_agg(x) from jsonb_array_elements(backup->'ot_sessions') x where (x->>'id')::uuid in
   (select session_id from public.orl_ot_slots where id in(source_slot,destination,past_slot))));
 select (n-1)::int into strict request_index from jsonb_array_elements(backup->'requests') with ordinality e(x,n)
 where x->>'id'=req::text and x->'is_cancer'='true'::jsonb;
 select count(*) into rows_before from public.orl_requests;
 altered:=jsonb_set(backup,array['requests',request_index::text,'is_cancer'],'"false"'::jsonb);
 rejected:=false;
 begin
  perform public.orl_ic_c1_import(wm,'fixture-only',altered);
 exception when others then
  if sqlerrm not ilike '%Cancer case marker%' then raise; end if;
  rejected:=true;
 end;
 assert rejected and (select count(*) from public.orl_requests)=rows_before and (select is_cancer from public.orl_requests where id=req),'Malformed backup cannot overwrite existing cases';
 update public.orl_requests set is_cancer=false where id=req;
 perform public.orl_ic_c1_import(wm,'fixture-only',backup);
 assert (select is_cancer from public.orl_requests where id=req) and not (select is_cancer from public.orl_requests where id=past_req),'Backup round trip preserves marked and unmarked';
 altered:=jsonb_set(backup,'{requests}',(select jsonb_agg(value-'is_cancer') from jsonb_array_elements(backup->'requests')));
 perform public.orl_ic_c1_import(wm,'fixture-only',altered);
 assert not exists(select 1 from public.orl_requests where is_cancer),'Legacy backup requests default unchecked';
end $tests$;
