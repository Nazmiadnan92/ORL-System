-- Local synthetic test only. Every row is rolled back at completion.
begin;
insert into public.orl_users(id,username,password_hash,display_name,role)
values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','external_qa','unused','Synthetic Webmaster','WEBMASTER');
insert into public.orl_sessions(user_id,token_hash,expires_at)
values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',encode(extensions.digest('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','sha256'),'hex'),now()+interval '1 hour');
do $$
declare
  token uuid:='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  first_id uuid:=gen_random_uuid(); second_id uuid:=gen_random_uuid();
  ic_id uuid:=gen_random_uuid(); generation_id uuid;
  envelope jsonb:=jsonb_build_object('version',1,'key_id','qa-key','nonce',encode(extensions.gen_random_bytes(12),'base64'),'ciphertext',encode(extensions.gen_random_bytes(32),'base64'));
  search_value jsonb:=jsonb_build_object('normalization_version',1,'key_id','qa-key','hash',encode(extensions.gen_random_bytes(32),'base64'));
  data jsonb:='{"patient_name":"Synthetic External","age":"44","age_months":"0","mrn":"","patient_source":"EXTERNAL","referring_hospital":"Hospital A","external_mrn":"OUT-001","patient_ic":"","surgery":"Synthetic Procedure","diagnosis":"Synthetic Diagnosis","doctor":"Synthetic Doctor","specialist":"Synthetic Specialist","sub_specialty":"Gen ORL","phone":"Test"}';
begin
  perform orl_private.c1_create_core(token,first_id,data);
  if not exists(select 1 from public.orl_requests where id=first_id and mrn='' and patient_source='EXTERNAL' and external_mrn='OUT-001') then
    raise exception 'External case was not saved with blank HSB MRN';
  end if;
  perform orl_private.c1_create_core(token,second_id,data||'{"referring_hospital":"Hospital B"}'::jsonb);
  begin
    perform orl_private.c1_create_core(token,gen_random_uuid(),data);
    raise exception 'Duplicate external MRN unexpectedly accepted';
  exception when others then if sqlerrm not like 'Duplicate blocked:%' then raise;end if;end;
  begin
    perform orl_private.c1_create_core(token,gen_random_uuid(),data||'{"patient_source":"HSB","referring_hospital":"","external_mrn":""}'::jsonb);
    raise exception 'Missing HSB MRN unexpectedly accepted';
  exception when others then if sqlerrm<>'MRN is required.' then raise;end if;end;
  begin
    perform orl_private.c1_create_core(token,gen_random_uuid(),data||'{"external_mrn":""}'::jsonb);
    raise exception 'Unidentified external case unexpectedly accepted';
  exception when check_violation then null;end;
  update public.orl_requests set mrn='HSB-NEW-001' where id=first_id;
  if not exists(select 1 from public.orl_requests where id=first_id and mrn='HSB-NEW-001' and referring_hospital='Hospital A') then
    raise exception 'Later HSB registration lost source';
  end if;
  select generation into generation_id from orl_private.c1_restore_generation where singleton;
  perform public.orl_ic_c1_create(token,ic_id,data||'{"patient_ic":"900101011234","external_mrn":""}'::jsonb,envelope,search_value,generation_id);
  if not exists(select 1 from orl_private.request_identity where request_id=ic_id) or exists(select 1 from public.orl_requests where id=ic_id and patient_ic='900101011234') then
    raise exception 'External identity was not protected';
  end if;
  begin
    perform public.orl_ic_c1_create(token,gen_random_uuid(),data||'{"patient_ic":"900101011234","external_mrn":"","referring_hospital":"Hospital C"}'::jsonb,envelope,search_value,generation_id);
    raise exception 'Same full identity and procedure unexpectedly accepted';
  exception when others then if sqlerrm not like 'Duplicate blocked:%' then raise;end if;end;
  perform public.orl_ic_c1_create(token,gen_random_uuid(),data||'{"patient_ic":"900101015678","external_mrn":"","referring_hospital":"Hospital C"}'::jsonb,envelope||jsonb_build_object('nonce',encode(extensions.gen_random_bytes(12),'base64')),search_value||jsonb_build_object('hash',encode(extensions.gen_random_bytes(32),'base64')),generation_id);
end $$;
rollback;
