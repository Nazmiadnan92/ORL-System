-- Run in a transaction on the disposable QA database after applying 073.
set local plpgsql.check_asserts=on;
update orl_private.site_maintenance set enabled=false where singleton;

do $test$
declare
 staff uuid:=gen_random_uuid();
 admin_id uuid:=gen_random_uuid();
 wm uuid:=gen_random_uuid();
 day_id uuid:=gen_random_uuid();
 special_slot uuid:=gen_random_uuid();
 main_slot uuid:=gen_random_uuid();
 special_case uuid:=gen_random_uuid();
 main_case uuid:=gen_random_uuid();
 unscheduled_case uuid:=gen_random_uuid();
 own_case uuid:=gen_random_uuid();
 actor uuid;
 req uuid;
 actor_role text;
 generation_id uuid:=(select generation from orl_private.c1_restore_generation where singleton);
 hash text:=encode(decode(repeat('01',32),'hex'),'base64');
 other_hash text:=encode(decode(repeat('02',32),'hex'),'base64');
 result jsonb;
begin
 foreach actor in array array[staff,admin_id,wm] loop
  actor_role:=case actor when staff then 'STAFF' when admin_id then 'ADMIN' else 'WEBMASTER' end;
  insert into public.orl_users(id,username,password_hash,display_name,role)
  values(actor,'test_'||left(actor::text,8),extensions.crypt('fixture-only',extensions.gen_salt('bf',4)),'Synthetic',actor_role);
  insert into public.orl_sessions(user_id,token_hash,expires_at)
  values(actor,encode(extensions.digest(actor::text,'sha256'),'hex'),now()+interval '1 hour');
 end loop;
 foreach req in array array[special_case,main_case,unscheduled_case,own_case] loop
  perform public.orl_ic_c1_create(case req when own_case then staff else admin_id end,req,
   jsonb_build_object('patient_ic','','patient_name','Fixture Search '||req,'mrn','SEARCH-'||req,
    'diagnosis','Synthetic','surgery','Fixture procedure','age','25','age_months','0',
    'doctor','Fixture','specialist','Fixture','sub_specialty','Gen ORL','phone','0','remark','Example'),
   null,null,generation_id);
 end loop;
 insert into public.orl_ot_sessions(id,ot_date,day_name) values(day_id,'2092-02-04','Synthetic');
 insert into public.orl_ot_slots(id,session_id,slot_type,slot_number,status,request_id) values
  (special_slot,day_id,'SPECIAL',1,'CONFIRMED',special_case),
  (main_slot,day_id,'MAIN',1,'CONFIRMED',main_case);
 update public.orl_requests set assigned_slot_id=special_slot,status='SCHEDULED',patient_ic='900101-**-****' where id=special_case;
 update public.orl_requests set assigned_slot_id=main_slot,status='SCHEDULED' where id=main_case;
 -- A synthetic search hash checks visibility without accessing or exposing full IC.
 insert into orl_private.request_identity(request_id,envelope_version,encryption_key_id,nonce,ciphertext,search_key_id,search_hash,normalization_version)
 values(special_case,1,'fixture',decode(repeat('03',12),'hex'),decode(repeat('04',17),'hex'),'fixture',decode(hash,'base64'),1);

 result:=public.orl_ic_c6_find_patient(staff,'SEARCH-'||special_case,'fixture',other_hash);
 assert jsonb_array_length(result)=1 and result->0->>'slot_type'='SPECIAL' and (result->0->>'id')::uuid=special_case,'Staff can find a Special Slot case by MRN';
 assert result->0->>'patient_ic'='900101-**-****','IC stays masked';
 result:=public.orl_ic_c6_find_patient(staff,'Fixture Search','fixture',other_hash);
 assert jsonb_array_length(result)=3 and result @> jsonb_build_array(jsonb_build_object('id',main_case),jsonb_build_object('id',special_case),jsonb_build_object('id',own_case)),'Name search includes both slot types and own unscheduled request only';
 assert public.orl_ic_c6_find_patient(staff,'SEARCH-'||unscheduled_case,'fixture',other_hash)='[]'::jsonb,'Other unscheduled cases stay out of search';
 assert public.orl_ic_c6_find_patient(staff,'900101-00-0000','fixture',hash)='[]'::jsonb,'Staff cannot match another user’s case by IC';
 foreach actor in array array[admin_id,wm] loop
  result:=public.orl_ic_c6_find_patient(actor,'900101-00-0000','fixture',hash);
  assert jsonb_array_length(result)=1 and (result->0->>'id')::uuid=special_case,'Existing Admin and Webmaster IC matching is preserved';
 end loop;
 assert not has_function_privilege('anon','public.orl_ic_c6_find_patient(uuid,text,text,text)','EXECUTE')
   and not has_function_privilege('authenticated','public.orl_ic_c6_find_patient(uuid,text,text,text)','EXECUTE')
   and has_function_privilege('service_role','public.orl_ic_c6_find_patient(uuid,text,text,text)','EXECUTE'),'Direct public access stays closed';
end $test$;
